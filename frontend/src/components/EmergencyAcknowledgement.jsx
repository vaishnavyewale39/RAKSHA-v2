import React from 'react';

function getIndicatorStyle(ack) {
  if (ack.email_status === 'failed' || ack.acknowledgement_status === 'failed') {
    return {
      color: '#8D9A91',
      bg: 'rgba(141, 154, 145, 0.14)',
      border: 'rgba(141, 154, 145, 0.35)',
      label: 'Email Dispatch Failed',
      dot: '#8D9A91'
    };
  }
  if (ack.acknowledgement_status === 'acknowledged') {
    return {
      color: '#70B48A',
      bg: 'rgba(112, 180, 138, 0.15)',
      border: 'rgba(112, 180, 138, 0.4)',
      label: 'Acknowledged',
      dot: '#70B48A'
    };
  }
  if (ack.acknowledgement_status === 'expired') {
    return {
      color: '#C95C5C',
      bg: 'rgba(201, 92, 92, 0.15)',
      border: 'rgba(201, 92, 92, 0.4)',
      label: 'Expired',
      dot: '#C95C5C'
    };
  }
  return {
    color: '#C9A45C',
    bg: 'rgba(201, 164, 92, 0.15)',
    border: 'rgba(201, 164, 92, 0.4)',
    label: 'Awaiting Acknowledgement',
    dot: '#C9A45C'
  };
}

const EmergencyAcknowledgement = ({
  alertRecord = null,
  acknowledgements = [],
  sseStatus = { state: 'idle' }
}) => {
  if (!alertRecord && acknowledgements.length === 0) {
    return null;
  }

  const ackCount = acknowledgements.filter((a) => a.acknowledgement_status === 'acknowledged').length;
  const totalCount = acknowledgements.length;

  return (
    <div style={{
      marginTop: '16px',
      padding: '16px',
      borderRadius: 'var(--radius-md)',
      backgroundColor: 'rgba(11, 15, 13, 0.72)',
      border: '1px solid var(--border-subtle)'
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '8px',
        marginBottom: '12px'
      }}>
        <div>
          <div style={{
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '0.9px',
            color: 'var(--text-primary)',
            textTransform: 'uppercase'
          }}>
            EMERGENCY ACKNOWLEDGEMENT STATUS
          </div>
          {alertRecord?.id && (
            <div style={{
              fontSize: '11px',
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
              marginTop: '2px'
            }}>
              Alert ID: {alertRecord.id}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{
            fontSize: '11px',
            fontWeight: 700,
            padding: '3px 9px',
            borderRadius: '9999px',
            backgroundColor: ackCount > 0 ? 'rgba(112, 180, 138, 0.14)' : 'rgba(201, 164, 92, 0.14)',
            color: ackCount > 0 ? 'var(--safe-green)' : 'var(--warning-amber)',
            border: '1px solid var(--border-subtle)'
          }}>
            {ackCount}/{totalCount} Confirmed
          </span>

          <span style={{
            fontSize: '10px',
            fontWeight: 600,
            padding: '3px 8px',
            borderRadius: '9999px',
            backgroundColor: 'var(--bg-elevated)',
            color: sseStatus.state === 'connected' ? 'var(--safe-green)' : 'var(--warning-amber)',
            border: '1px solid var(--border-subtle)'
          }}>
            {sseStatus.state === 'connected'
              ? '● Live SSE'
              : sseStatus.state === 'reconnecting'
              ? '◌ Reconnecting…'
              : '○ Syncing'}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {acknowledgements.map((ack) => {
          const indicator = getIndicatorStyle(ack);
          return (
            <div
              key={ack.id || ack.contact_id}
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-card)',
                border: `1px solid ${indicator.border}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: indicator.dot,
                    display: 'inline-block'
                  }} />
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {ack.contact_name}
                  </span>
                  {ack.contact_relationship && (
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      ({ack.contact_relationship})
                    </span>
                  )}
                </div>

                <div style={{
                  fontSize: '11px',
                  color: 'var(--text-secondary)',
                  marginTop: '4px',
                  display: 'flex',
                  gap: '12px',
                  flexWrap: 'wrap'
                }}>
                  <span>
                    Email: <strong style={{ color: ack.email_status === 'accepted' ? 'var(--safe-green)' : ack.email_status === 'failed' ? 'var(--alert-red)' : 'var(--text-secondary)' }}>
                      {ack.email_status === 'accepted' ? 'Accepted by mail transport' : ack.email_status === 'failed' ? 'Failed' : 'Pending'}
                    </strong>
                  </span>
                  {ack.acknowledged_at && (
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--safe-green)' }}>
                      Confirmed: {new Date(ack.acknowledged_at).toLocaleTimeString()}
                    </span>
                  )}
                </div>
              </div>

              <span style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '6px',
                backgroundColor: indicator.bg,
                color: indicator.color,
                border: `1px solid ${indicator.border}`
              }}>
                {indicator.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default EmergencyAcknowledgement;
