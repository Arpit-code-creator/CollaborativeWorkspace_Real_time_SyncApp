import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';

function toUint8Array(payload) {
  if (!payload) return null;
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (Array.isArray(payload)) return new Uint8Array(payload);
  if (payload?.type === 'Buffer' && Array.isArray(payload.data)) {
    return new Uint8Array(payload.data);
  }
  return null;
}

/**
 * Core CRDT collaboration hook.
 * Connects a Y.Doc to:
 *   1) IndexedDB (y-indexeddb) for offline durability across refreshes
 *   2) Socket.IO room for real-time updates + 2-step state-vector reconciliation
 *   3) Simulated Offline toggle for live interview demos
 *   4) Presence (live cursors, selections, board pointers)
 */
export function useYjsRoom({
  socket,
  workspaceId,
  kind, // 'doc' | 'board'
  resourceId,
  user,
  simulatedOffline,
  onSyncError,
  onEventLog
}) {
  const roomKey = resourceId ? `${kind}:${resourceId}` : null;

  const ydocRef = useRef(null);
  const undoManagerRef = useRef(null);
  const idbRef = useRef(null);
  const offlineRef = useRef(simulatedOffline);
  const onSyncErrorRef = useRef(onSyncError);
  const onEventLogRef = useRef(onEventLog);

  offlineRef.current = simulatedOffline;
  onSyncErrorRef.current = onSyncError;
  onEventLogRef.current = onEventLog;

  const [ydoc, setYdoc] = useState(null);
  const [syncStatus, setSyncStatus] = useState('syncing'); // 'synced' | 'syncing' | 'offline'
  const [idbReady, setIdbReady] = useState(false);
  const [presenceUsers, setPresenceUsers] = useState([]);
  const [remoteCursors, setRemoteCursors] = useState({});
  const [remotePointers, setRemotePointers] = useState({});
  const [pendingOfflineOps, setPendingOfflineOps] = useState(0);
  const [telemetry, setTelemetry] = useState({
    revision: 0,
    stateBytes: 0,
    localOps: 0,
    remoteOps: 0,
    mergedReconnects: 0,
    lastSyncedAt: null
  });

  const pushLog = useCallback((type, message) => {
    onEventLogRef.current?.({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      message,
      time: new Date().toLocaleTimeString()
    });
  }, []);

  // Initialize Y.Doc + IndexedDB persistence per room
  useEffect(() => {
    if (!roomKey || !workspaceId) return undefined;

    const doc = new Y.Doc();
    ydocRef.current = doc;
    setYdoc(doc);
    setIdbReady(false);
    setPendingOfflineOps(0);
    setRemoteCursors({});
    setRemotePointers({});
    setSyncStatus(offlineRef.current || !navigator.onLine ? 'offline' : 'syncing');

    // Configure UndoManager for document blocks & title
    if (kind === 'doc') {
      const um = new Y.UndoManager([doc.getArray('blocks'), doc.getMap('meta')], {
        captureTimeout: 500
      });
      undoManagerRef.current = um;
    } else {
      undoManagerRef.current = null;
    }

    // Persist locally in IndexedDB so offline edits survive full page refreshes
    let persistence = null;
    try {
      persistence = new IndexeddbPersistence(`syncspace_${roomKey}`, doc);
      idbRef.current = persistence;
      persistence.on('synced', () => {
        setIdbReady(true);
        const bytes = Y.encodeStateAsUpdate(doc).byteLength;
        setTelemetry((prev) => ({ ...prev, stateBytes: bytes }));
        pushLog('IndexedDB', `Loaded local cache (${bytes} B) for ${roomKey}`);
      });
    } catch {
      setIdbReady(true);
    }

    const handleDocUpdate = (update, origin) => {
      const bytes = Y.encodeStateAsUpdate(doc).byteLength;
      const isRemote = origin === 'remote' || origin === 'idb';

      if (!isRemote && origin !== 'sync-initial') {
        setTelemetry((prev) => ({
          ...prev,
          stateBytes: bytes,
          localOps: prev.localOps + 1
        }));

        const isOnline =
          socket && socket.connected && !offlineRef.current && navigator.onLine;

        if (isOnline) {
          socket.emit('yjs:update', { roomKey, update });
          setSyncStatus('syncing');
        } else {
          setPendingOfflineOps((c) => c + 1);
          setSyncStatus('offline');
        }
      } else {
        setTelemetry((prev) => ({
          ...prev,
          stateBytes: bytes,
          remoteOps: origin === 'remote' ? prev.remoteOps + 1 : prev.remoteOps
        }));
      }
    };

    // Note: y-indexeddb uses its own persistence instance as origin
    const wrappedUpdate = (update, origin) => {
      if (origin === persistence) {
        const bytes = Y.encodeStateAsUpdate(doc).byteLength;
        setTelemetry((prev) => ({ ...prev, stateBytes: bytes }));
        return;
      }
      handleDocUpdate(update, origin);
    };

    doc.on('update', wrappedUpdate);

    return () => {
      doc.off('update', wrappedUpdate);
      undoManagerRef.current?.destroy();
      undoManagerRef.current = null;
      persistence?.destroy();
      idbRef.current = null;
      doc.destroy();
      ydocRef.current = null;
    };
  }, [roomKey, workspaceId, kind, socket, pushLog]);

  // Connect room to Socket.IO & run 2-step Yjs handshake on join / reconnect
  useEffect(() => {
    if (!socket || !roomKey || !workspaceId || !ydoc) return undefined;

    if (simulatedOffline || !navigator.onLine) {
      setSyncStatus('offline');
      return undefined;
    }

    let cancelled = false;

    const performJoin = () => {
      if (cancelled || offlineRef.current || !socket.connected) return;
      setSyncStatus('syncing');

      socket.emit('room:join', { kind, resourceId, workspaceId }, (ack) => {
        if (cancelled) return;
        if (!ack?.ok) {
          pushLog('Error', ack?.error || 'Failed to join sync room');
          onSyncErrorRef.current?.(ack?.error || 'Failed to join room');
          return;
        }
        if (Array.isArray(ack.users)) {
          setPresenceUsers(ack.users);
        }
        if (ack.telemetry) {
          setTelemetry((prev) => ({
            ...prev,
            revision: ack.telemetry.revision || prev.revision,
            stateBytes: ack.telemetry.stateBytes || prev.stateBytes
          }));
        }
        // Step 1 from client: ask server for any updates we missed while offline
        const clientSV = Y.encodeStateVector(ydoc);
        socket.emit('yjs:sync-step-1', { roomKey, stateVector: clientSV });
        pushLog('Sync', `Joined ${roomKey} · sent state vector (${clientSV.byteLength} B)`);
      });
    };

    const onSyncStep1 = ({ roomKey: rk, stateVector, revision }) => {
      if (rk !== roomKey || offlineRef.current) return;
      const sv = toUint8Array(stateVector);
      const diff = sv ? Y.encodeStateAsUpdate(ydoc, sv) : Y.encodeStateAsUpdate(ydoc);
      if (diff && diff.byteLength > 2) {
        socket.emit('yjs:sync-step-2', { roomKey, update: diff });
        pushLog('Merge', `Reconciled offline delta (${diff.byteLength} B) to server`);
      }
      setPendingOfflineOps(0);
      setSyncStatus('synced');
      setTelemetry((prev) => ({
        ...prev,
        revision: revision || prev.revision,
        lastSyncedAt: new Date().toLocaleTimeString(),
        mergedReconnects: prev.mergedReconnects + 1
      }));
    };

    const onSyncStep2 = ({ roomKey: rk, update, revision }) => {
      if (rk !== roomKey || offlineRef.current) return;
      const bytes = toUint8Array(update);
      if (bytes && bytes.byteLength > 0) {
        Y.applyUpdate(ydoc, bytes, 'remote');
      }
      setSyncStatus('synced');
      setPendingOfflineOps(0);
      setTelemetry((prev) => ({
        ...prev,
        revision: revision || prev.revision,
        stateBytes: Y.encodeStateAsUpdate(ydoc).byteLength,
        lastSyncedAt: new Date().toLocaleTimeString()
      }));
    };

    const onRemoteUpdate = ({ roomKey: rk, update, senderName, origin }) => {
      if (rk !== roomKey || offlineRef.current) return;
      const bytes = toUint8Array(update);
      if (bytes && bytes.byteLength > 0) {
        Y.applyUpdate(ydoc, bytes, 'remote');
        if (origin === 'reconnect-merge') {
          pushLog('Merge', `Merged offline edits from ${senderName}`);
        } else if (origin === 'snapshot-restore') {
          pushLog('Snapshot', `${senderName} restored a previous version`);
        }
      }
      setSyncStatus('synced');
      setTelemetry((prev) => ({
        ...prev,
        lastSyncedAt: new Date().toLocaleTimeString()
      }));
    };

    const onPersisted = ({ roomKey: rk, revision, stateBytes }) => {
      if (rk !== roomKey) return;
      setSyncStatus(offlineRef.current ? 'offline' : 'synced');
      setTelemetry((prev) => ({
        ...prev,
        revision,
        stateBytes,
        lastSyncedAt: new Date().toLocaleTimeString()
      }));
    };

    const onPresenceUpdate = ({ roomKey: rk, users }) => {
      if (rk !== roomKey) return;
      setPresenceUsers(users || []);
      // Prune stale cursors/pointers for users who left
      const activeSockets = new Set((users || []).map((u) => u.socketId));
      setRemoteCursors((prev) => {
        const next = {};
        for (const [sid, val] of Object.entries(prev)) {
          if (activeSockets.has(sid)) next[sid] = val;
        }
        return next;
      });
      setRemotePointers((prev) => {
        const next = {};
        for (const [sid, val] of Object.entries(prev)) {
          if (activeSockets.has(sid)) next[sid] = val;
        }
        return next;
      });
    };

    const onRemoteCursor = (payload) => {
      if (payload.roomKey !== roomKey || payload.socketId === socket.id) return;
      setRemoteCursors((prev) => ({
        ...prev,
        [payload.socketId]: payload
      }));
    };

    const onRemotePointer = (payload) => {
      if (payload.roomKey !== roomKey || payload.socketId === socket.id) return;
      setRemotePointers((prev) => ({
        ...prev,
        [payload.socketId]: payload
      }));
    };

    const onSyncError = (payload) => {
      if (payload?.roomKey && payload.roomKey !== roomKey) return;
      pushLog('Security', payload?.message || 'Sync error');
      onSyncErrorRef.current?.(payload?.message || 'Sync error');
    };

    const onConnect = () => performJoin();
    const onDisconnect = () => setSyncStatus('offline');

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('yjs:sync-step-1', onSyncStep1);
    socket.on('yjs:sync-step-2', onSyncStep2);
    socket.on('yjs:update', onRemoteUpdate);
    socket.on('yjs:persisted', onPersisted);
    socket.on('presence:update', onPresenceUpdate);
    socket.on('presence:cursor', onRemoteCursor);
    socket.on('presence:pointer', onRemotePointer);
    socket.on('sync:error', onSyncError);

    if (socket.connected) {
      performJoin();
    }

    return () => {
      cancelled = true;
      socket.emit('room:leave', { roomKey });
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('yjs:sync-step-1', onSyncStep1);
      socket.off('yjs:sync-step-2', onSyncStep2);
      socket.off('yjs:update', onRemoteUpdate);
      socket.off('yjs:persisted', onPersisted);
      socket.off('presence:update', onPresenceUpdate);
      socket.off('presence:cursor', onRemoteCursor);
      socket.off('presence:pointer', onRemotePointer);
      socket.off('sync:error', onSyncError);
    };
  }, [socket, roomKey, workspaceId, kind, resourceId, ydoc, simulatedOffline, pushLog]);

  // Listen to browser online/offline events
  useEffect(() => {
    const goOffline = () => {
      setSyncStatus('offline');
      pushLog('Network', 'Browser went offline — saving edits to IndexedDB');
    };
    const goOnline = () => {
      if (!offlineRef.current) {
        setSyncStatus('syncing');
        pushLog('Network', 'Connection restored — reconciling CRDT state');
      }
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, [pushLog]);

  const emitCursor = useCallback(
    (cursor) => {
      if (!socket || !socket.connected || !roomKey || offlineRef.current) return;
      socket.emit('presence:cursor', { roomKey, cursor });
    },
    [socket, roomKey]
  );

  const emitPointer = useCallback(
    (pointer) => {
      if (!socket || !socket.connected || !roomKey || offlineRef.current) return;
      socket.emit('presence:pointer', { roomKey, pointer });
    },
    [socket, roomKey]
  );

  const undo = useCallback(() => {
    undoManagerRef.current?.undo();
  }, []);

  const redo = useCallback(() => {
    undoManagerRef.current?.redo();
  }, []);

  // Deduplicate active collaborators by userId/socketId while keeping user info clean
  const activeUsers = presenceUsers.filter((u) => Boolean(u.userId));
  void user;

  return {
    roomKey,
    ydoc,
    idbReady,
    syncStatus: simulatedOffline ? 'offline' : syncStatus,
    presenceUsers: activeUsers,
    remoteCursors,
    remotePointers,
    pendingOfflineOps,
    telemetry,
    emitCursor,
    emitPointer,
    undo,
    redo
  };
}
