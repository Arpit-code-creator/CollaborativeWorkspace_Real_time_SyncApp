import React, { useEffect, useState } from 'react';
import { apiRequest } from '../utils/api.js';
import { formatBytes, formatTimeAgo } from '../utils/helpers.js';

export function SyncInspector({
  workspaceId,
  roomKey,
  role,
  syncStatus,
  simulatedOffline,
  pendingOfflineOps,
  telemetry,
  presenceUsers,
  eventLog,
  onClose
}) {
  const [activity, setActivity] = useState([]);

  useEffect(() => {
    if (!workspaceId) return undefined;
    let active = true;
    apiRequest(`/api/board/${workspaceId}/activity`)
      .then((data) => {
        if (active) setActivity(data.activity || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workspaceId, telemetry.revision]);

  return (
    <aside className="side-drawer" aria-label="Sync and CRDT Inspector">
      <div className="drawer-header">
        <h3>Sync & CRDT Inspector</h3>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="drawer-body">
        <div className="telemetry-grid">
          <div className="metric-box">
            <div className="metric-label">Transport</div>
            <div className="metric-value">
              {simulatedOffline ? 'SIM-OFFLINE' : syncStatus.toUpperCase()}
            </div>
          </div>
          <div className="metric-box">
            <div className="metric-label">RBAC Role</div>
            <div className="metric-value">{(role || 'viewer').toUpperCase()}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">CRDT State</div>
            <div className="metric-value">{formatBytes(telemetry.stateBytes)}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">DB Revision</div>
            <div className="metric-value">#{telemetry.revision}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Local / Remote</div>
            <div className="metric-value">
              {telemetry.localOps} / {telemetry.remoteOps}
            </div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Offline Queue</div>
            <div className="metric-value">{pendingOfflineOps} ops</div>
          </div>
        </div>

        <div>
          <div className="form-label" style={{ marginBottom: 6 }}>
            Active Room ({roomKey || '—'})
          </div>
          <div className="event-log-list">
            {presenceUsers.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                No active remote peers connected.
              </div>
            ) : (
              presenceUsers.map((u) => (
                <div
                  key={u.socketId || u.userId}
                  className="event-log-item"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: '50%',
                        backgroundColor: u.avatarColor || '#4F46E5'
                      }}
                    />
                    <span style={{ fontWeight: 600 }}>{u.name}</span>
                  </div>
                  <span className={`badge badge-role-${u.role}`}>{u.role}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div>
          <div className="form-label" style={{ marginBottom: 6 }}>
            Live Sync Events
          </div>
          <div className="event-log-list">
            {eventLog.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Toggle Simulate Offline or edit with two tabs to inspect CRDT handshakes.
              </div>
            ) : (
              eventLog.slice(0, 12).map((item) => (
                <div key={item.id} className="event-log-item">
                  <div className="event-log-top">
                    <span>{item.type}</span>
                    <span className="event-log-time">{item.time}</span>
                  </div>
                  <div className="event-log-desc">{item.message}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div>
          <div className="form-label" style={{ marginBottom: 6 }}>
            Workspace Audit Log (MongoDB)
          </div>
          <div className="event-log-list">
            {activity.slice(0, 10).map((a) => (
              <div key={a.id} className="event-log-item">
                <div className="event-log-top">
                  <span>{a.userName}</span>
                  <span className="event-log-time">{formatTimeAgo(a.createdAt)}</span>
                </div>
                <div className="event-log-desc">
                  <strong>{a.action}</strong> — {a.details || a.target}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
