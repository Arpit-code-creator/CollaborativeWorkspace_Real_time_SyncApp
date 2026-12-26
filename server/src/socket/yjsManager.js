import * as Y from 'yjs';
import { DocumentModel } from '../models/Document.js';
import { BoardState } from '../models/BoardState.js';
import { buildBoardYjsState, buildDocumentYjsState, extractBoardStats, extractDocumentSummary } from '../utils/yjsHelpers.js';

const PERSIST_DEBOUNCE_MS = 700;
const MAX_UPDATE_BYTES = 512 * 1024; // 512 KB cap per single socket update

export class YjsRoomManager {
  constructor(io) {
    this.io = io;
    // roomKey -> { key, kind, resourceId, workspaceId, ydoc, persistTimer, dirty, lastUserId, revision, updateCount }
    this.rooms = new Map();
    this.loading = new Map();
  }

  async getOrCreateRoom(roomKey, kind, resourceId, workspaceId) {
    if (this.rooms.has(roomKey)) {
      return this.rooms.get(roomKey);
    }
    if (this.loading.has(roomKey)) {
      return this.loading.get(roomKey);
    }

    const promise = this._loadRoom(roomKey, kind, resourceId, workspaceId);
    this.loading.set(roomKey, promise);
    try {
      return await promise;
    } finally {
      this.loading.delete(roomKey);
    }
  }

  async _loadRoom(roomKey, kind, resourceId, workspaceId) {
    const ydoc = new Y.Doc();
    let revision = 1;

    if (kind === 'doc') {
      const record = await DocumentModel.findById(resourceId);
      if (!record) throw new Error('Document not found.');
      revision = record.revision || 1;
      const state = record.yjsState?.length
        ? new Uint8Array(record.yjsState)
        : new Uint8Array(buildDocumentYjsState(record.title, []));
      Y.applyUpdate(ydoc, state, 'db-load');
    } else if (kind === 'board') {
      let record = await BoardState.findOne({ workspaceId: resourceId });
      if (!record) {
        const fresh = buildBoardYjsState([], []);
        record = await BoardState.create({
          workspaceId: resourceId,
          yjsState: fresh,
          revision: 1,
          cardCount: 0
        });
      }
      revision = record.revision || 1;
      const state = record.yjsState?.length
        ? new Uint8Array(record.yjsState)
        : new Uint8Array(buildBoardYjsState([], []));
      Y.applyUpdate(ydoc, state, 'db-load');
    }

    const room = {
      key: roomKey,
      kind,
      resourceId: String(resourceId),
      workspaceId: String(workspaceId),
      ydoc,
      persistTimer: null,
      dirty: false,
      lastUserId: null,
      revision,
      updateCount: 0
    };

    this.rooms.set(roomKey, room);
    return room;
  }

  applyClientUpdate(room, rawUpdate, userId) {
    const bytes = rawUpdate instanceof Uint8Array
      ? rawUpdate
      : rawUpdate instanceof ArrayBuffer
        ? new Uint8Array(rawUpdate)
        : ArrayBuffer.isView(rawUpdate)
          ? new Uint8Array(rawUpdate.buffer, rawUpdate.byteOffset, rawUpdate.byteLength)
          : new Uint8Array(rawUpdate || []);

    if (bytes.byteLength === 0) return null;
    if (bytes.byteLength > MAX_UPDATE_BYTES) {
      throw new Error('CRDT update payload exceeds maximum allowed size (512 KB).');
    }

    Y.applyUpdate(room.ydoc, bytes, `client:${userId}`);
    room.dirty = true;
    room.lastUserId = userId;
    room.updateCount += 1;
    this.schedulePersist(room);
    return bytes;
  }

  schedulePersist(room) {
    if (room.persistTimer) {
      clearTimeout(room.persistTimer);
    }
    room.persistTimer = setTimeout(() => {
      this.persistRoom(room).catch((err) => {
        console.error(`[yjs] Failed to persist room ${room.key}:`, err.message);
      });
    }, PERSIST_DEBOUNCE_MS);
  }

