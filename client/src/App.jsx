import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { apiRequest } from './utils/api.js';
import { clearSession, getStoredUser, getToken, saveSession } from './utils/authStorage.js';
import { useYjsRoom } from './hooks/useYjsRoom.js';
import { AuthModal } from './components/AuthModal.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { TopBar } from './components/TopBar.jsx';
import { BlockEditor } from './components/BlockEditor.jsx';
import { KanbanBoard } from './components/KanbanBoard.jsx';
import { ShareModal } from './components/ShareModal.jsx';
import { HistoryDrawer } from './components/HistoryDrawer.jsx';
import { SyncInspector } from './components/SyncInspector.jsx';
import { WorkspaceModal } from './components/WorkspaceModal.jsx';
import { ToastContainer } from './components/Toast.jsx';

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('syncspace_theme') || 'light');
  const [booting, setBooting] = useState(true);
  const [token, setToken] = useState(() => getToken());
  const [user, setUser] = useState(() => getStoredUser());

  const [workspaces, setWorkspaces] = useState([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(null);
  const [activeWorkspace, setActiveWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [activeView, setActiveView] = useState('doc'); // 'doc' | 'kanban'
  const [activeDocId, setActiveDocId] = useState(null);
  const [role, setRole] = useState('editor');

  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth > 900);
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState(null); // null | 'history' | 'inspector'
  const [shareOpen, setShareOpen] = useState(false);
  const [wsModalMode, setWsModalMode] = useState(null); // null | 'create' | 'join'
  const [toasts, setToasts] = useState([]);
  const [eventLog, setEventLog] = useState([]);

  const socketRef = useRef(null);
  const [socket, setSocket] = useState(null);
  const pendingDocFromUrlRef = useRef(null);

  const pushToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushEventLog = useCallback((entry) => {
    setEventLog((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  // Apply theme to root document
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('syncspace_theme', theme);
  }, [theme]);

  // Read initial URL invite params (?join=LIVE-DEMO&doc=...)
  const initialJoinCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('join') || '').trim().toUpperCase() || null;
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const docParam = params.get('doc');
    if (docParam) pendingDocFromUrlRef.current = docParam;
  }, []);

  // Load workspace details (docs + members + live role)
  const loadWorkspaceDetails = useCallback(
    async (wsId, preferredDocId = null) => {
      if (!wsId) return;
      try {
        const data = await apiRequest(`/api/workspaces/${wsId}`);
        setActiveWorkspace(data.workspace);
        setRole(data.workspace.role || 'viewer');
        setMembers(data.members || []);
        setDocuments(data.documents || []);

        const targetDocId = preferredDocId || pendingDocFromUrlRef.current;
        pendingDocFromUrlRef.current = null;

        if (targetDocId && data.documents.some((d) => d.id === targetDocId)) {
          setActiveDocId(targetDocId);
        } else {
          setActiveDocId((prev) => {
            if (prev && data.documents.some((d) => d.id === prev)) return prev;
            return data.documents[0]?.id || null;
          });
        }
      } catch (err) {
        pushToast(err.message, 'error');
      }
    },
    [pushToast]
  );

  // Load all user workspaces
  const loadWorkspaces = useCallback(
    async (preferredWsId = null) => {
      const data = await apiRequest('/api/workspaces');
      const list = data.workspaces || [];
      setWorkspaces(list);
      const nextId =
        (preferredWsId && list.some((w) => w.id === preferredWsId) && preferredWsId) ||
        list[0]?.id ||
        null;
      setActiveWorkspaceId(nextId);
      if (nextId) {
        await loadWorkspaceDetails(nextId);
      }
    },
    [loadWorkspaceDetails]
  );

  // Bootstrap auth session (and auto-join as distinct guest tab if ?join=... link opened!)
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const existingToken = getToken();
        if (existingToken) {
          const me = await apiRequest('/api/auth/me');
          if (!mounted) return;
          setToken(existingToken);
          setUser(me.user);
          let preferredWsId = null;
          if (initialJoinCode) {
            try {
              const joined = await apiRequest('/api/workspaces/join', {
                method: 'POST',
                body: JSON.stringify({ shareCode: initialJoinCode })
              });
              preferredWsId = joined.workspace?.id || null;
            } catch {
              // ignore invalid code
            }
          }
          await loadWorkspaces(preferredWsId);
        } else if (initialJoinCode) {
          // Frictionless 2nd-tab interview flow: auto-create guest collaborator
          const guest = await apiRequest('/api/auth/guest', {
            method: 'POST',
            body: JSON.stringify({ shareCode: initialJoinCode })
          });
          if (!mounted) return;
          saveSession(guest.token, guest.user, { persist: false });
          setToken(guest.token);
          setUser(guest.user);
          await loadWorkspaces(guest.workspaceId);
          pushToast(`Joined live session as ${guest.user.name}`, 'success');
        }
      } catch {
        clearSession();
        if (mounted) {
          setToken(null);
          setUser(null);
        }
      } finally {
        if (mounted) setBooting(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [initialJoinCode, loadWorkspaces, pushToast]);

  // Connect / disconnect Socket.IO based on token & simulated offline toggle
  useEffect(() => {
    if (!token) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocket(null);
      return undefined;
    }

    const s = io({
      auth: { token },
      transports: ['websocket', 'polling'],
      autoConnect: !simulatedOffline
    });

    socketRef.current = s;
    setSocket(s);

    const onDocMetaUpdated = (meta) => {
      setDocuments((prev) =>
        prev.map((d) => (d.id === meta.id ? { ...d, ...meta } : d))
      );
    };

    const onDocCreated = (summary) => {
      setDocuments((prev) => {
        if (prev.some((d) => d.id === summary.id)) return prev;
        return [summary, ...prev];
      });
    };

    const onDocDeleted = ({ documentId }) => {
      setDocuments((prev) => {
        const next = prev.filter((d) => d.id !== documentId);
        setActiveDocId((curr) => (curr === documentId ? next[0]?.id || null : curr));
        return next;
      });
    };

    const onRoleUpdated = ({ workspaceId, role: nextRole }) => {
      if (workspaceId === activeWorkspaceId) {
        setRole(nextRole);
        setMembers((prev) =>
          prev.map((m) => (m.userId === user?.id ? { ...m, role: nextRole } : m))
        );
        pushToast(
          nextRole === 'viewer'
            ? 'Your role changed to Viewer — editing is now locked.'
            : 'Your role changed to Editor — live editing enabled!',
          nextRole === 'viewer' ? 'warning' : 'success'
        );
        pushEventLog({
          id: `${Date.now()}_rbac`,
          type: 'RBAC',
          message: `Live permission change enforced: ${nextRole}`,
          time: new Date().toLocaleTimeString()
        });
      }
    };

    const onRemoved = ({ workspaceId }) => {
      if (workspaceId === activeWorkspaceId) {
        pushToast('You were removed from this workspace.', 'warning');
        loadWorkspaces();
      }
    };

    s.on('doc:meta-updated', onDocMetaUpdated);
    s.on('doc:created', onDocCreated);
    s.on('doc:deleted', onDocDeleted);
    s.on('workspace:role-updated', onRoleUpdated);
    s.on('workspace:removed', onRemoved);

    return () => {
      s.off('doc:meta-updated', onDocMetaUpdated);
      s.off('doc:created', onDocCreated);
      s.off('doc:deleted', onDocDeleted);
      s.off('workspace:role-updated', onRoleUpdated);
      s.off('workspace:removed', onRemoved);
      s.disconnect();
    };
  }, [token, activeWorkspaceId, user?.id, loadWorkspaces, pushToast, pushEventLog]);

  // Toggle simulated offline cleanly on active socket
  useEffect(() => {
    const s = socketRef.current;
    if (!s) return;
    if (simulatedOffline) {
      if (s.connected) s.disconnect();
      pushEventLog({
        id: `${Date.now()}_off`,
        type: 'Offline',
        message: 'Simulated disconnect — edits now queue locally in IndexedDB',
        time: new Date().toLocaleTimeString()
      });
    } else if (!s.connected && token) {
      s.connect();
      pushEventLog({
        id: `${Date.now()}_on`,
        type: 'Network',
        message: 'Reconnecting socket — starting 2-step CRDT merge handshake',
        time: new Date().toLocaleTimeString()
      });
    }
  }, [simulatedOffline, token, pushEventLog]);

  // Subscribe socket to workspace room for doc creation/deletion/rename updates
  useEffect(() => {
    if (socket && socket.connected && activeWorkspaceId) {
      socket.emit('workspace:subscribe', { workspaceId: activeWorkspaceId });
    }
  }, [socket, activeWorkspaceId]);

  const activeKind = activeView === 'kanban' ? 'board' : 'doc';
  const activeResourceId = activeView === 'kanban' ? activeWorkspaceId : activeDocId;

  const yjsRoom = useYjsRoom({
    socket,
    workspaceId: activeWorkspaceId,
    kind: activeKind,
    resourceId: activeResourceId,
    user,
    simulatedOffline,
    onSyncError: (msg) => pushToast(msg, 'error'),
    onEventLog: pushEventLog
  });

  const canEdit = role === 'owner' || role === 'editor';

  const handleAuthenticated = async ({ token: newToken, user: newUser, workspaceId, persist }) => {
    saveSession(newToken, newUser, { persist });
    setToken(newToken);
    setUser(newUser);
    try {
      await loadWorkspaces(workspaceId || null);
      pushToast(`Welcome, ${newUser.name}!`, 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  };

  const handleSignOut = () => {
    clearSession();
    socketRef.current?.disconnect();
    setToken(null);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setActiveWorkspace(null);
    setDocuments([]);
    setActiveDocId(null);
    setSimulatedOffline(false);
  };

  const handleCreateDoc = async () => {
    if (!activeWorkspaceId || !canEdit) return;
    try {
      const data = await apiRequest(`/api/documents/workspace/${activeWorkspaceId}`, {
        method: 'POST',
        body: JSON.stringify({ title: 'Untitled Page', icon: '📄' })
      });
      setDocuments((prev) =>
        prev.some((d) => d.id === data.document.id) ? prev : [data.document, ...prev]
      );
      setActiveDocId(data.document.id);
      setActiveView('doc');
      pushToast('Created new page.', 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  };

  const handleDeleteDoc = async (docId, title) => {
    if (!window.confirm(`Delete "${title}"? This removes the page for all collaborators.`)) {
      return;
    }
    try {
      await apiRequest(`/api/documents/${docId}`, { method: 'DELETE' });
      const nextDocs = documents.filter((d) => d.id !== docId);
      setDocuments(nextDocs);
      if (activeDocId === docId) {
        setActiveDocId(nextDocs[0]?.id || null);
      }
      pushToast(`Deleted "${title}"`, 'info');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  };

  const handleSelectWorkspace = async (wsId) => {
    setActiveWorkspaceId(wsId);
    setActiveView('doc');
    await loadWorkspaceDetails(wsId);
  };

  const handleWorkspaceModalDone = async (ws) => {
    setWsModalMode(null);
    await loadWorkspaces(ws.id);
    setActiveView('doc');
    pushToast(`Opened workspace "${ws.name}"`, 'success');
  };

  const activeDocMeta = documents.find((d) => d.id === activeDocId) || null;
  const breadcrumb =
    activeView === 'kanban'
      ? `${activeWorkspace?.name || 'Workspace'} / Kanban`
      : activeDocMeta?.title || activeWorkspace?.name || 'SyncSpace';

  if (booting) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <div style={{ fontSize: 13.5, fontWeight: 500 }}>Connecting to SyncSpace…</div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <>
        <AuthModal
          onAuthenticated={handleAuthenticated}
          initialShareCode={initialJoinCode || 'LIVE-DEMO'}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        open={sidebarOpen}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        documents={documents}
        activeView={activeView}
        activeDocId={activeDocId}
        user={user}
        role={role}
        theme={theme}
        onSelectWorkspace={handleSelectWorkspace}
        onCreateWorkspace={() => setWsModalMode('create')}
        onJoinWorkspace={() => setWsModalMode('join')}
        onSelectDoc={(id) => {
          setActiveDocId(id);
          setActiveView('doc');
          if (window.innerWidth <= 900) setSidebarOpen(false);
        }}
        onCreateDoc={handleCreateDoc}
        onDeleteDoc={handleDeleteDoc}
        onOpenKanban={() => {
          setActiveView('kanban');
          if (activeDrawer === 'history') setActiveDrawer(null);
          if (window.innerWidth <= 900) setSidebarOpen(false);
        }}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSignOut={handleSignOut}
      />

      <main className="main-area">
        <TopBar
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((o) => !o)}
          breadcrumb={breadcrumb}
          syncStatus={yjsRoom.syncStatus}
          pendingOfflineOps={yjsRoom.pendingOfflineOps}
          presenceUsers={yjsRoom.presenceUsers}
          simulatedOffline={simulatedOffline}
          onToggleOffline={() => setSimulatedOffline((v) => !v)}
          onOpenShare={() => {
            loadWorkspaceDetails(activeWorkspaceId);
            setShareOpen(true);
          }}
          onOpenHistory={() =>
            setActiveDrawer((d) => (d === 'history' ? null : 'history'))
          }
          onOpenInspector={() =>
            setActiveDrawer((d) => (d === 'inspector' ? null : 'inspector'))
          }
          activeView={activeView}
          role={role}
          activeDrawer={activeDrawer}
        />

        {yjsRoom.syncStatus === 'offline' && (
          <div className="status-banner offline">
            <span>
              <strong>Offline Mode:</strong> Changes are saved locally in IndexedDB
              {yjsRoom.pendingOfflineOps > 0
                ? ` (${yjsRoom.pendingOfflineOps} pending update${yjsRoom.pendingOfflineOps === 1 ? '' : 's'})`
                : ''}{' '}
              and will automatically CRDT-merge on reconnect.
            </span>
            {simulatedOffline && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSimulatedOffline(false)}
              >
                Reconnect Now
              </button>
            )}
          </div>
        )}

        {role === 'viewer' && yjsRoom.syncStatus !== 'offline' && (
          <div className="status-banner readonly">
            <span>
              <strong>Read-Only Access:</strong> You are viewing as a{' '}
              <code>viewer</code>. Server-side RBAC blocks all REST & Socket.IO write events.
            </span>
            {activeWorkspace?.isPublicDemo && user?.isGuest && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShareOpen(true)}
              >
                Switch Role
              </button>
            )}
          </div>
        )}

        <div className="workspace-body">
          <div className="view-scroll">
            {activeView === 'kanban' ? (
              <KanbanBoard
                ydoc={yjsRoom.ydoc}
                canEdit={canEdit}
                user={user}
                remotePointers={yjsRoom.remotePointers}
                emitPointer={yjsRoom.emitPointer}
                onReadOnlyAttempt={() =>
                  pushToast('Read-only access: Viewers cannot modify the Kanban board.', 'warning')
                }
              />
            ) : (
              <BlockEditor
                ydoc={yjsRoom.ydoc}
                documentMeta={activeDocMeta}
                canEdit={canEdit}
                remoteCursors={yjsRoom.remoteCursors}
                telemetry={yjsRoom.telemetry}
                syncStatus={yjsRoom.syncStatus}
                idbReady={yjsRoom.idbReady}
                emitCursor={yjsRoom.emitCursor}
                onUndo={yjsRoom.undo}
                onRedo={yjsRoom.redo}
                onReadOnlyAttempt={() =>
                  pushToast('Read-only access: Viewers cannot edit documents.', 'warning')
                }
              />
            )}
          </div>

          {activeDrawer === 'history' && activeView === 'doc' && (
            <HistoryDrawer
              documentId={activeDocId}
              canEdit={canEdit}
              onClose={() => setActiveDrawer(null)}
              onToast={pushToast}
            />
          )}

          {activeDrawer === 'inspector' && (
            <SyncInspector
              workspaceId={activeWorkspaceId}
              roomKey={yjsRoom.roomKey}
              role={role}
              syncStatus={yjsRoom.syncStatus}
              simulatedOffline={simulatedOffline}
              pendingOfflineOps={yjsRoom.pendingOfflineOps}
              telemetry={yjsRoom.telemetry}
              presenceUsers={yjsRoom.presenceUsers}
              eventLog={eventLog}
              onClose={() => setActiveDrawer(null)}
            />
          )}
        </div>
      </main>

      {shareOpen && activeWorkspace && (
        <ShareModal
          workspace={activeWorkspace}
          members={members}
          currentUser={user}
          currentRole={role}
          activeDocId={activeDocId}
          onClose={() => setShareOpen(false)}
          onMembersChanged={() => loadWorkspaceDetails(activeWorkspaceId)}
          onToast={pushToast}
        />
      )}

      {wsModalMode && (
        <WorkspaceModal
          mode={wsModalMode}
          onClose={() => setWsModalMode(null)}
          onComplete={handleWorkspaceModalDone}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
