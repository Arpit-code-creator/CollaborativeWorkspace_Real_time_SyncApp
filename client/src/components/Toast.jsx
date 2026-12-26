import React from 'react';

export function ToastContainer({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast ${t.type || 'info'}`}
          onClick={() => onDismiss(t.id)}
          role="status"
        >
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
