import React from 'react';

const PrivacyStatus = ({ isCallActive, isStarting, isDistress, locationData, analysisStatus }) => {
  const locationLabel = !isDistress
    ? 'Off — requested only after an alert'
    : locationData?.status === 'success'
      ? 'Sharing during active alert'
      : locationData?.status === 'loading'
        ? 'Requesting location permission'
        : 'Unavailable';

  return (
    <section className="raksha-card" aria-label="Privacy and device status" style={{ padding: '18px 22px' }}>
      <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '1px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
        DEVICE & PRIVACY STATUS
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', fontSize: '12px' }}>
        <div><strong style={{ color: 'var(--text-primary)' }}>Microphone</strong><div style={{ color: isCallActive ? 'var(--safe-green)' : 'var(--text-secondary)', marginTop: '3px' }}>{isCallActive ? 'On — permission granted' : isStarting ? 'Waiting for permission' : 'Off'}</div></div>
        <div><strong style={{ color: 'var(--text-primary)' }}>Audio analysis</strong><div style={{ color: 'var(--text-secondary)', marginTop: '3px' }}>{isCallActive || isStarting ? analysisStatus : 'Not processing'}</div></div>
        <div><strong style={{ color: 'var(--text-primary)' }}>Location</strong><div style={{ color: 'var(--text-secondary)', marginTop: '3px' }}>{locationLabel}</div></div>
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: '11px', lineHeight: 1.5, margin: '12px 0 0' }}>
        Audio is sent in short segments for analysis and temporary server files are deleted afterward. Transcripts are processed in memory, never returned or stored. Private phrases stay in this browser and are sent to the analysis service only with each segment.
      </p>
    </section>
  );
};

export default PrivacyStatus;
