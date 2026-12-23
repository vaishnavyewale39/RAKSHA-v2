import React from 'react';

const LiveLocationStatus = ({ isDistress, locationData }) => {
  if (!isDistress) return null;

  const hasLocation = locationData?.status === 'success' && locationData.mapUrl;
  const updatedAt = locationData?.timestamp ? new Date(locationData.timestamp) : null;

  return (
    <div className="raksha-card raksha-card-danger" style={{ padding: '22px', animation: 'fadeIn 0.3s ease' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="status-dot status-dot-danger" />
          <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '1px', color: 'var(--alert-red)', textTransform: 'uppercase' }}>
            {hasLocation ? 'LIVE LOCATION SHARING' : 'LOCATION STATUS'}
          </span>
        </div>
        <span style={{ fontSize: '11px', fontWeight: 600, color: hasLocation ? 'var(--safe-green)' : 'var(--warning-amber)' }}>
          {hasLocation ? 'Sharing active' : 'Unavailable'}
        </span>
      </div>

      {!hasLocation ? (
        <div style={{ color: 'var(--text-secondary)', fontSize: '13px', padding: '8px 0' }}>
          {locationData?.status === 'loading'
            ? 'Acquiring emergency location…'
            : 'Location could not be obtained. Alerts will be sent without coordinates.'}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>Emergency coordinates</span>
            {updatedAt && <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Updated {updatedAt.toLocaleTimeString()}</span>}
          </div>
          <div style={{ padding: '12px 16px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-base)', border: '1px solid rgba(201, 92, 92, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>GPS accuracy ~{locationData.accuracy}m</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                {Number(locationData.lat).toFixed(4)}, {Number(locationData.lon).toFixed(4)}
              </div>
            </div>
            <a href={locationData.mapUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--alert-red)', fontSize: '12px', fontWeight: 600, textDecoration: 'none' }}>
              View map ↗
            </a>
          </div>
        </>
      )}
    </div>
  );
};

export default LiveLocationStatus;
