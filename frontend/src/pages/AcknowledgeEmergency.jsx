import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  validateAcknowledgementToken,
  confirmAcknowledgementToken
} from '../services/acknowledgementService';

const AcknowledgeEmergency = () => {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');
  const [confirmResult, setConfirmResult] = useState(null);

  useEffect(() => {
    let active = true;
    const loadDetails = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await validateAcknowledgementToken(token);
        if (active) {
          setDetails(data);
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'This acknowledgement link is invalid or unavailable.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    if (token) {
      loadDetails();
    } else {
      setLoading(false);
      setError('Missing acknowledgement token.');
    }

    return () => {
      active = false;
    };
  }, [token]);

  const handleConfirm = async () => {
    setSubmitting(true);
    setError('');
    try {
      const result = await confirmAcknowledgementToken(token);
      setConfirmResult(result);
      setDetails((prev) => (prev ? {
        ...prev,
        status: 'acknowledged',
        alreadyAcknowledged: true,
        acknowledgedAt: result.acknowledgedAt || prev.acknowledgedAt
      } : prev));
    } catch (err) {
      if (err.status === 410) {
        setDetails((prev) => (prev ? { ...prev, status: 'expired' } : prev));
      }
      setError(err.message || 'Failed to confirm acknowledgement.');
    } finally {
      setSubmitting(false);
    }
  };

  const isExpired = details?.status === 'expired';
  const isAcknowledged = details?.alreadyAcknowledged || details?.status === 'acknowledged' || Boolean(confirmResult?.success);

  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: 'var(--bg-base)',
      color: 'var(--text-primary)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px'
    }}>
      <div className="raksha-card" style={{
        width: '100%',
        maxWidth: '580px',
        padding: '32px',
        border: isAcknowledged
          ? '1px solid rgba(112, 180, 138, 0.5)'
          : isExpired || error
          ? '1px solid rgba(201, 92, 92, 0.5)'
          : '1px solid var(--border-subtle)',
        position: 'relative',
        overflow: 'hidden'
      }}>
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '4px',
          background: isAcknowledged
            ? 'linear-gradient(90deg, #70B48A, #93C6A3)'
            : 'linear-gradient(90deg, #C95C5C, #C9A45C, #C95C5C)'
        }} />

        {/* Branding Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '20px'
            }}>
              🛡️
            </div>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '0.8px' }}>
                RAKSHA <span style={{ fontSize: '11px', color: 'var(--primary-accent)', fontFamily: 'var(--font-mono)' }}>v2.0</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Silent Protection. Smarter Safety.
              </div>
            </div>
          </div>

          <span style={{
            fontSize: '11px',
            fontWeight: 700,
            padding: '4px 10px',
            borderRadius: '9999px',
            backgroundColor: isAcknowledged
              ? 'rgba(112, 180, 138, 0.14)'
              : isExpired
              ? 'rgba(201, 92, 92, 0.14)'
              : 'rgba(201, 164, 92, 0.14)',
            color: isAcknowledged ? 'var(--safe-green)' : isExpired ? 'var(--alert-red)' : 'var(--warning-amber)',
            border: '1px solid currentColor'
          }}>
            {loading ? 'VALIDATING' : isAcknowledged ? 'ACKNOWLEDGED' : isExpired ? 'EXPIRED' : 'ACTION REQUIRED'}
          </span>
        </div>

        <h1 style={{
          fontSize: '20px',
          fontWeight: 700,
          color: isAcknowledged ? 'var(--safe-green)' : 'var(--text-primary)',
          marginBottom: '10px',
          letterSpacing: '0.4px'
        }}>
          RAKSHA EMERGENCY ACKNOWLEDGEMENT
        </h1>

        <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: '1.6', marginBottom: '22px' }}>
          You are acknowledging that you have received and reviewed this emergency alert.
        </p>

        {loading && (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
            Verifying secure acknowledgement token…
          </div>
        )}

        {!loading && error && !details && (
          <div style={{
            padding: '16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(201, 92, 92, 0.1)',
            border: '1px solid rgba(201, 92, 92, 0.4)',
            color: 'var(--alert-red)',
            fontSize: '13px'
          }}>
            {error}
          </div>
        )}

        {!loading && details && (
          <>
            <div style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: '16px 18px',
              marginBottom: '20px',
              fontSize: '13px',
              lineHeight: '1.8'
            }}>
              <div>
                <span style={{ color: 'var(--text-secondary)' }}>Emergency Alert Reference: </span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--primary-accent)' }}>{details.alertReference}</span>
              </div>
              <div>
                <span style={{ color: 'var(--text-secondary)' }}>Incident Signal: </span>
                <span>{details.incidentType}</span>
              </div>
              <div>
                <span style={{ color: 'var(--text-secondary)' }}>Incident Timestamp: </span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {details.incidentTimestamp ? new Date(details.incidentTimestamp).toLocaleString() : 'Unavailable'}
                </span>
              </div>
              {details.acknowledgedAt && (
                <div>
                  <span style={{ color: 'var(--text-secondary)' }}>Confirmed At: </span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--safe-green)' }}>
                    {new Date(details.acknowledgedAt).toLocaleString()}
                  </span>
                </div>
              )}
            </div>

            {isAcknowledged ? (
              <div style={{
                padding: '16px 18px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'rgba(112, 180, 138, 0.12)',
                border: '1px solid rgba(112, 180, 138, 0.45)',
                color: 'var(--safe-green)',
                fontSize: '13px',
                lineHeight: '1.6'
              }}>
                <strong>✓ Emergency Acknowledgement Confirmed.</strong>
                <div style={{ color: 'var(--text-primary)', marginTop: '4px' }}>
                  {confirmResult?.alreadyAcknowledged
                    ? 'This alert was already acknowledged earlier. No duplicate record was created.'
                    : 'Your confirmation has been recorded and transmitted to the user’s RAKSHA dashboard.'}
                </div>
              </div>
            ) : isExpired ? (
              <div style={{
                padding: '16px 18px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'rgba(201, 92, 92, 0.1)',
                border: '1px solid rgba(201, 92, 92, 0.4)',
                color: 'var(--alert-red)',
                fontSize: '13px',
                lineHeight: '1.6'
              }}>
                <strong>Acknowledgement Link Expired.</strong>
                <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>
                  This verification link has expired. Please contact the user directly through another channel.
                </div>
              </div>
            ) : (
              <>
                <div style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'rgba(123, 174, 140, 0.08)',
                  border: '1px solid rgba(123, 174, 140, 0.25)',
                  fontSize: '12px',
                  color: 'var(--text-secondary)',
                  lineHeight: '1.6',
                  marginBottom: '20px'
                }}>
                  Opening this page does <strong>not</strong> automatically confirm the alert. Click the button below to explicitly confirm that you have received and reviewed this emergency notification.
                </div>

                {error && (
                  <div style={{
                    marginBottom: '14px',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'rgba(201, 92, 92, 0.1)',
                    border: '1px solid rgba(201, 92, 92, 0.4)',
                    color: 'var(--alert-red)',
                    fontSize: '12px'
                  }}>
                    {error}
                  </div>
                )}

                <button
                  onClick={handleConfirm}
                  disabled={submitting}
                  style={{
                    width: '100%',
                    padding: '14px 20px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: submitting ? 'var(--bg-elevated)' : 'var(--alert-red)',
                    color: '#FFFFFF',
                    border: 'none',
                    fontFamily: 'var(--font-serif)',
                    fontSize: '14px',
                    fontWeight: 700,
                    letterSpacing: '0.6px',
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    transition: 'opacity 0.2s ease'
                  }}
                >
                  {submitting ? 'CONFIRMING ACKNOWLEDGEMENT…' : '🛡️ CONFIRM ACKNOWLEDGEMENT'}
                </button>
              </>
            )}
          </>
        )}

        <div style={{
          marginTop: '22px',
          paddingTop: '14px',
          borderTop: '1px solid var(--border-subtle)',
          fontSize: '11px',
          color: 'var(--text-muted)',
          lineHeight: '1.5'
        }}>
          RAKSHA does not guarantee emergency response. For immediate life-threatening emergencies, contact local emergency services.
        </div>
      </div>
    </div>
  );
};

export default AcknowledgeEmergency;
