import React, { useEffect, useRef, useState } from 'react';

const LANGUAGES = [
  { code: 'en-US', label: 'English (en-US)', short: 'English' },
  { code: 'hi-IN', label: 'Hindi (hi-IN)', short: 'Hindi' },
  { code: 'mr-IN', label: 'Marathi (mr-IN)', short: 'Marathi' },
  { code: 'ta-IN', label: 'Tamil (ta-IN)', short: 'Tamil' },
  { code: 'te-IN', label: 'Telugu (te-IN)', short: 'Telugu' },
  { code: 'bn-IN', label: 'Bengali (bn-IN)', short: 'Bengali' },
  { code: 'gu-IN', label: 'Gujarati (gu-IN)', short: 'Gujarati' },
  { code: 'kn-IN', label: 'Kannada (kn-IN)', short: 'Kannada' }
];

const DISPATCH_API_URL = (
  import.meta.env.VITE_DISPATCH_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '');

const SpeechToTextLive = ({
  isCallActive,
  isDistress,
  secretPhrases = [],
  onPhraseDetected
}) => {
  const [language, setLanguage] = useState('en-US');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechError, setSpeechError] = useState('');
  const [emailOnline, setEmailOnline] = useState(null);
  const recognitionRef = useRef(null);
  const isCallActiveRef = useRef(isCallActive);
  const secretPhrasesRef = useRef(secretPhrases);
  const onPhraseDetectedRef = useRef(onPhraseDetected);

  useEffect(() => { isCallActiveRef.current = isCallActive; }, [isCallActive]);
  useEffect(() => { secretPhrasesRef.current = secretPhrases; }, [secretPhrases]);
  useEffect(() => { onPhraseDetectedRef.current = onPhraseDetected; }, [onPhraseDetected]);

  // Check backend email dispatch status
  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      try {
        const res = await fetch(`${DISPATCH_API_URL}/api/status`);
        if (!res.ok) throw new Error('offline');
        const data = await res.json();
        if (active) {
          const emailCfg = String(data?.providers?.email || '');
          setEmailOnline(emailCfg.startsWith('Configured'));
        }
      } catch {
        if (active) setEmailOnline(false);
      }
    };
    checkStatus();
    const timer = setInterval(checkStatus, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Web Speech API live recognition while monitoring is active
  useEffect(() => {
    if (!isCallActive) {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch { /* ignore */ }
        recognitionRef.current = null;
      }
      setInterimTranscript('');
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSpeechError('Live browser speech recognition is not supported in this browser.');
      return;
    }

    setSpeechError('');
    const recognition = new SpeechRecognition();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;

    recognition.onresult = (event) => {
      let nextInterim = '';
      let addedFinal = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          addedFinal += (addedFinal ? ' ' : '') + text.trim();
        } else {
          nextInterim += text;
        }
      }

      if (addedFinal) {
        setFinalTranscript((prev) => `${prev ? prev + ' ' : ''}${addedFinal}`.trim());
        const lower = addedFinal.toLowerCase();
        const matched = secretPhrasesRef.current.find(
          (p) => p.enabled && p.phrase?.trim() && lower.includes(p.phrase.trim().toLowerCase())
        );
        if (matched && onPhraseDetectedRef.current) {
          onPhraseDetectedRef.current(matched);
        }
      }
      setInterimTranscript(nextInterim);
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setSpeechError('Microphone permission denied for live speech-to-text.');
      }
    };

    recognition.onend = () => {
      if (isCallActiveRef.current && recognitionRef.current === recognition) {
        try {
          recognition.start();
        } catch {
          // ignore restart race
        }
      }
    };

    try {
      recognition.start();
    } catch {
      // ignore already started
    }

    return () => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      try { recognition.stop(); } catch { /* ignore */ }
    };
  }, [isCallActive, language]);

  const selectedLang = LANGUAGES.find((l) => l.code === language) || LANGUAGES[0];
  const hasTranscript = Boolean(finalTranscript || interimTranscript);

  return (
    <div
      className={`raksha-card ${isDistress ? 'raksha-card-danger' : ''}`}
      style={{ padding: '20px 22px' }}
    >
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            backgroundColor: isCallActive ? 'var(--safe-green)' : 'var(--text-secondary)',
            boxShadow: isCallActive ? '0 0 8px var(--safe-green)' : 'none'
          }} />
          <span style={{
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '1px',
            color: 'var(--text-secondary)',
            textTransform: 'uppercase'
          }}>
            SPEECH TO TEXT (LIVE)
          </span>
        </div>

        <span style={{
          fontSize: '11px',
          fontWeight: 600,
          padding: '3px 10px',
          borderRadius: '9999px',
          backgroundColor: isCallActive ? 'rgba(112, 180, 138, 0.14)' : 'var(--bg-elevated)',
          color: isCallActive ? 'var(--safe-green)' : 'var(--text-secondary)',
          border: '1px solid var(--border-subtle)'
        }}>
          {isCallActive ? 'Listening' : 'Standby'}
        </span>
      </div>

      {/* Language & Email Alert Status Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px',
        padding: '10px 12px',
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-elevated)',
        border: '1px solid var(--border-subtle)',
        marginBottom: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <label
            htmlFor="raksha-stt-lang"
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.6px',
              color: 'var(--text-secondary)',
              textTransform: 'uppercase'
            }}
          >
            LANGUAGE:
          </label>
          <select
            id="raksha-stt-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            style={{
              backgroundColor: 'var(--bg-base)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '4px',
              padding: '4px 8px',
              fontSize: '12px',
              fontFamily: 'var(--font-serif)',
              cursor: 'pointer'
            }}
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <span style={{
          fontSize: '11px',
          fontWeight: 600,
          padding: '3px 10px',
          borderRadius: '9999px',
          backgroundColor: emailOnline ? 'rgba(112, 180, 138, 0.14)' : 'rgba(141, 154, 145, 0.12)',
          color: emailOnline ? 'var(--safe-green)' : 'var(--text-secondary)',
          border: '1px solid var(--border-subtle)'
        }}>
          • Email Alert: {emailOnline === null ? 'Checking…' : emailOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      {/* Live Transcript Box */}
      <div style={{
        minHeight: '110px',
        maxHeight: '160px',
        overflowY: 'auto',
        padding: '14px',
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-base)',
        border: '1px solid var(--border-subtle)',
        fontSize: '13px',
        lineHeight: '1.6',
        color: hasTranscript ? 'var(--text-primary)' : 'var(--text-secondary)'
      }}>
        {speechError ? (
          <span style={{ color: 'var(--warning-amber)' }}>{speechError}</span>
        ) : hasTranscript ? (
          <div>
            <span>{finalTranscript}</span>
            {interimTranscript && (
              <span style={{ color: 'var(--primary-accent)', fontStyle: 'italic' }}>
                {finalTranscript ? ' ' : ''}{interimTranscript}
              </span>
            )}
          </div>
        ) : (
          <span style={{ fontStyle: 'italic' }}>
            Select language (<strong style={{ color: 'var(--primary-accent)' }}>{selectedLang.short}</strong>) and click{' '}
            <strong style={{ color: 'var(--primary-accent)' }}>START MONITORING</strong> to activate speech recognition. Spoken words will appear here instantly in native Devanagari/English script (e.g. &quot;I need help&quot;).
          </span>
        )}
      </div>

      {hasTranscript && (
        <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => { setFinalTranscript(''); setInterimTranscript(''); }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '11px',
              cursor: 'pointer',
              textDecoration: 'underline'
            }}
          >
            Clear transcript
          </button>
        </div>
      )}
    </div>
  );
};

export default SpeechToTextLive;