  async persistRoom(room) {
    if (!room.dirty) return;
    room.dirty = false;
    room.persistTimer = null;

    const encoded = Buffer.from(Y.encodeStateAsUpdate(room.ydoc));
    room.revision += 1;

    if (room.kind === 'doc') {
      const summary = extractDocumentSummary(room.ydoc);
      await DocumentModel.findByIdAndUpdate(room.resourceId, {
        $set: {
          yjsState: encoded,
          title: summary.title,
          excerpt: summary.excerpt,
          revision: room.revision,
          lastEditedBy: room.lastUserId,
          lastEditedAt: new Date()
        }
      });

      this.io.to(`ws:${room.workspaceId}`).emit('doc:meta-updated', {
        id: room.resourceId,
        title: summary.title,
        excerpt: summary.excerpt,
        revision: room.revision,
        lastEditedAt: new Date().toISOString()
      });
    } else if (room.kind === 'board') {
      const stats = extractBoardStats(room.ydoc);
      await BoardState.findOneAndUpdate(
        { workspaceId: room.resourceId },
        {
          $set: {
            yjsState: encoded,
            cardCount: stats.cardCount,
            revision: room.revision,
            lastEditedBy: room.lastUserId
          }
        },
        { upsert: true }
      );
    }

    this.io.to(room.key).emit('yjs:persisted', {
      roomKey: room.key,
      revision: room.revision,
      stateBytes: encoded.byteLength,
      persistedAt: new Date().toISOString()
    });
  }

  // Restore snapshot as a normal Yjs transaction so all connected & offline tabs converge safely!
  async restoreDocumentFromSnapshot(documentId, workspaceId, snapshotStateBuffer, user) {
    const roomKey = `doc:${documentId}`;
    const room = await this.getOrCreateRoom(roomKey, 'doc', documentId, workspaceId);

    const tempDoc = new Y.Doc();
    Y.applyUpdate(tempDoc, new Uint8Array(snapshotStateBuffer));
    const snapMeta = tempDoc.getMap('meta');
    const snapBlocks = tempDoc.getArray('blocks');

    const extractedBlocks = [];
    for (let i = 0; i < snapBlocks.length; i += 1) {
      const b = snapBlocks.get(i);
      extractedBlocks.push({
        id: String(b.get('id') || `blk_r_${i}`),
        type: String(b.get('type') || 'paragraph'),
        checked: Boolean(b.get('checked')),
        text: b.get('content') ? b.get('content').toString() : ''
      });
    }
    const restoredTitle = String(snapMeta.get('title') || 'Untitled Page');
    tempDoc.destroy();

    const capturedUpdates = [];
    const onUpdate = (u) => capturedUpdates.push(u);
    room.ydoc.on('update', onUpdate);

    try {
      room.ydoc.transact(() => {
        room.ydoc.getMap('meta').set('title', restoredTitle);
        const targetBlocks = room.ydoc.getArray('blocks');
        if (targetBlocks.length > 0) {
          targetBlocks.delete(0, targetBlocks.length);
        }
        for (const blk of extractedBlocks) {
          const yBlock = new Y.Map();
          yBlock.set('id', blk.id);
          yBlock.set('type', blk.type);
          yBlock.set('checked', blk.checked);
          const yText = new Y.Text();
          if (blk.text) yText.insert(0, blk.text);
          yBlock.set('content', yText);
          targetBlocks.push([yBlock]);
        }
      }, `restore:${user._id}`);
    } finally {
      room.ydoc.off('update', onUpdate);
    }

    if (capturedUpdates.length > 0) {
      const merged = Y.mergeUpdates(capturedUpdates);
      this.io.to(roomKey).emit('yjs:update', {
        roomKey,
        update: Buffer.from(merged),
        senderId: String(user._id),
        senderName: user.name,
        origin: 'snapshot-restore'
      });
    }

    room.dirty = true;
    room.lastUserId = user._id;
    await this.persistRoom(room);
  }

  getRoomTelemetry(roomKey) {
    const room = this.rooms.get(roomKey);
    if (!room) return null;
    const encoded = Y.encodeStateAsUpdate(room.ydoc);
    return {
      roomKey: room.key,
      revision: room.revision,
      stateBytes: encoded.byteLength,
      updateCount: room.updateCount,
      dirty: room.dirty
    };
  }

  evictRoom(roomKey) {
    const room = this.rooms.get(roomKey);
    if (!room) return;
    if (room.persistTimer) clearTimeout(room.persistTimer);
    room.ydoc.destroy();
    this.rooms.delete(roomKey);
  }

  async flushAll() {
    const pending = [];
    for (const room of this.rooms.values()) {
      if (room.persistTimer) {
        clearTimeout(room.persistTimer);
        room.persistTimer = null;
      }
      if (room.dirty) {
        pending.push(this.persistRoom(room));
      }
    }
    await Promise.allSettled(pending);
  }
}
