import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../utils/api.js';
import { formatTimeAgo } from '../utils/helpers.js';

export function HistoryDrawer({ documentId, canEdit, onClose, onToast }) {
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [restoringId, setRestoringId] = useState(null);

  const loadSnapshots = useCallback(async () => {
    if (!documentId) return;
    setLoading(true);
    try {
      const data = await apiRequest(`/api/documents/${documentId}/snapshots`);
      setSnapshots(data.snapshots || []);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [documentId, onToast]);

  useEffect(() => {
    loadSnapshots();
  }, [loadSnapshots]);

  const handleSaveSnapshot = async (e) => {
    e.preventDefault();
    if (!canEdit || !documentId) return;
    setSaving(true);
    try {
      await apiRequest(`/api/documents/${documentId}/snapshots`, {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim() || `Version · ${new Date().toLocaleTimeString()}`
        })
      });
      setLabel('');
      onToast('Version snapshot saved to MongoDB.', 'success');
      await loadSnapshots();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (snap) => {
    if (!canEdit || !documentId) return;
    setRestoringId(snap.id);
    try {
      await apiRequest(`/api/documents/${documentId}/snapshots/${snap.id}/restore`, {
        method: 'POST'
      });
      onToast(`Restored "${snap.label}" across all connected tabs.`, 'success');
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <aside className="side-drawer" aria-label="Version history">
      <div className="drawer-header">
        <h3>Version History</h3>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="drawer-body">
        {canEdit && (
          <form onSubmit={handleSaveSnapshot} style={{ display: 'flex', gap: 6 }}>
            <input
              className="input"
              style={{ height: 34, fontSize: 12.5 }}
              placeholder="Snapshot label (optional)…"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm" style={{ height: 34 }} disabled={saving}>
              {saving ? '…' : 'Save'}
            </button>
          </form>
        )}

        {loading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading snapshots…</div>
        ) : snapshots.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            No snapshots yet. Save a point-in-time checkpoint above.
          </div>
        ) : (
          snapshots.map((snap) => (
            <div key={snap.id} className="snapshot-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>{snap.label}</strong>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {formatTimeAgo(snap.createdAt)}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                By {snap.createdByName} · {snap.wordCount} words
              </div>

              {snap.previewBlocks?.length > 0 && (
                <div className="snapshot-preview">
                  {snap.previewBlocks
                    .filter((b) => b.text?.trim())
                    .slice(0, 4)
                    .map((b, i) => (
                      <div key={i} style={{ marginBottom: 4 }}>
                        {b.text}
                      </div>
                    ))}
                </div>
              )}

              {canEdit && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 9, width: '100%' }}
                  disabled={restoringId === snap.id}
                  onClick={() => handleRestore(snap)}
                >
                  {restoringId === snap.id ? 'Restoring…' : 'Restore Version'}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
