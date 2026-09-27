import React, { useRef, useEffect } from 'react';

const LiveTranscription = ({ 
  transcript, 
  interimTranscript, 
  isCallActive, 
  isDistress,
  secretPhrases = []
}) => {
  const containerRef = useRef(null);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [transcript, interimTranscript]);

  const hasContent = transcript.length > 0 || Boolean(interimTranscript);

  // Check if a line contains any active secret phrase
  const checkPhraseMatch = (line) => {
    const lower = line.toLowerCase();
    return secretPhrases.some(sp => sp.enabled && lower.includes(sp.phrase.toLowerCase()));
  };

  return (
    <div 
      className="raksha-card"
      style={{
        padding: '22px'
      }}
    >
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '14px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className={`status-dot ${isCallActive ? (isDistress ? 'status-dot-danger' : 'status-dot-safe') : ''}`} 
            style={{ backgroundColor: !isCallActive ? 'var(--text-secondary)' : undefined }}
          />
          <span style={{
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '1px',
            color: 'var(--text-secondary)',
            textTransform: 'uppercase'
          }}>
            LIVE TRANSCRIPTION
          </span>
        </div>

        <span style={{
          fontSize: '11px',
          fontWeight: 600,
          padding: '3px 10px',
          borderRadius: '9999px',
          backgroundColor: isCallActive ? 'rgba(123, 174, 140, 0.12)' : 'var(--bg-elevated)',
          color: isDistress ? 'var(--alert-red)' : isCallActive ? 'var(--primary-accent)' : 'var(--text-secondary)',
          border: '1px solid var(--border-subtle)'
        }}>
          {isDistress ? 'Distress Flagged' : isCallActive ? '● Listening' : 'Standby'}
        </span>
      </div>

      {/* Transcript Box */}
      <div 
        ref={containerRef}
        style={{
          width: '100%',
          height: '115px',
          backgroundColor: 'var(--bg-base)',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)',
          padding: '12px 14px',
          overflowY: 'auto',
          fontSize: '13px',
          lineHeight: '1.6',
          color: 'var(--text-primary)'
        }}
      >
        {!isCallActive && !hasContent ? (
          <div style={{ color: 'var(--text-secondary)', fontStyle: 'italic', paddingTop: '8px' }}>
            Start monitoring to begin live transcription. Spoken words will appear here in real time.
          </div>
        ) : !hasContent ? (
          <div style={{ color: 'var(--text-secondary)', fontStyle: 'italic', paddingTop: '8px' }}>
            Listening to room audio... Try speaking one of your configured secret phrases.
          </div>
        ) : (
          <div>
            {transcript.map((line, idx) => {
              const matched = checkPhraseMatch(line);
              return (
                <div 
                  key={idx} 
                  style={{ 
                    marginBottom: '6px',
                    color: matched ? 'var(--warning-amber)' : 'var(--text-primary)',
                    fontWeight: matched ? 600 : 400,
                    padding: matched ? '3px 8px' : '0',
                    backgroundColor: matched ? 'rgba(201, 164, 92, 0.12)' : 'transparent',
                    border: matched ? '1px solid rgba(201, 164, 92, 0.25)' : 'none',
                    borderRadius: 'var(--radius-sm)'
                  }}
                >
                  {matched ? '⚠️ ' : ''}{line}
                </div>
              );
            })}
            {interimTranscript && (
              <div style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                {interimTranscript}...
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default LiveTranscription;