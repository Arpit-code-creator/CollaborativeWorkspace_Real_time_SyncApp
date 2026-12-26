import { Server } from 'socket.io';
import * as Y from 'yjs';
import { verifyTokenString } from '../middleware/auth.js';
import { Workspace } from '../models/Workspace.js';
import { DocumentModel } from '../models/Document.js';
import { canEdit, canView, getMemberRole } from '../utils/permissions.js';
import { YjsRoomManager } from './yjsManager.js';
import { PresenceStore } from './presence.js';

function toUint8Array(payload) {
  if (!payload) return null;
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (Buffer.isBuffer(payload)) return new Uint8Array(payload);
  if (Array.isArray(payload)) return new Uint8Array(payload);
  return null;
}

export function attachSocketServer(httpServer, { clientOrigin, allowedOrigins = [], isProd = false }) {
  const origins = [
    clientOrigin,
    ...allowedOrigins,
    'http://localhost:5173',
    'http://127.0.0.1:5173'
  ].filter(Boolean);

  const io = new Server(httpServer, {
    cors: {
      origin: isProd
        ? (origin, cb) =>
            cb(
              null,
              !origin ||
                origins.includes(origin) ||
                origin.endsWith('.onrender.com') ||
                origin.endsWith('.up.railway.app')
            )
        : origins,
      methods: ['GET', 'POST'],
      credentials: true
    },
    maxHttpBufferSize: 2 * 1024 * 1024 // 2 MB
  });

  const yjsManager = new YjsRoomManager(io);
  const presence = new PresenceStore();

  // Authenticate every WebSocket handshake with JWT
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');
      const user = await verifyTokenString(token);
      if (!user) {
        return next(new Error('UNAUTHORIZED'));
      }
      socket.data.user = {
        id: String(user._id),
        name: user.name,
        email: user.email,
        avatarColor: user.avatarColor,
        isGuest: Boolean(user.isGuest)
      };
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  async function resolveRole(workspaceId, userId) {
    const ws = await Workspace.findById(workspaceId).select('ownerId members').lean();
    if (!ws) return null;
    return getMemberRole(ws, userId);
  }

  function broadcastPresence(roomKey) {
    const users = presence.getRoomUsers(roomKey);
    io.to(roomKey).emit('presence:update', { roomKey, users });
  }

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);

    // Track workspace rooms joined by this socket
    const joinedWsRooms = new Set();

    socket.on('workspace:subscribe', async ({ workspaceId }) => {
      try {
        if (!workspaceId) return;
        const role = await resolveRole(workspaceId, user.id);
        if (!canView(role)) {
          return socket.emit('sync:error', {
            code: 'FORBIDDEN',
            message: 'You do not have permission to access this workspace.'
          });
        }
        const wsRoom = `ws:${workspaceId}`;
        socket.join(wsRoom);
        joinedWsRooms.add(wsRoom);
      } catch (err) {
        socket.emit('sync:error', { code: 'ERROR', message: err.message });
      }
    });

    // Join a CRDT room (either "doc:<docId>" or "board:<workspaceId>")
    socket.on('room:join', async ({ kind, resourceId, workspaceId }, ack) => {
      try {
        if (!['doc', 'board'].includes(kind) || !resourceId || !workspaceId) {
          throw new Error('Invalid room join payload.');
        }

        // Verify document actually belongs to workspace for strict isolation
        if (kind === 'doc') {
          const docCheck = await DocumentModel.findById(resourceId).select('workspaceId').lean();
          if (!docCheck || String(docCheck.workspaceId) !== String(workspaceId)) {
            throw new Error('Document not found in workspace.');
          }
        }

        const role = await resolveRole(workspaceId, user.id);
        if (!canView(role)) {
          const errMsg = 'Access denied for this workspace room.';
          if (typeof ack === 'function') ack({ ok: false, error: errMsg });
          return socket.emit('sync:error', { code: 'FORBIDDEN', message: errMsg });
        }

        const roomKey = `${kind}:${resourceId}`;
        socket.join(roomKey);
        socket.join(`ws:${workspaceId}`);

        const room = await yjsManager.getOrCreateRoom(roomKey, kind, resourceId, workspaceId);

        const users = presence.join(roomKey, socket.id, {
          userId: user.id,
          name: user.name,
          avatarColor: user.avatarColor,
          isGuest: user.isGuest,
          role,
          workspaceId: String(workspaceId)
        });

        // Send server's current state vector so client can send any offline edits back
        const serverStateVector = Y.encodeStateVector(room.ydoc);
        const telemetry = yjsManager.getRoomTelemetry(roomKey);

        socket.emit('yjs:sync-step-1', {
          roomKey,
          stateVector: Buffer.from(serverStateVector),
          revision: room.revision,
          role
        });

        broadcastPresence(roomKey);

        if (typeof ack === 'function') {
          ack({
            ok: true,
            roomKey,
            role,
            users,
            telemetry
          });
        }
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
        socket.emit('sync:error', { code: 'JOIN_FAILED', message: err.message });
      }
    });

    socket.on('room:leave', ({ roomKey }) => {
      if (!roomKey) return;
      socket.leave(roomKey);
      presence.leave(roomKey, socket.id);
      broadcastPresence(roomKey);
    });

    // Step 1 from client -> server responds with missing CRDT updates (Step 2)
    socket.on('yjs:sync-step-1', async ({ roomKey, stateVector }) => {
      try {
        const room = yjsManager.rooms.get(roomKey);
        if (!room) return;
        const role = await resolveRole(room.workspaceId, user.id);
        if (!canView(role)) return;

        const sv = toUint8Array(stateVector);
        const diff = sv
          ? Y.encodeStateAsUpdate(room.ydoc, sv)
          : Y.encodeStateAsUpdate(room.ydoc);

        socket.emit('yjs:sync-step-2', {
          roomKey,
          update: Buffer.from(diff),
          revision: room.revision,
          role
        });
      } catch (err) {
        socket.emit('sync:error', { code: 'SYNC_FAILED', message: err.message });
      }
    });

    // Step 2 from client (offline edits!) -> strictly verify RBAC before merging
    socket.on('yjs:sync-step-2', async ({ roomKey, update }) => {
      try {
        const room = yjsManager.rooms.get(roomKey);
        if (!room) return;
        const role = await resolveRole(room.workspaceId, user.id);
        if (!canEdit(role)) {
          return socket.emit('sync:error', {
            code: 'FORBIDDEN_WRITE',
            roomKey,
            message: 'Read-only access: your offline edits were not applied on the server.'
          });
        }
        const applied = yjsManager.applyClientUpdate(room, update, user.id);
        if (applied) {
          socket.to(roomKey).emit('yjs:update', {
            roomKey,
            update: Buffer.from(applied),
            senderId: user.id,
            senderName: user.name,
            origin: 'reconnect-merge'
          });
        }
      } catch (err) {
        socket.emit('sync:error', { code: 'WRITE_FAILED', message: err.message });
      }
    });

    // Incremental real-time CRDT update
    socket.on('yjs:update', async ({ roomKey, update }) => {
      try {
        const room = yjsManager.rooms.get(roomKey);
        if (!room) return;

        // Zero-trust RBAC enforcement on EVERY write event
        const role = await resolveRole(room.workspaceId, user.id);
        if (!canEdit(role)) {
          return socket.emit('sync:error', {
            code: 'FORBIDDEN_WRITE',
            roomKey,
            message: 'Blocked write: Viewers have read-only access.'
          });
        }

        const applied = yjsManager.applyClientUpdate(room, update, user.id);
        if (applied) {
          socket.to(roomKey).emit('yjs:update', {
            roomKey,
            update: Buffer.from(applied),
            senderId: user.id,
            senderName: user.name,
            origin: 'realtime'
          });
        }
      } catch (err) {
        socket.emit('sync:error', { code: 'UPDATE_FAILED', message: err.message });
      }
    });

    // Live editor cursor & selection broadcast
    socket.on('presence:cursor', ({ roomKey, cursor }) => {
      const updated = presence.updateCursor(roomKey, socket.id, cursor);
      if (!updated) return;
      socket.to(roomKey).emit('presence:cursor', {
        roomKey,
        socketId: socket.id,
        userId: user.id,
        name: user.name,
        avatarColor: user.avatarColor,
        cursor
      });
    });

    // Live Kanban board pointer broadcast
    socket.on('presence:pointer', ({ roomKey, pointer }) => {
      const updated = presence.updatePointer(roomKey, socket.id, pointer);
      if (!updated) return;
      socket.to(roomKey).emit('presence:pointer', {
        roomKey,
        socketId: socket.id,
        userId: user.id,
        name: user.name,
        avatarColor: user.avatarColor,
        pointer
      });
    });

    socket.on('disconnect', () => {
      const affected = presence.leaveAll(socket.id);
      for (const roomKey of affected) {
        broadcastPresence(roomKey);
      }
      joinedWsRooms.clear();
    });
  });

  // Expose helper to sync presence role changes immediately
  const originalEmit = io.to.bind(io);
  void originalEmit;
  io.presenceStore = presence;

  return { io, yjsManager, presence };
}
