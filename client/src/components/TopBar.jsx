import React from 'react';
import { getInitials } from '../utils/helpers.js';

export function TopBar({
  sidebarOpen,
  onToggleSidebar,
  breadcrumb,
  syncStatus,
  pendingOfflineOps,
  presenceUsers,
  simulatedOffline,
  onToggleOffline,
  onOpenShare,
  onOpenHistory,
  onOpenInspector,
  activeView,
  role,
  activeDrawer
}) {
  const statusLabel =
    syncStatus === 'offline'
      ? pendingOfflineOps > 0
        ? `Offline · ${pendingOfflineOps} queued`
        : 'Offline · Local'
      : syncStatus === 'syncing'
        ? 'Syncing…'
        : 'Synced';

  const visibleAvatars = presenceUsers.slice(0, 4);
  const overflowCount = Math.max(0, presenceUsers.length - visibleAvatars.length);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          aria-label="Toggle sidebar"
        >
          ☰
        </button>

        <div className="topbar-title-group">
          <span className="topbar-breadcrumb">{breadcrumb}</span>
          <span className={`sync-pill ${syncStatus}`} title="Real-time CRDT sync state">
            <span className="sync-dot" />
            {statusLabel}
          </span>
          {role === 'viewer' && (
            <span className="badge badge-role-viewer">Read-Only</span>
          )}
        </div>
      </div>

      <div className="topbar-right">
        <div className="avatar-stack hide-mobile" title={`${presenceUsers.length} active in room`}>
          {visibleAvatars.map((u) => (
            <div
              key={u.socketId || u.userId}
              className="avatar avatar-sm"
              style={{ backgroundColor: u.avatarColor || '#4F46E5' }}
              title={`${u.name} (${u.role})`}
            >
              {getInitials(u.name)}
            </div>
          ))}
          {overflowCount > 0 && (
            <div className="avatar-overflow">+{overflowCount}</div>
          )}
        </div>

        <button
          type="button"
          className={`btn btn-secondary btn-sm offline-toggle ${simulatedOffline ? 'active' : ''}`}
          onClick={onToggleOffline}
          title="Simulate dropping internet to test offline IndexedDB edits & CRDT merge"
        >
          {simulatedOffline ? '📡 Go Online' : '⚡ Sim Offline'}
        </button>

        {activeView === 'doc' && (
          <button
            type="button"
            className={`btn btn-sm ${activeDrawer === 'history' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={onOpenHistory}
          >
            History
          </button>
        )}

        <button
          type="button"
          className={`btn btn-sm hide-mobile ${
            activeDrawer === 'inspector' ? 'btn-primary' : 'btn-secondary'
          }`}
          onClick={onOpenInspector}
        >
          Inspector
        </button>

        <button type="button" className="btn btn-primary btn-sm" onClick={onOpenShare}>
          Share
        </button>
      </div>
    </header>
  );
}
