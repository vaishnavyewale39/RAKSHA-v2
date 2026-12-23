import React, { useState, useEffect, useRef } from 'react';
import AudioIntelligenceBackground from './components/AudioIntelligenceBackground';
import RAKSHAHeader from './components/RAKSHAHeader';
import SpeechToTextLive from './components/SpeechToTextLive';
import AudioMetrics from './components/AudioMetrics';
import AudioSpectrum from './components/AudioSpectrum';
import AudioVisualization from './components/AudioVisualization';
import CallControls from './components/CallControls';
import LiveTranscription from './components/LiveTranscription';
import PrivacyStatus from './components/PrivacyStatus';
import SecretPhrases from './components/SecretPhrases';
import TrustedContacts from './components/TrustedContacts';
import SilentAlert from './components/SilentAlert';
import LiveLocationStatus from './components/LiveLocationStatus';
import ActivityLog from './components/ActivityLog';
import AuthModal from './components/AuthModal';
import AcknowledgementToast from './components/AcknowledgementToast';

// Integrated Services
import { getCurrentLocation, watchLocation, stopWatchingLocation } from './services/locationService';
import { dispatchAlertToActiveContacts, sendSMS } from './services/notificationService';
import { analyzeAudioSegment } from './services/api';
import { supabase, isSupabaseConfigured } from './services/supabaseClient';
import {
  createEmergencyAlert,
  fetchAlertDetails,
  resolveEmergencyAlert,
  subscribeToAlertEvents
} from './services/acknowledgementService';
import {
  loadAndMigrateUserData,
  syncContactsToSupabase,
  syncPhrasesToSupabase,
  syncSensitivityToSupabase
} from './services/userDataService';

// Default Trusted Contacts Seed
const DEFAULT_CONTACTS = [
  {
    id: 'c1',
    name: 'Priya Sharma',
    relationship: 'Sister',
    phone: '+91 9987892147',
    email: 'vaishnavyewale39@gmail.com',
    priority: 'Primary',
    status: 'Active'
  },
  {
    id: 'c2',
    name: 'Rahul Verma',
    relationship: 'Spouse',
    phone: '+91 98123 45678',
    email: 'rahul.verma@example.com',
    priority: 'Secondary',
    status: 'Active'
  },
  {
    id: 'c3',
    name: 'Dr. Ananya Sen',
    relationship: 'Emergency Contact',
    phone: '+91 97654 32109',
    email: 'dr.ananya@example.com',
    priority: 'Backup',
    status: 'Active'
  }
];

// Default Secret Phrases Seed
const DEFAULT_SECRET_PHRASES = [
  {
    id: '1',
    phrase: 'check the oven',
    condition: 'Multi-signal (Phrase + High Stress)',
    action: 'Activate Silent Alert & Notify Trusted Contacts',
    enabled: true
  },
  {
    id: '2',
    phrase: 'did you feed the dog?',
    condition: 'Phrase detected once',
    action: 'Activate Silent Alert & Notify Trusted Contacts',
    enabled: true
  },
  {
    id: '3',
    phrase: 'bring my charger',
    condition: 'Phrase detected during elevated voice stress',
    action: 'Activate Silent Alert & Notify Trusted Contacts',
    enabled: true
  }
];

