const { getSupabaseAdmin } = require('./supabaseAdmin');

// Map<alertId, Set<{ userId: string, res: import('express').Response, createdAt: number }>>
const sseClientsByAlert = new Map();
let realtimeChannel = null;
let realtimeInitialized = false;
const recentlyPublishedEvents = new Map();

const HEARTBEAT_INTERVAL_MS = 20000;
const DEDUP_WINDOW_MS = 5000;

function pruneDedupCache() {
  const cutoff = Date.now() - DEDUP_WINDOW_MS;
  for (const [key, ts] of recentlyPublishedEvents.entries()) {
    if (ts < cutoff) recentlyPublishedEvents.delete(key);
  }
}

function shouldDeduplicate(eventKey) {
  pruneDedupCache();
  if (recentlyPublishedEvents.has(eventKey)) {
    return true;
  }
  recentlyPublishedEvents.set(eventKey, Date.now());
  return false;
}

function sendSseFrame(res, eventName, data) {
  res.write(`event: ${eventName}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function removeClient(alertId, clientEntry) {
  const clients = sseClientsByAlert.get(alertId);
  if (!clients) return;
  clients.delete(clientEntry);
  if (clients.size === 0) {
    sseClientsByAlert.delete(alertId);
  }
}

function addClient({ alertId, userId, res }) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const clientEntry = { userId, res, createdAt: Date.now() };
  if (!sseClientsByAlert.has(alertId)) {
    sseClientsByAlert.set(alertId, new Set());
  }
  sseClientsByAlert.get(alertId).add(clientEntry);

  sendSseFrame(res, 'connected', {
    alertId,
    connectedAt: new Date().toISOString()
  });

  const heartbeatTimer = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeatTimer);
      removeClient(alertId, clientEntry);
    }
  }, HEARTBEAT_INTERVAL_MS);

  return () => {
    clearInterval(heartbeatTimer);
    removeClient(alertId, clientEntry);
  };
}

function publishAlertEvent(alertId, userId, eventName, payload) {
  if (!alertId || !userId) return;

  const dedupKey = `${eventName}:${alertId}:${payload?.acknowledgementId || ''}:${payload?.acknowledgementStatus || payload?.alertStatus || ''}`;
  if (shouldDeduplicate(dedupKey)) {
    return;
  }

  const clients = sseClientsByAlert.get(alertId);
  if (!clients || clients.size === 0) return;

  for (const client of Array.from(clients)) {
    if (client.userId !== userId) continue;
    try {
      sendSseFrame(client.res, eventName, payload);
    } catch {
      removeClient(alertId, client);
    }
  }
}

/**
 * Subscribes to Supabase Realtime postgres_changes so multi-instance
 * deployments still deliver acknowledgement events to SSE clients on any instance.
 */
function ensureSupabaseRealtimeBridge() {
  if (realtimeInitialized) return;
  const supabase = getSupabaseAdmin();
  if (!supabase) return;

  realtimeInitialized = true;
  realtimeChannel = supabase
    .channel('raksha-acknowledgements-bridge')
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'emergency_acknowledgements'
      },
      (payload) => {
        const row = payload.new;
        if (!row || !row.alert_id || !row.user_id) return;

        if (row.acknowledgement_status === 'acknowledged') {
          publishAlertEvent(row.alert_id, row.user_id, 'acknowledgement_confirmed', {
            alertId: row.alert_id,
            acknowledgementId: row.id,
            contactId: row.contact_id,
            contactName: row.contact_name,
            contactRelationship: row.contact_relationship,
            acknowledgementStatus: row.acknowledgement_status,
            acknowledgedAt: row.acknowledged_at,
            emailStatus: row.email_status
          });
        } else if (row.acknowledgement_status === 'expired') {
          publishAlertEvent(row.alert_id, row.user_id, 'acknowledgement_expired', {
            alertId: row.alert_id,
            acknowledgementId: row.id,
            contactId: row.contact_id,
            contactName: row.contact_name,
            acknowledgementStatus: 'expired'
          });
        }
      }
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR') {
        realtimeInitialized = false;
      }
    });
}

function getActiveConnectionCount() {
  let count = 0;
  for (const clients of sseClientsByAlert.values()) {
    count += clients.size;
  }
  return count;
}

module.exports = {
  addClient,
  publishAlertEvent,
  ensureSupabaseRealtimeBridge,
  getActiveConnectionCount
};
