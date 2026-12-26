import React from 'react';
import { getInitials } from '../utils/helpers.js';

export function Sidebar({
  open,
  workspaces,
  activeWorkspace,
  documents,
  activeView,
  activeDocId,
  user,
  role,
  theme,
  onSelectWorkspace,
  onCreateWorkspace,
  onJoinWorkspace,
  onSelectDoc,
  onCreateDoc,
  onDeleteDoc,
  onOpenKanban,
  onToggleTheme,
  onSignOut
}) {
  const canEdit = role === 'owner' || role === 'editor';

  return (
    <aside className={`sidebar ${open ? '' : 'collapsed'}`} aria-label="Workspace navigation">
      <div className="sidebar-brand">
        <div className="brand-mark">
          <div className="brand-logo">S</div>
          <span>SyncSpace</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? '☀️' : '🌙'}
        </button>
      </div>

      <div className="sidebar-workspace-box">
        <div className="ws-selector">
          <span aria-hidden="true">{activeWorkspace?.icon || '⚡'}</span>
          <select
            aria-label="Select workspace"
            value={activeWorkspace?.id || ''}
            onChange={(e) => onSelectWorkspace(e.target.value)}
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="sidebar-scroll">
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Workspace</span>
          </div>
          <button
            type="button"
            className={`nav-item ${activeView === 'kanban' ? 'active' : ''}`}
            onClick={onOpenKanban}
          >
            <span aria-hidden="true">🗂️</span>
            <span className="nav-item-label">Kanban Board</span>
            <span className="nav-item-meta">Live</span>
          </button>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Pages ({documents.length})</span>
            {canEdit && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ height: 22, padding: '0 6px' }}
                onClick={onCreateDoc}
                title="Create new collaborative page"
              >
                + New
              </button>
            )}
          </div>

          {documents.map((doc) => {
            const isActive = activeView === 'doc' && activeDocId === doc.id;
            return (
              <div
                key={doc.id}
                role="button"
                tabIndex={0}
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelectDoc(doc.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectDoc(doc.id);
                }}
              >
                <span aria-hidden="true">{doc.icon || '📄'}</span>
                <span className="nav-item-label">{doc.title}</span>
                {canEdit && documents.length > 1 && (
                  <button
                    type="button"
                    className="nav-item-delete"
                    title="Delete page"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteDoc(doc.id, doc.title);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Manage</span>
          </div>
          <button type="button" className="nav-item" onClick={onCreateWorkspace}>
            <span aria-hidden="true">＋</span>
            <span className="nav-item-label">New Workspace</span>
          </button>
          <button type="button" className="nav-item" onClick={onJoinWorkspace}>
            <span aria-hidden="true">🔗</span>
            <span className="nav-item-label">Join with Code</span>
          </button>
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="user-card">
          <div
            className="avatar"
            style={{ backgroundColor: user?.avatarColor || '#4F46E5' }}
          >
            {getInitials(user?.name)}
          </div>
          <div className="user-card-info">
            <div className="user-card-name">{user?.name}</div>
            <div className="user-card-role">
              {role} {user?.isGuest ? '· Guest' : ''}
            </div>
          </div>
          <span className={`badge badge-role-${role || 'viewer'}`}>
            {role || 'viewer'}
          </span>
        </div>

        <div className="sidebar-actions-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            onClick={onSignOut}
          >
            Switch Account
          </button>
        </div>
      </div>
    </aside>
  );
}