function App() {
  // Session & Protection States
  const [isCallActive, setIsCallActive] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDistress, setIsDistress] = useState(false);
  const [callDuration, setCallDuration] = useState(0);

  // Audio Telemetry States
  const [acousticDb, setAcousticDb] = useState(0.0);
  const [distressScore, setDistressScore] = useState(0);
  const [thresholdSensitivity, setThresholdSensitivity] = useState(() => {
    const saved = Number(localStorage.getItem('silentguard_sensitivity'));
    return Number.isFinite(saved) && saved >= 15 && saved <= 90 ? saved : 60;
  });

  // Temporary audio-analysis result; raw transcript and audio are never kept in app state.
  const [audioAnalysis, setAudioAnalysis] = useState(null);
  const [analysisStatus, setAnalysisStatus] = useState('Not processing');
  const [detectedTrigger, setDetectedTrigger] = useState('Secret phrase detected');

  // Location & Alert Dispatch States
  const [locationData, setLocationData] = useState(null);
  const [alertDispatchResult, setAlertDispatchResult] = useState(null);

  // Supabase Auth & Real-Time Acknowledgement States
  const [user, setUser] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [alertRecord, setAlertRecord] = useState(null);
  const [acknowledgements, setAcknowledgements] = useState([]);
  const [sseStatus, setSseStatus] = useState({ state: 'idle' });
  const [ackNotification, setAckNotification] = useState(null);
  const [ackSoundEnabled, setAckSoundEnabled] = useState(false);
  const sseUnsubscribeRef = useRef(null);
  const ackSoundEnabledRef = useRef(ackSoundEnabled);
  useEffect(() => { ackSoundEnabledRef.current = ackSoundEnabled; }, [ackSoundEnabled]);

  // Multiple Secret Phrases with LocalStorage Persistence across refreshes
  const [secretPhrases, setSecretPhrases] = useState(() => {
    try {
      const saved = localStorage.getItem('silentguard_private_phrases');
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((item) => item && typeof item.phrase === 'string');
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_SECRET_PHRASES;
  });
  const secretPhrasesRef = useRef(secretPhrases);
  const thresholdSensitivityRef = useRef(thresholdSensitivity);
  const acousticDbRef = useRef(acousticDb);
  const distressScoreRef = useRef(distressScore);

  useEffect(() => { 
    secretPhrasesRef.current = secretPhrases;
    try {
      localStorage.setItem('silentguard_private_phrases', JSON.stringify(secretPhrases));
    } catch {
      // ignore
    }
  }, [secretPhrases]);
  useEffect(() => { thresholdSensitivityRef.current = thresholdSensitivity; }, [thresholdSensitivity]);
  useEffect(() => { acousticDbRef.current = acousticDb; }, [acousticDb]);
  useEffect(() => { distressScoreRef.current = distressScore; }, [distressScore]);

  // Trusted Contacts with LocalStorage Persistence across refreshes
  const [trustedContacts, setTrustedContacts] = useState(() => {
    try {
      const saved = localStorage.getItem('raksha_trusted_contacts');
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((c) => ({
            ...c,
            email: c.email ? c.email.trim().replace(/\.com\.com$/i, '.com') : c.email
          }));
        }
      }
    } catch (e) {
      console.warn('LocalStorage retrieval error:', e);
    }
    return DEFAULT_CONTACTS;
  });
  const trustedContactsRef = useRef(trustedContacts);
  useEffect(() => { 
    trustedContactsRef.current = trustedContacts;
    try {
      localStorage.setItem('raksha_trusted_contacts', JSON.stringify(trustedContacts));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
  }, [trustedContacts]);

  const handleUpdateContacts = async (updated) => {
    setTrustedContacts(updated);
    try {
      localStorage.setItem('raksha_trusted_contacts', JSON.stringify(updated));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
    if (user?.id) {
      const synced = await syncContactsToSupabase(user.id, updated);
      if (Array.isArray(synced)) setTrustedContacts(synced);
    }
  };

  const handleUpdatePhrases = async (updated) => {
    setSecretPhrases(updated);
    try {
      localStorage.setItem('silentguard_private_phrases', JSON.stringify(updated));
    } catch {
      console.warn('Private phrase settings could not be saved in this browser.');
    }
    if (user?.id) {
      const synced = await syncPhrasesToSupabase(user.id, updated);
      if (Array.isArray(synced)) setSecretPhrases(synced);
    }
  };

  const handleSensitivityChange = (value) => {
    setThresholdSensitivity(value);
    try {
      localStorage.setItem('silentguard_sensitivity', String(value));
    } catch {
      console.warn('Sensitivity setting could not be saved in this browser.');
    }
    if (user?.id) {
      syncSensitivityToSupabase(user.id, value);
    }
  };

  // Human Activity Events Log
  const [activityEvents, setActivityEvents] = useState([
    { time: new Date().toTimeString().split(' ')[0], text: 'RAKSHA system initialized', type: 'normal' },
    { time: new Date().toTimeString().split(' ')[0], text: 'Add trusted contacts before using alert dispatch.', type: 'normal' },
    { time: new Date().toTimeString().split(' ')[0], text: 'Acoustic level is an indicator only; it cannot confirm distress.', type: 'normal' }
  ]);

  // Audio Context & Analyser State
  const [analyserNode, setAnalyserNode] = useState(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const micStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordIntervalRef = useRef(null);
  const audioQueueRef = useRef([]);
  const audioUploadInFlightRef = useRef(false);
  const audioAbortRef = useRef(null);
  const phraseWasDetectedRef = useRef(false);
  const analysisErrorLoggedRef = useRef(false);
  const animFrameRef = useRef(null);
  const timerIntervalRef = useRef(null);
  const monitoringRef = useRef(false);
  const monitoringSessionRef = useRef(0);
  const lastAudioFrameRef = useRef(null);
  const lastAudioUiRef = useRef(null);

  // References for Alert & Location Management
  const alertIdRef = useRef(null);
  const locationWatchIdRef = useRef(null);

  // Time Formatter
  const getTimeString = () => {
    const d = new Date();
    return d.toTimeString().split(' ')[0];
  };

  const logActivity = (text, type = 'normal') => {
    const time = getTimeString();
    setActivityEvents((prev) => [...prev, { time, text, type }].slice(-100));
  };

  const playAckChime = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
      setTimeout(() => ctx.close().catch(() => {}), 600);
    } catch {
      // Ignore audio errors
    }
  };

  const attachAlertEventStream = (alertId) => {
    if (sseUnsubscribeRef.current) {
      sseUnsubscribeRef.current();
      sseUnsubscribeRef.current = null;
    }

    sseUnsubscribeRef.current = subscribeToAlertEvents({
      alertId,
      onStatusChange: (status) => {
        setSseStatus(status);
      },
      onSync: (latest) => {
        if (latest.alert) setAlertRecord(latest.alert);
        if (Array.isArray(latest.acknowledgements)) setAcknowledgements(latest.acknowledgements);
      },
      onEvent: (eventName, payload) => {
        if (eventName === 'acknowledgement_confirmed') {
          setAcknowledgements((prev) => prev.map((item) => (
            item.id === payload.acknowledgementId || item.contact_id === payload.contactId
              ? {
                  ...item,
                  acknowledgement_status: 'acknowledged',
                  acknowledged_at: payload.acknowledgedAt
                }
              : item
          )));
          if (payload.alertStatus) {
            setAlertRecord((prev) => (prev ? { ...prev, status: payload.alertStatus } : prev));
          }
          setAckNotification(payload);
          logActivity(
            `✓ Emergency acknowledged by ${payload.contactName} (${payload.alertStatus || 'acknowledged'}).`,
            'safe'
          );
          if (ackSoundEnabledRef.current) {
            playAckChime();
          }
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('✓ RAKSHA Emergency Acknowledged', {
              body: `${payload.contactName} has acknowledged your emergency alert.`
            });
          }
        } else if (eventName === 'email_status_updated') {
          setAcknowledgements((prev) => prev.map((item) => (
            item.id === payload.acknowledgementId
              ? {
                  ...item,
                  email_status: payload.emailStatus,
                  acknowledgement_status: payload.acknowledgementStatus
                }
              : item
          )));
        } else if (eventName === 'acknowledgement_expired') {
          setAcknowledgements((prev) => prev.map((item) => (
            item.id === payload.acknowledgementId
              ? { ...item, acknowledgement_status: 'expired' }
              : item
          )));
          logActivity(`Acknowledgement link expired for ${payload.contactName}.`, 'alert');
        } else if (eventName === 'alert_resolved') {
          setAlertRecord((prev) => (prev ? { ...prev, status: 'resolved' } : prev));
        }
      }
    });
  };

  // Supabase Auth Session & Active Alert Restoration
  useEffect(() => {
    if (!supabase) return;
    let active = true;

    const syncUserFromSupabase = (sessionUser) => {
      if (!sessionUser) return;
      loadAndMigrateUserData(sessionUser.id, {
        localContacts: trustedContactsRef.current,
        localPhrases: secretPhrasesRef.current,
        localSensitivity: thresholdSensitivityRef.current
      })
        .then((res) => {
          if (!active || !res) return;
          if (res.contacts) setTrustedContacts(res.contacts);
          if (res.phrases) setSecretPhrases(res.phrases);
          if (res.sensitivity !== null) setThresholdSensitivity(res.sensitivity);
          if (res.migrated) {
            logActivity('Synced trusted contacts, private phrases, and sensitivity to Supabase.', 'safe');
          }
        })
        .catch((err) => {
          console.warn('Supabase user data sync note:', err.message);
        });
    };

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const sessionUser = data?.session?.user || null;
      setUser(sessionUser);
      syncUserFromSupabase(sessionUser);

      const savedAlertId = sessionStorage.getItem('raksha_active_alert_id');
      if (sessionUser && savedAlertId) {
        fetchAlertDetails(savedAlertId)
          .then((latest) => {
            if (!active || !latest?.alert || latest.alert.status === 'resolved') {
              sessionStorage.removeItem('raksha_active_alert_id');
              return;
            }
            alertIdRef.current = latest.alert.id;
            setAlertRecord(latest.alert);
            setAcknowledgements(latest.acknowledgements || []);
            setDetectedTrigger(latest.alert.incident_type);
            setIsDistress(true);
            setDistressScore(92);
            if (latest.alert.location) {
              setLocationData({ status: 'success', ...latest.alert.location });
            }
            attachAlertEventStream(latest.alert.id);
            logActivity(`Restored active emergency alert ${latest.alert.id.slice(0, 8)} from Supabase.`, 'active');
          })
          .catch(() => {
            sessionStorage.removeItem('raksha_active_alert_id');
          });
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const nextUser = session?.user || null;
      setUser(nextUser);
      syncUserFromSupabase(nextUser);
    });

    return () => {
      active = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  // Call Duration Timer
  useEffect(() => {
    if (isCallActive) {
      timerIntervalRef.current = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      clearInterval(timerIntervalRef.current);
    }
    return () => clearInterval(timerIntervalRef.current);
  }, [isCallActive]);

  useEffect(() => () => {
    monitoringRef.current = false;
    monitoringSessionRef.current += 1;
    if (micStreamRef.current) micStreamRef.current.getTracks().forEach((track) => track.stop());
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
    if (audioAbortRef.current) audioAbortRef.current.abort();
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
    }
    if (locationWatchIdRef.current !== null) stopWatchingLocation(locationWatchIdRef.current);
    if (sseUnsubscribeRef.current) sseUnsubscribeRef.current();
  }, []);

  // Trigger Distress Protocol with Unified Alert Pipeline (Requirement #13, #14, #24)
  const triggerDistress = async (reason, matchedPhrase = null, { simulateOnly = false } = {}) => {
    // Prevent duplicate alert triggers for the same event
    if (alertIdRef.current) return;

    const currentAlertId = `alert-${Date.now()}`;
    alertIdRef.current = currentAlertId;

    setIsDistress(true);
    setDistressScore(92);
    const triggerDesc = matchedPhrase ? 'Secret phrase detected' : reason;
    setDetectedTrigger(triggerDesc);

    logActivity(`Distress condition identified: ${triggerDesc}`, 'phrase');
    logActivity('Silent alert activated', 'alert');
    if (simulateOnly) {
      setLocationData({ status: 'unavailable', lat: null, lon: null, accuracy: null, mapUrl: '' });
      setAlertDispatchResult({ activeCount: 0, results: [], simulated: true });
      logActivity('Demo alert displayed locally. No location was collected and no contacts were notified.', 'normal');
      return;
    }
    logActivity('Acquiring real-time emergency GPS position...', 'alert');

    // 1. Get User Location (Privacy respected: only obtained upon alert)
    setLocationData({ status: 'loading', lat: null, lon: null, accuracy: null, mapUrl: '' });
    try {
    const loc = await getCurrentLocation();
    if (alertIdRef.current !== currentAlertId) return;
    setLocationData(loc);
    logActivity(
      loc.status === 'success'
        ? `GPS fix confirmed (~${loc.accuracy}m accuracy). Location sharing active.`
        : 'Location unavailable. Alert will be sent without coordinates.',
      loc.status === 'success' ? 'safe' : 'alert'
    );

    // 2. Dispatch Alerts to all ACTIVE trusted contacts
    const alertPayload = {
      locationLink: loc.mapUrl,
      timestamp: new Date().toLocaleTimeString(),
      detectedTrigger: triggerDesc
    };

    const activeContacts = trustedContactsRef.current.filter((c) => c.status === 'Active');

    if (user && isSupabaseConfigured) {
      let created = null;
      try {
        created = await createEmergencyAlert({
          incidentType: triggerDesc,
          incidentTimestamp: new Date().toISOString(),
          location: loc.status === 'success' ? loc : null,
          contacts: activeContacts
        });
      } catch (dbErr) {
        console.warn('Supabase alert persistence failed, falling back to direct SMS/Email dispatch:', dbErr.message);
        logActivity(`Supabase persistence note: ${dbErr.message}. Dispatching emergency SMS/Email directly.`, 'alert');
      }

      if (alertIdRef.current !== currentAlertId) return;

      if (created?.alert) {
        alertIdRef.current = created.alert.id;
        sessionStorage.setItem('raksha_active_alert_id', created.alert.id);
        setAlertRecord(created.alert);
        setAcknowledgements(created.acknowledgements || []);
        attachAlertEventStream(created.alert.id);

        // Dispatch SMS alongside enhanced acknowledgement emails
        const smsResults = await Promise.all(
          activeContacts.map(async (contact) => {
            const sms = contact.phone ? await sendSMS(contact, alertPayload) : { success: false, mode: 'skipped' };
            const ackMatch = (created.acknowledgements || []).find((a) => a.contact_name === contact.name);
            const emailAccepted = ackMatch?.email_status === 'accepted';
            return {
              contactId: contact.id,
              name: contact.name,
              sms,
              email: {
                success: emailAccepted,
                mode: emailAccepted ? 'real' : 'error',
                messageId: ackMatch?.email_message_id || null,
                detail: emailAccepted ? 'Accepted by mail transport (awaiting explicit acknowledgement)' : (ackMatch?.email_error || 'Email failed')
              },
              success: sms.success || emailAccepted
            };
          })
        );

        setAlertDispatchResult({
          activeCount: activeContacts.length,
          results: smsResults,
          timestamp: new Date().toLocaleTimeString()
        });

        const emailAcceptedCount = (created.acknowledgements || []).filter((a) => a.email_status === 'accepted').length;
        logActivity(
          `Emergency alert ${created.alert.id.slice(0, 8)} saved. Email accepted for ${emailAcceptedCount}/${activeContacts.length} contacts (awaiting acknowledgement).`,
          emailAcceptedCount > 0 ? 'active' : 'alert'
        );
      } else {
        const dispatchResult = await dispatchAlertToActiveContacts(trustedContactsRef.current, alertPayload);
        if (alertIdRef.current !== currentAlertId) return;
        setAlertDispatchResult(dispatchResult);
        const successfulCount = dispatchResult.results.filter((result) => result.success).length;
        logActivity(
          `Direct SMS/Email dispatch accepted for ${successfulCount} of ${dispatchResult.activeCount} active contacts.`,
          successfulCount > 0 ? 'safe' : 'alert'
        );
      }
    } else {
      logActivity('Not signed in to Supabase: falling back to legacy stateless dispatch without acknowledgement tracking.', 'alert');
      const dispatchResult = await dispatchAlertToActiveContacts(trustedContactsRef.current, alertPayload);
      if (alertIdRef.current !== currentAlertId) return;
      setAlertDispatchResult(dispatchResult);

      const successfulCount = dispatchResult.results.filter((result) => result.success).length;
      logActivity(
        `Alert delivery accepted for ${successfulCount} of ${dispatchResult.activeCount} active contacts.`,
        successfulCount > 0 ? 'safe' : 'alert'
      );
    }

    // 3. Start live location watching during alert
    const watchId = loc.status === 'success' ? watchLocation(
      (updatedLoc) => {
        setLocationData((prev) => ({ ...prev, ...updatedLoc }));
      },
      (err) => console.warn('Live location watch error:', err)
    ) : null;
    locationWatchIdRef.current = watchId;
    } catch (error) {
      if (alertIdRef.current !== currentAlertId) return;
      console.error('Alert dispatch error:', error);
      setAlertDispatchResult({ activeCount: 0, results: [], error: 'Alert dispatch could not be completed.' });
      logActivity('Alert dispatch could not be completed. Check backend connectivity.', 'alert');
    }
  };

  const processAudioQueue = async () => {
    if (audioUploadInFlightRef.current) return;
    audioUploadInFlightRef.current = true;
    while (monitoringRef.current && audioQueueRef.current.length) {
      const queuedSegment = audioQueueRef.current.shift();
      if (queuedSegment.sessionId !== monitoringSessionRef.current) continue;
      const audioBlob = queuedSegment.blob;
      const controller = new AbortController();
      audioAbortRef.current = controller;
      setAnalysisStatus('Analyzing temporary audio…');
      try {
        const result = await analyzeAudioSegment(audioBlob, secretPhrasesRef.current, controller.signal);
        if (!monitoringRef.current || queuedSegment.sessionId !== monitoringSessionRef.current) break;
        analysisErrorLoggedRef.current = false;
        setAudioAnalysis(result);
        setAnalysisStatus('Analysis ready');

        const indicator = result.indicators;
        if (indicator.private_phrase_detected) {
          if (!phraseWasDetectedRef.current) logActivity('Private phrase detected (phrase hidden).', 'phrase');
          phraseWasDetectedRef.current = true;
          const matched = secretPhrasesRef.current.find((item) => item.enabled && item.id === indicator.matched_phrase_id);
          if (matched?.condition?.toLowerCase().includes('once')) {
            triggerDistress('Private phrase detected');
          } else if (
            matched && (matched.condition.toLowerCase().includes('stress') || matched.condition.toLowerCase().includes('multi-signal')) &&
            (acousticDbRef.current > 50 || distressScoreRef.current > 50)
          ) {
            triggerDistress('Private phrase detected with elevated acoustic activity');
          }
        } else {
          phraseWasDetectedRef.current = false;
        }
      } catch (error) {
        if (error.name !== 'AbortError' && monitoringRef.current && queuedSegment.sessionId === monitoringSessionRef.current) {
          setAnalysisStatus('Analysis service unavailable');
          if (!analysisErrorLoggedRef.current) {
            logActivity('Audio analysis failed. Check that the FastAPI service and model are ready.', 'normal');
            analysisErrorLoggedRef.current = true;
          }
        }
      } finally {
        if (audioAbortRef.current === controller) audioAbortRef.current = null;
      }
    }
    audioUploadInFlightRef.current = false;
  };

  const enqueueAudioSegment = (blob, sessionId = monitoringSessionRef.current) => {
    if (!monitoringRef.current || blob.size < 1024) return;
    if (audioQueueRef.current.length >= 2) audioQueueRef.current.shift();
    audioQueueRef.current.push({ blob, sessionId });
    processAudioQueue();
  };

  const stopMonitoring = () => {
    monitoringRef.current = false;
    monitoringSessionRef.current += 1;
    setIsStarting(false);
    setIsCallActive(false);
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
    recordIntervalRef.current = null;
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    mediaRecorderRef.current = null;
    if (audioAbortRef.current) audioAbortRef.current.abort();
    audioAbortRef.current = null;
    audioQueueRef.current = [];
    phraseWasDetectedRef.current = false;
    analysisErrorLoggedRef.current = false;
    setAudioAnalysis(null);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    animFrameRef.current = null;
    analyserRef.current = null;
    setAnalyserNode(null);
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
    }
    audioContextRef.current = null;
    lastAudioFrameRef.current = null;
    lastAudioUiRef.current = null;
    acousticDbRef.current = 0;
    setAcousticDb(0);
    setAnalysisStatus('Not processing');
  };

  // Start / Stop Microphone & Speech Loop
  const toggleCall = async () => {
    if (!isCallActive && monitoringRef.current) {
      stopMonitoring();
      logActivity('Monitoring start cancelled.', 'normal');
      return;
    }
    if (isCallActive) {
      // Stop
      stopMonitoring();
      logActivity('Monitoring stopped. Acoustic listener on standby.', 'normal');
    } else {
      // Start
      monitoringRef.current = true;
      const sessionId = ++monitoringSessionRef.current;
      setIsStarting(true);
      setAudioAnalysis(null);
      setAnalysisStatus('Recording temporary segment');
      try {
        logActivity('Requesting microphone permission...', 'normal');
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!monitoringRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        micStreamRef.current = stream;

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        analyserRef.current = analyser;
        setAnalyserNode(analyser);

        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);

        if (!window.MediaRecorder) throw new Error('This browser does not support temporary audio recording.');

        // Analyze each frame, but update React UI state only five times per second.
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const updateAcousticMetrics = () => {
          if (!analyserRef.current) return;
          analyser.getByteTimeDomainData(dataArray);

          let sumSquares = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const normalized = (dataArray[i] - 128) / 128;
            sumSquares += normalized * normalized;
          }
          const rms = Math.sqrt(sumSquares / dataArray.length);
          const calculatedDb = rms > 0.001 ? Math.min(95, Math.max(12, (20 * Math.log10(rms) + 90))) : 0;
          acousticDbRef.current = calculatedDb;

          // Smooth the level indicator over time; loudness alone never dispatches an alert.
          const triggerThreshold = 100 - thresholdSensitivityRef.current + 25;
          const now = performance.now();
          const elapsedSeconds = lastAudioFrameRef.current === null
            ? 0
            : Math.min(0.1, (now - lastAudioFrameRef.current) / 1000);
          lastAudioFrameRef.current = now;
          const nextScore = calculatedDb > triggerThreshold
            ? Math.min(100, distressScoreRef.current + 20 * elapsedSeconds)
            : Math.max(0, distressScoreRef.current - 10 * elapsedSeconds);
          distressScoreRef.current = nextScore;

          if (lastAudioUiRef.current === null || now - lastAudioUiRef.current >= 200) {
            setAcousticDb(calculatedDb);
            setDistressScore(nextScore);
            lastAudioUiRef.current = now;
          }

          animFrameRef.current = requestAnimationFrame(updateAcousticMetrics);
        };
        updateAcousticMetrics();

        const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
          .find((type) => MediaRecorder.isTypeSupported(type));
        const recorderOptions = mimeType ? { mimeType } : undefined;
        const startRecordingSegment = () => {
          const chunks = [];
          const recorder = new MediaRecorder(stream, recorderOptions);
          recorder.ondataavailable = (event) => {
            if (event.data?.size) chunks.push(event.data);
          };
          recorder.onstop = () => {
            if (!monitoringRef.current || sessionId !== monitoringSessionRef.current) return;
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            enqueueAudioSegment(blob, sessionId);
            try {
              startRecordingSegment();
            } catch {
              setAnalysisStatus('Recorder unavailable');
              stopMonitoring();
            }
          };
          mediaRecorderRef.current = recorder;
          recorder.start();
        };

        startRecordingSegment();
        recordIntervalRef.current = setInterval(() => {
          if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
        }, 8000);
        setAnalysisStatus('Recording temporary segment');
        setIsCallActive(true);
        setIsStarting(false);
        logActivity('Microphone connected. Temporary audio analysis started.', 'active');
      } catch (err) {
        console.error('Audio init error:', err);
        logActivity(`Microphone access note: ${err.message}`, 'normal');
        stopMonitoring();
      }
    }
  };

  // Simulate SOS (Demo Action connected to Alert Pipeline)
  const simulateSOS = () => {
    logActivity('Simulation triggered by user (Demo Mode)', 'alert');
    setAcousticDb(82.4);
    triggerDistress('Simulated distress event ("check the oven")', 'check the oven', { simulateOnly: true });
  };

  // Trigger Test Emergency Alert (End-to-End Pipeline)
  const triggerTestAlert = () => {
    if (isSupabaseConfigured && !user) {
      logActivity('Please sign in first to trigger an authenticated test emergency alert.', 'alert');
      setIsAuthModalOpen(true);
      return;
    }
    logActivity('Test emergency alert triggered by authenticated user.', 'alert');
    triggerDistress('Test Emergency Alert (Controlled Verification)');
  };

  // Resolve Alert / Mark Safe (Stops location watch, resets alertId)
  const resolveSafe = async () => {
    if (locationWatchIdRef.current !== null) {
      stopWatchingLocation(locationWatchIdRef.current);
      locationWatchIdRef.current = null;
    }
    if (sseUnsubscribeRef.current) {
      sseUnsubscribeRef.current();
      sseUnsubscribeRef.current = null;
    }
    if (alertRecord?.id && user) {
      try {
        await resolveEmergencyAlert(alertRecord.id);
      } catch (err) {
        console.warn('Could not mark alert resolved in Supabase:', err.message);
      }
    }
    sessionStorage.removeItem('raksha_active_alert_id');
    alertIdRef.current = null;
    setAlertRecord(null);
    setAcknowledgements([]);
    setSseStatus({ state: 'idle' });
    setAckNotification(null);
    setIsDistress(false);
    setDistressScore(0);
    distressScoreRef.current = 0;
    setAcousticDb(0.0);
    setAlertDispatchResult(null);
    setLocationData(null);
    logActivity('Alert resolved: User confirmed safe. Location sharing and emergency tunnel stopped.', 'safe');
  };

  // Reset System
  const resetSystem = () => {
    stopMonitoring();
    if (locationWatchIdRef.current !== null) {
      stopWatchingLocation(locationWatchIdRef.current);
      locationWatchIdRef.current = null;
    }
    alertIdRef.current = null;
    setIsDistress(false);
    setDistressScore(0);
    distressScoreRef.current = 0;
    setAcousticDb(0.0);
    setCallDuration(0);
    setAlertDispatchResult(null);
    setLocationData(null);
    logActivity('System reset to baseline configuration.', 'normal');
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      minHeight: '100vh',
      backgroundColor: 'var(--bg-base)',
      position: 'relative'
    }}>
      {/* 1. Subtle Audio Intelligence Background */}
      <AudioIntelligenceBackground 
        isDistress={isDistress} 
        isCallActive={isCallActive}
        analyserNode={analyserNode}
      />

      {/* 2. RAKSHA Header */}
      <RAKSHAHeader 
        callDuration={callDuration} 
        isCallActive={isCallActive} 
        isDistress={isDistress}
        distressScore={distressScore}
        user={user}
        onOpenAuth={() => setIsAuthModalOpen(true)}
        onSignOut={async () => {
          if (supabase) await supabase.auth.signOut();
          setUser(null);
        }}
      />

      <AcknowledgementToast
        notification={ackNotification}
        onDismiss={() => setAckNotification(null)}
        soundEnabled={ackSoundEnabled}
        onToggleSound={setAckSoundEnabled}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
      />

      {/* 3. Main Dashboard Grid */}
      <main className="dashboard-grid" style={{ position: 'relative', zIndex: 1, flex: 1 }}>
        {/* LEFT COLUMN: Speech-to-Text (Live) & Metrics */}
        <section className="left-sidebar-column">
          <SpeechToTextLive
            isCallActive={isCallActive}
            isDistress={isDistress}
            secretPhrases={secretPhrases}
            onPhraseDetected={(matched) => {
              if (matched?.condition?.toLowerCase().includes('once')) {
                triggerDistress('Private phrase detected (Live Speech)');
              } else if (
                matched && (matched.condition?.toLowerCase().includes('stress') || matched.condition?.toLowerCase().includes('multi-signal')) &&
                (acousticDbRef.current > 50 || distressScoreRef.current > 50)
              ) {
                triggerDistress('Private phrase detected with elevated acoustic activity');
              }
            }}
          />
          <PrivacyStatus
            isCallActive={isCallActive}
            isStarting={isStarting}
            isDistress={isDistress}
            locationData={locationData}
            analysisStatus={analysisStatus}
          />
          <AudioMetrics 
            acousticDb={acousticDb}
            distressScore={distressScore}
            thresholdSensitivity={thresholdSensitivity}
            setThresholdSensitivity={handleSensitivityChange}
            isCallActive={isCallActive}
          />
          <AudioSpectrum 
            analyserNode={analyserNode}
            isDistress={isDistress}
            isCallActive={isCallActive}
          />
        </section>

        {/* CENTER COLUMN: Central Audio Visualization & Controls */}
        <section className="center-column">
          {/* Silent Alert Card (Rendered when distress is active) */}
          {isDistress && (
            <SilentAlert
              isDistress={isDistress}
              distressScore={distressScore}
              onResolveSafe={resolveSafe}
              activeContacts={alertDispatchResult?.simulated ? [] : trustedContacts.filter((contact) => contact.status === 'Active')}
              detectedTrigger={detectedTrigger}
              alertDispatchResult={alertDispatchResult}
              locationData={locationData}
              alertRecord={alertRecord}
              acknowledgements={acknowledgements}
              sseStatus={sseStatus}
            />
          )}

          {/* Live Location Sharing Card (Active when distress is active) */}
          <LiveLocationStatus isDistress={isDistress} locationData={locationData} />

          {/* Central 3D Audio Field Visualization */}
          <div 
            className={`raksha-card ${isDistress ? 'raksha-card-danger' : ''}`}
            style={{ position: 'relative' }}
          >
            <AudioVisualization
              isDistress={isDistress}
              isCallActive={isCallActive}
              analyserNode={analyserNode}
            />
          </div>

          {/* Main Action Controls */}
          <CallControls
            isCallActive={isCallActive}
            isStarting={isStarting}
            onToggleCall={toggleCall}
            onResetSystem={resetSystem}
            onTriggerTestAlert={triggerTestAlert}
          />
        </section>

        {/* RIGHT COLUMN: Live Transcription, Secret Phrases, Trusted Contacts, Activity */}
        <section className="right-sidebar-column">
          <LiveTranscription
            analysis={audioAnalysis}
            analysisStatus={analysisStatus}
            isCallActive={isCallActive}
          />
          <SecretPhrases
            phrases={secretPhrases}
            onUpdatePhrases={handleUpdatePhrases}
            isCallActive={isCallActive}
          />
          <TrustedContacts
            contacts={trustedContacts}
            onUpdateContacts={handleUpdateContacts}
            isDistress={isDistress}
            alertDispatchResult={alertDispatchResult}
          />
          <ActivityLog events={activityEvents} />
        </section>
      </main>
    </div>
  );
}

export default App;
