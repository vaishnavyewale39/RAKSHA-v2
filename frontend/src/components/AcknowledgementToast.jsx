import React from 'react';

const AcknowledgementToast = ({
  notification,
  onDismiss,
  soundEnabled,
  onToggleSound
}) => {
  if (!notification) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: '84px',
        right: '24px',
        zIndex: 50,
        width: 'min(400px, calc(100vw - 32px))',
        backgroundColor: '#131A16',
        border: '1px solid rgba(112, 180, 138, 0.55)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 18px',
        boxShadow: '0 12px 36px rgba(0, 0, 0, 0.65), 0 0 20px rgba(112, 180, 138, 0.18)',
        animation: 'rakshaSlideIn 0.28s ease-out'
      }}
    >
      <style>{`
        @keyframes rakshaSlideIn {
          from { opacity: 0; transform: translateY(-10px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--safe-green)', letterSpacing: '0.5px' }}>
          ✓ EMERGENCY ACKNOWLEDGED
        </div>
        <button
          onClick={onDismiss}
          aria-label="Dismiss notification"
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            fontSize: '14px',
            lineHeight: 1
          }}
        >
          ✕
        </button>
      </div>

      <p style={{ fontSize: '13px', color: 'var(--text-primary)', margin: '8px 0 10px 0', lineHeight: '1.5' }}>
        Your trusted contact <strong>{notification.contactName}</strong> has acknowledged your emergency alert.
      </p>

      <div style={{
        fontSize: '11px',
        color: 'var(--text-secondary)',
        backgroundColor: 'var(--bg-elevated)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-sm)',
        padding: '8px 10px',
        lineHeight: '1.6',
        fontFamily: 'var(--font-mono)'
      }}>
        <div>Contact: {notification.contactName}</div>
        <div>Time: {notification.acknowledgedAt ? new Date(notification.acknowledgedAt).toLocaleTimeString() : 'Just now'}</div>
        <div>Alert ID: {notification.alertId}</div>
        <div>Status: {notification.alertStatus || 'acknowledged'}</div>
      </div>

      <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => onToggleSound(e.target.checked)}
          />
          <span>Alert chime</span>
        </label>
        <span style={{ color: 'var(--safe-green)', fontWeight: 600 }}>Live SSE Confirmed</span>
      </div>
    </div>
  );
};

export default AcknowledgementToast;
