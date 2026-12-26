import React, { useState } from 'react';
import { apiRequest } from '../utils/api.js';

export function AuthModal({ onAuthenticated, initialShareCode = 'LIVE-DEMO' }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload = mode === 'login' ? { email, password } : { name, email, password };
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      onAuthenticated({
        token: data.token,
        user: data.user,
        persist: false
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleInstantDemo = async (role = 'editor') => {
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/guest', {
        method: 'POST',
        body: JSON.stringify({
          name: guestName.trim() || undefined,
          shareCode: initialShareCode,
          role
        })
      });
      onAuthenticated({
        token: data.token,
        user: data.user,
        workspaceId: data.workspaceId,
        persist: false
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-grid">
        <div className="auth-hero">
          <div className="brand-mark">
            <div className="brand-logo">S</div>
            <span>SyncSpace</span>
          </div>
          <h1>Real-time collaboration built beyond CRUD.</h1>
          <p>
            Open two browser tabs side by side to experience conflict-free CRDT editing,
            live remote cursors, offline IndexedDB resilience, multiplayer Kanban, and
            server-enforced RBAC.
          </p>

          <div className="feature-pills">
            <div className="feature-item">
              <strong>⚡ Yjs CRDT Sync</strong>
              <span>Zero lost updates when editing concurrently</span>
            </div>
            <div className="feature-item">
              <strong>🎯 Live Cursors & Pointers</strong>
              <span>Named carets & selections inside every block</span>
            </div>
            <div className="feature-item">
              <strong>📡 Offline-First IndexedDB</strong>
              <span>Keep typing offline, auto-merge on reconnect</span>
            </div>
            <div className="feature-item">
              <strong>🔐 Zero-Trust RBAC</strong>
              <span>Enforced on REST API & Socket.IO write events</span>
            </div>
          </div>
        </div>

        <div className="auth-card">
          <div style={{ marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 18, letterSpacing: '-0.02em' }}>
              Instant Live Demo
            </h2>
            <p style={{ margin: '4px 0 12px', fontSize: 12.5, color: 'var(--text-muted)' }}>
              Each tab gets its own collaborator identity & cursor color in the shared workspace.
            </p>

            <input
              className="input"
              placeholder="Optional display name (e.g. Interviewer)"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              style={{ marginBottom: 8 }}
            />

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1, height: 38 }}
                disabled={loading}
                onClick={() => handleInstantDemo('editor')}
              >
                {loading ? 'Joining…' : 'Enter Live Demo (Editor)'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 38 }}
                disabled={loading}
                onClick={() => handleInstantDemo('viewer')}
                title="Test read-only RBAC enforcement"
              >
                Viewer
              </button>
            </div>
          </div>

          <div className="divider-text">or sign in with an account</div>

          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              Create Account
            </button>
          </div>

          {error && <div className="form-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            {mode === 'register' && (
              <div className="form-field">
                <label className="form-label" htmlFor="auth-name">Full Name</label>
                <input
                  id="auth-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  required
                />
              </div>
            )}

            <div className="form-field">
              <label className="form-label" htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@syncspace.demo"
                required
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                minLength={6}
              />
            </div>

            <button
              type="submit"
              className="btn btn-secondary"
              style={{ width: '100%', height: 38 }}
              disabled={loading}
            >
              {loading
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
