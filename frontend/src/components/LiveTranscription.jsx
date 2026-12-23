import React from 'react';

const formatValue = (value, suffix = '') => Number.isFinite(value) ? `${value}${suffix}` : 'Insufficient audio';

const LiveTranscription = ({ analysis, analysisStatus, isCallActive }) => {
  const indicators = analysis?.indicators;
  const items = [
    ['Private phrase', indicators?.private_phrase_detected ? 'Detected' : analysis ? 'Not detected' : 'Waiting for audio'],
    ['Average pitch', formatValue(indicators?.average_pitch_hz, ' Hz')],
    ['Pitch variation', formatValue(indicators?.pitch_variation_hz, ' Hz')],
    ['RMS energy', formatValue(indicators?.rms_energy)],
    ['Speech rate', formatValue(indicators?.speech_rate_words_per_second, ' words/s')],
    ['Pauses', indicators ? `${indicators.pause_count} · longest ${indicators.longest_pause_seconds}s` : 'Waiting for audio'],
  ];

  return (
    <section className="raksha-card" aria-label="Audio analysis indicators" style={{ padding: '22px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '8px' }}>
        <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '1px', color: 'var(--text-secondary)' }}>AUDIO ANALYSIS</span>
        <span style={{ fontSize: '11px', fontWeight: 600, color: isCallActive ? 'var(--primary-accent)' : 'var(--text-secondary)' }}>
          {isCallActive ? analysisStatus : 'Standby'}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        {items.map(([label, value]) => (
          <div key={label} style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: '10px 12px' }}>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }}>{label}</div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: label === 'Private phrase' && indicators?.private_phrase_detected ? 'var(--warning-amber)' : 'var(--text-primary)' }}>{value}</div>
          </div>
        ))}
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: '11px', lineHeight: 1.5, margin: '12px 0 0' }}>
        Speech is analyzed temporarily to find private phrases and measure voice features. The transcript is not displayed or retained. Voice metrics are indicators only; they are not a distress diagnosis.
      </p>
    </section>
  );
};

export default LiveTranscription;
