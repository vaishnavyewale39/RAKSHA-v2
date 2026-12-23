import { getAccessToken } from './supabaseClient';

const DISPATCH_API_URL = (
  import.meta.env.VITE_DISPATCH_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '');

async function authFetch(path, options = {}) {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in to RAKSHA.');
  }

  const response = await fetch(`${DISPATCH_API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`);
    err.status = response.status;
    throw err;
  }
  return data;
}

export async function createEmergencyAlert({ incidentType, incidentTimestamp, location, contacts }) {
  return authFetch('/api/emergency-alerts', {
    method: 'POST',
    body: JSON.stringify({
      incidentType,
      incidentTimestamp,
      location,
      contacts
    })
  });
}

export async function fetchAlertDetails(alertId) {
  return authFetch(`/api/emergency-alerts/${encodeURIComponent(alertId)}`, {
    method: 'GET'
  });
}

export async function resolveEmergencyAlert(alertId) {
  return authFetch(`/api/emergency-alerts/${encodeURIComponent(alertId)}/resolve`, {
    method: 'POST'
  });
}

/**
 * Subscribes to real-time SSE updates for a specific emergency alert.
 * Automatically reconnects on disconnect and resyncs latest DB state.
 */
export function subscribeToAlertEvents({ alertId, onEvent, onSync, onStatusChange }) {
  let closed = false;
  let eventSource = null;
  let reconnectTimer = null;
  let retryAttempt = 0;

  const syncLatestFromDb = async () => {
    try {
      const latest = await fetchAlertDetails(alertId);
      if (!closed && latest && onSync) {
        onSync(latest);
      }
    } catch (err) {
      if (!closed && onStatusChange) {
        onStatusChange({ state: 'error', error: err.message });
      }
    }
  };

  const connect = async () => {
    if (closed) return;
    const token = await getAccessToken();
    if (!token) {
      if (onStatusChange) onStatusChange({ state: 'unauthenticated' });
      return;
    }

    const url = `${DISPATCH_API_URL}/api/emergency-alerts/${encodeURIComponent(alertId)}/events?access_token=${encodeURIComponent(token)}`;
    eventSource = new EventSource(url);

    const handleNamedEvent = (eventName) => (event) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(event.data);
        if (onEvent) onEvent(eventName, parsed);
      } catch {
        // Ignore malformed frame
      }
    };

    eventSource.addEventListener('connected', () => {
      if (closed) return;
      const wasReconnect = retryAttempt > 0;
      retryAttempt = 0;
      if (onStatusChange) onStatusChange({ state: 'connected' });
      if (wasReconnect) {
        syncLatestFromDb();
      }
    });

    eventSource.addEventListener('email_status_updated', handleNamedEvent('email_status_updated'));
    eventSource.addEventListener('acknowledgement_confirmed', handleNamedEvent('acknowledgement_confirmed'));
    eventSource.addEventListener('acknowledgement_expired', handleNamedEvent('acknowledgement_expired'));
    eventSource.addEventListener('alert_resolved', handleNamedEvent('alert_resolved'));

    eventSource.onerror = () => {
      if (closed) return;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      retryAttempt += 1;
      const delayMs = Math.min(15000, 1000 * Math.pow(2, Math.min(retryAttempt, 4)));
      if (onStatusChange) {
        onStatusChange({ state: 'reconnecting', attempt: retryAttempt, delayMs });
      }
      reconnectTimer = setTimeout(() => {
        connect();
      }, delayMs);
    };
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (eventSource) eventSource.close();
  };
}

export async function validateAcknowledgementToken(token) {
  const response = await fetch(`${DISPATCH_API_URL}/api/acknowledge/${encodeURIComponent(token)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || 'Unable to validate acknowledgement link.');
    err.status = response.status;
    throw err;
  }
  return data;
}

export async function confirmAcknowledgementToken(token) {
  const response = await fetch(`${DISPATCH_API_URL}/api/acknowledge/${encodeURIComponent(token)}/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || 'Unable to confirm acknowledgement.');
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}
