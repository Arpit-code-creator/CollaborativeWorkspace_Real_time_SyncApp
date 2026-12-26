import React, { useState } from 'react';
import { apiRequest } from '../utils/api.js';

export function WorkspaceModal({ mode, onClose, onComplete }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [shareCode, setShareCode] = useState('');
  const [defaultShareRole, setDefaultShareRole] = useState('editor');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'create') {
        const data = await apiRequest('/api/workspaces', {
          method: 'POST',
          body: JSON.stringify({ name, description, defaultShareRole })
        });
        onComplete(data.workspace);
      } else {
        const data = await apiRequest('/api/workspaces/join', {
          method: 'POST',
          body: JSON.stringify({ shareCode })
        });
        onComplete(data.workspace);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">
              {mode === 'create' ? 'Create Workspace' : 'Join Workspace'}
            </h2>
            <p className="modal-subtitle">
              {mode === 'create'
                ? 'Starts with a collaborative CRDT document and Kanban board.'
                : 'Enter an 8-character invite code (or LIVE-DEMO).'}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            ×
          </button>
        </div>

        {error && <div className="form-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {mode === 'create' ? (
            <>
              <div className="form-field">
                <label className="form-label" htmlFor="ws-name">Workspace Name</label>
                <input
                  id="ws-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Product Roadmap"
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="ws-desc">Description</label>
                <input
                  id="ws-desc"
                  className="input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional summary"
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="ws-default-role">Default Invite Role</label>
                <select
                  id="ws-default-role"
                  className="select"
                  style={{ height: 38 }}
                  value={defaultShareRole}
                  onChange={(e) => setDefaultShareRole(e.target.value)}
                >
                  <option value="editor">Editor (Can edit & sync)</option>
                  <option value="viewer">Viewer (Read-only)</option>
                </select>
              </div>
            </>
          ) : (
            <div className="form-field">
              <label className="form-label" htmlFor="ws-code">Share Code</label>
              <input
                id="ws-code"
                className="input"
                style={{ fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}
                value={shareCode}
                onChange={(e) => setShareCode(e.target.value)}
                placeholder="LIVE-DEMO"
                required
              />
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Working…' : mode === 'create' ? 'Create' : 'Join'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
