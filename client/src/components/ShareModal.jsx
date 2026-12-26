import React, { useState } from 'react';
import { apiRequest } from '../utils/api.js';
import { getInitials } from '../utils/helpers.js';

export function ShareModal({
  workspace,
  members,
  currentUser,
  currentRole,
  activeDocId,
  onClose,
  onMembersChanged,
  onToast
}) {
  const [busyId, setBusyId] = useState(null);

  const shareUrl = `${window.location.origin}/?join=${encodeURIComponent(
    workspace?.shareCode || ''
  )}${activeDocId ? `&doc=${encodeURIComponent(activeDocId)}` : ''}`;

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copied to clipboard!`, 'success');
    } catch {
      onToast('Could not copy automatically — select and copy manually.', 'warning');
    }
  };

  const handleRoleChange = async (memberId, nextRole) => {
    setBusyId(memberId);
    try {
      await apiRequest(`/api/workspaces/${workspace.id}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole })
      });
      onToast(`Permission updated to ${nextRole}`, 'success');
      onMembersChanged?.();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (memberId) => {
    setBusyId(memberId);
    try {
      await apiRequest(`/api/workspaces/${workspace.id}/members/${memberId}`, {
        method: 'DELETE'
      });
      onToast('Member removed from workspace.', 'info');
      onMembersChanged?.();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const isOwner = currentRole === 'owner';
  const canSelfDemoToggle = workspace?.isPublicDemo && currentUser?.isGuest;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card wide"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Share workspace and manage permissions"
      >
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Share & Access Control</h2>
            <p className="modal-subtitle">
              Open this link in a second tab to see live cursors and CRDT sync side by side.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            ×
          </button>
        </div>

        <label className="form-label">Invite Link</label>
        <div className="share-link-row" style={{ marginTop: 6 }}>
          <input className="input" value={shareUrl} readOnly />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => copyText(shareUrl, 'Invite link')}
          >
            Copy
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-app)',
            border: '1px solid var(--border-subtle)',
            marginBottom: 18
          }}
        >
          <div style={{ fontSize: 12.5 }}>
            Workspace Code:{' '}
            <strong style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.06em' }}>
              {workspace?.shareCode}
            </strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => copyText(workspace?.shareCode || '', 'Share code')}
            >
              Copy Code
            </button>
            <a
              className="btn btn-secondary btn-sm"
              href={shareUrl}
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: 'none' }}
            >
              Open 2nd Tab ↗
            </a>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10
          }}
        >
          <span className="form-label">Members ({members.length})</span>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            RBAC enforced server-side on REST & Socket.IO
          </span>
        </div>

        <div className="member-list">
          {members.map((m) => {
            const isSelf = m.userId === currentUser?.id;
            const allowEditRole =
              m.role !== 'owner' && (isOwner || (canSelfDemoToggle && isSelf));

            return (
              <div key={m.userId} className="member-row">
                <div className="member-meta">
                  <div
                    className="avatar"
                    style={{ backgroundColor: m.avatarColor || '#4F46E5' }}
                  >
                    {getInitials(m.name)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="member-name">
                      {m.name} {isSelf ? '(You)' : ''}
                    </div>
                    <div className="member-email">
                      {m.isGuest ? 'Guest session' : m.email}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {allowEditRole ? (
                    <select
                      className="select"
                      value={m.role}
                      disabled={busyId === m.userId}
                      onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                      aria-label={`Role for ${m.name}`}
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer (Read-Only)</option>
                    </select>
                  ) : (
                    <span className={`badge badge-role-${m.role}`}>{m.role}</span>
                  )}

                  {isOwner && m.role !== 'owner' && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === m.userId}
                      onClick={() => handleRemove(m.userId)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
