const crypto = require('crypto');
const { getSupabaseAdmin } = require('./supabaseAdmin');
const { sendEmergencyAcknowledgementEmail } = require('./emergencyEmailService');
const { publishAlertEvent } = require('./realtimeNotificationService');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Deterministically converts a legacy non-UUID contact id (e.g. "c1") into a
 * valid UUID v4-shaped identifier so DB foreign/unique UUID constraints hold.
 */
function normalizeContactUuid(rawId) {
  if (isValidUuid(rawId)) {
    return rawId.trim().toLowerCase();
  }
  const hash = crypto.createHash('sha256').update(`raksha-contact:${String(rawId || crypto.randomUUID())}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32)
  ].join('-');
}

function generateRawToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function getTokenTtlMinutes() {
  const parsed = Number(process.env.ACK_TOKEN_TTL_MINUTES || 60);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

function getFrontendBaseUrl() {
  return (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
}

async function recordActivityLog(supabase, { alertId = null, userId, eventType, severity = 'info', message, metadata = null }) {
  if (!supabase || !userId) return;
  try {
    await supabase.from('emergency_activity_logs').insert({
      alert_id: alertId,
      user_id: userId,
      event_type: eventType,
      severity,
      message,
      metadata
    });
  } catch (err) {
    console.error('[ACTIVITY LOG ERROR]:', err.message);
  }
}

async function expireStaleAcknowledgements(supabase, alertId) {
  const nowIso = new Date().toISOString();
  const { data: expiredRows } = await supabase
    .from('emergency_acknowledgements')
    .update({ acknowledgement_status: 'expired' })
    .eq('alert_id', alertId)
    .eq('acknowledgement_status', 'pending')
    .lte('token_expires_at', nowIso)
    .select('id, alert_id, user_id, contact_id, contact_name');

  if (expiredRows && expiredRows.length > 0) {
    for (const row of expiredRows) {
      await recordActivityLog(supabase, {
        alertId: row.alert_id,
        userId: row.user_id,
        eventType: 'acknowledgement_token_expired',
        severity: 'warning',
        message: `Acknowledgement link expired for ${row.contact_name}.`,
        metadata: { contactId: row.contact_id, acknowledgementId: row.id }
      });
    }
  }
}

async function createEmergencyAlert({ user, incidentType, incidentTimestamp, location, contacts }) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    const err = new Error('Supabase is not configured on the backend');
    err.statusCode = 503;
    throw err;
  }

  const activeContacts = Array.isArray(contacts)
    ? contacts.filter((c) => c && c.status === 'Active' && c.email && String(c.email).trim())
    : [];

  const sanitizedLocation = location && (location.mapUrl || (location.lat != null && location.lon != null))
    ? {
        lat: location.lat ?? null,
        lon: location.lon ?? null,
        accuracy: location.accuracy ?? null,
        mapUrl: location.mapUrl || null
      }
    : null;

  const { data: alert, error: alertError } = await supabase
    .from('emergency_alerts')
    .insert({
      user_id: user.id,
      incident_type: String(incidentType || 'Voice Distress Pattern').slice(0, 200),
      incident_timestamp: incidentTimestamp || new Date().toISOString(),
      location: sanitizedLocation,
      status: 'active'
    })
    .select('*')
    .single();

  if (alertError || !alert) {
    throw new Error(alertError?.message || 'Failed to create emergency alert');
  }

  await recordActivityLog(supabase, {
    alertId: alert.id,
    userId: user.id,
    eventType: 'emergency_alert_created',
    severity: 'critical',
    message: `Emergency alert ${alert.id.slice(0, 8)} created (${alert.incident_type}).`,
    metadata: { incidentType: alert.incident_type }
  });

  const ttlMinutes = getTokenTtlMinutes();
  const expiresAtIso = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
  const frontendBaseUrl = getFrontendBaseUrl();

  const preparedContacts = activeContacts.map((contact) => {
    const rawToken = generateRawToken();
    const tokenHash = hashToken(rawToken);
    const contactUuid = normalizeContactUuid(contact.id);
    const cleanEmail = String(contact.email).trim().replace(/\.com\.com$/i, '.com');
    return {
      contact,
      contactUuid,
      cleanEmail,
      rawToken,
      tokenHash
    };
  });

  if (preparedContacts.length === 0) {
    return { alert, acknowledgements: [] };
  }

  const rowsToInsert = preparedContacts.map(({ contact, contactUuid, tokenHash }) => ({
    alert_id: alert.id,
    user_id: user.id,
    contact_id: contactUuid,
    contact_name: String(contact.name || 'Trusted Contact').slice(0, 120),
    contact_relationship: contact.relationship ? String(contact.relationship).slice(0, 80) : null,
    token_hash: tokenHash,
    token_expires_at: expiresAtIso,
    email_status: 'pending',
    acknowledgement_status: 'pending'
  }));

  const { data: insertedAcks, error: ackInsertError } = await supabase
    .from('emergency_acknowledgements')
    .insert(rowsToInsert)
    .select('id, alert_id, user_id, contact_id, contact_name, contact_relationship, token_expires_at, acknowledged_at, opened_at, email_status, email_message_id, email_error, acknowledgement_status, created_at');

  if (ackInsertError) {
    throw new Error(ackInsertError.message || 'Failed to create acknowledgement records');
  }

  const senderName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'RAKSHA Protected User';

  // Dispatch emails in parallel; never mark acknowledgement_status as acknowledged on send!
  const updatedAcks = await Promise.all(
    preparedContacts.map(async (item, index) => {
      const ackRow = insertedAcks[index];
      const acknowledgementUrl = `${frontendBaseUrl}/acknowledge/${item.rawToken}`;

      await recordActivityLog(supabase, {
        alertId: alert.id,
        userId: user.id,
        eventType: 'email_dispatch_attempted',
        severity: 'info',
        message: `Dispatching emergency acknowledgement email to ${ackRow.contact_name}.`,
        metadata: { contactId: ackRow.contact_id, acknowledgementId: ackRow.id }
      });

      const emailRes = await sendEmergencyAcknowledgementEmail({
        to: item.cleanEmail,
        contactName: ackRow.contact_name,
        senderName,
        senderEmail: user.email,
        alertId: alert.id,
        incidentType: alert.incident_type,
        incidentTimestamp: alert.incident_timestamp,
        location: alert.location,
        acknowledgementUrl,
        expiresAt: expiresAtIso
      });

      const nextEmailStatus = emailRes.accepted ? 'accepted' : 'failed';
      const nextAckStatus = emailRes.accepted ? 'pending' : 'failed';

      const { data: updatedRow } = await supabase
        .from('emergency_acknowledgements')
        .update({
          email_status: nextEmailStatus,
          email_message_id: emailRes.messageId || null,
          email_error: emailRes.error || null,
          acknowledgement_status: nextAckStatus
        })
        .eq('id', ackRow.id)
        .select('id, alert_id, user_id, contact_id, contact_name, contact_relationship, token_expires_at, acknowledged_at, opened_at, email_status, email_message_id, email_error, acknowledgement_status, created_at')
        .single();

      await recordActivityLog(supabase, {
        alertId: alert.id,
        userId: user.id,
        eventType: emailRes.accepted ? 'email_dispatch_accepted' : 'email_dispatch_failed',
        severity: emailRes.accepted ? 'info' : 'warning',
        message: emailRes.accepted
          ? `Email accepted by mail transport for ${ackRow.contact_name}. Awaiting explicit acknowledgement.`
          : `Email dispatch failed for ${ackRow.contact_name}: ${emailRes.error || 'Unknown error'}.`,
        metadata: {
          contactId: ackRow.contact_id,
          acknowledgementId: ackRow.id,
          provider: emailRes.provider
        }
      });

      const finalRow = updatedRow || {
        ...ackRow,
        email_status: nextEmailStatus,
        email_message_id: emailRes.messageId || null,
        email_error: emailRes.error || null,
        acknowledgement_status: nextAckStatus
      };

      publishAlertEvent(alert.id, user.id, 'email_status_updated', {
        alertId: alert.id,
        acknowledgementId: finalRow.id,
        contactId: finalRow.contact_id,
        contactName: finalRow.contact_name,
        emailStatus: finalRow.email_status,
        acknowledgementStatus: finalRow.acknowledgement_status
      });

      return finalRow;
    })
  );

  return {
    alert,
    acknowledgements: updatedAcks
  };
}

async function getAlertWithAcknowledgements({ alertId, userId }) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    const err = new Error('Supabase is not configured on the backend');
    err.statusCode = 503;
    throw err;
  }

  const { data: alert, error: alertError } = await supabase
    .from('emergency_alerts')
    .select('*')
    .eq('id', alertId)
    .eq('user_id', userId)
    .maybeSingle();

  if (alertError) throw new Error(alertError.message);
  if (!alert) return null;

  await expireStaleAcknowledgements(supabase, alertId);

  const { data: acknowledgements, error: ackError } = await supabase
    .from('emergency_acknowledgements')
    .select('id, alert_id, user_id, contact_id, contact_name, contact_relationship, token_expires_at, acknowledged_at, opened_at, email_status, email_message_id, email_error, acknowledgement_status, created_at')
    .eq('alert_id', alertId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (ackError) throw new Error(ackError.message);

  const { data: activityLogs } = await supabase
    .from('emergency_activity_logs')
    .select('id, event_type, severity, message, metadata, created_at')
    .eq('alert_id', alertId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(50);

  return {
    alert,
    acknowledgements: acknowledgements || [],
    activityLogs: activityLogs || []
  };
}

async function resolveEmergencyAlert({ alertId, userId }) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    const err = new Error('Supabase is not configured on the backend');
    err.statusCode = 503;
    throw err;
  }

  const { data: alert, error } = await supabase
    .from('emergency_alerts')
    .update({ status: 'resolved' })
    .eq('id', alertId)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!alert) return null;

  await recordActivityLog(supabase, {
    alertId: alert.id,
    userId,
    eventType: 'emergency_alert_resolved',
    severity: 'success',
    message: `Emergency alert ${alert.id.slice(0, 8)} marked safe / resolved by user.`
  });

  publishAlertEvent(alert.id, userId, 'alert_resolved', {
    alertId: alert.id,
    alertStatus: 'resolved',
    resolvedAt: new Date().toISOString()
  });

  return alert;
}

/**
 * GET /api/acknowledge/:token
 * Validates token and returns limited, privacy-preserving alert metadata.
 * NEVER confirms acknowledgement on GET.
 */
async function getPublicAcknowledgementByToken(rawToken) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    const err = new Error('Supabase is not configured on the backend');
    err.statusCode = 503;
    throw err;
  }

  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) {
    return { status: 'invalid' };
  }

  const tokenHash = hashToken(rawToken);
  const { data: ack, error } = await supabase
    .from('emergency_acknowledgements')
    .select('id, alert_id, user_id, contact_id, contact_name, token_expires_at, acknowledged_at, opened_at, acknowledgement_status')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!ack) {
    return { status: 'invalid' };
  }

  const { data: alert } = await supabase
    .from('emergency_alerts')
    .select('id, incident_type, incident_timestamp, status')
    .eq('id', ack.alert_id)
    .maybeSingle();

  const isExpired =
    ack.acknowledgement_status === 'expired' ||
    (ack.acknowledgement_status === 'pending' && new Date(ack.token_expires_at).getTime() <= Date.now());

  if (isExpired && ack.acknowledgement_status === 'pending') {
    await supabase
      .from('emergency_acknowledgements')
      .update({ acknowledgement_status: 'expired' })
      .eq('id', ack.id)
      .eq('acknowledgement_status', 'pending');

    await recordActivityLog(supabase, {
      alertId: ack.alert_id,
      userId: ack.user_id,
      eventType: 'acknowledgement_token_expired',
      severity: 'warning',
      message: `Acknowledgement link for ${ack.contact_name} was opened after expiration.`
    });
  } else if (!ack.opened_at) {
    await supabase
      .from('emergency_acknowledgements')
      .update({ opened_at: new Date().toISOString() })
      .eq('id', ack.id)
      .is('opened_at', null);

    await recordActivityLog(supabase, {
      alertId: ack.alert_id,
      userId: ack.user_id,
      eventType: 'acknowledgement_page_opened',
      severity: 'info',
      message: `Acknowledgement verification page opened for ${ack.contact_name} (not yet confirmed).`
    });
  }

  return {
    status: isExpired ? 'expired' : ack.acknowledgement_status,
    alertReference: ack.alert_id,
    incidentType: alert?.incident_type || 'Emergency Distress Alert',
    incidentTimestamp: alert?.incident_timestamp || null,
    expiresAt: ack.token_expires_at,
    acknowledgedAt: ack.acknowledged_at,
    alreadyAcknowledged: ack.acknowledgement_status === 'acknowledged'
  };
}

/**
 * POST /api/acknowledge/:token/confirm
 * Atomically and idempotently confirms acknowledgement in PostgreSQL and publishes SSE.
 */
async function confirmAcknowledgementByToken(rawToken) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    const err = new Error('Supabase is not configured on the backend');
    err.statusCode = 503;
    throw err;
  }

  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) {
    return { outcome: 'invalid' };
  }

  const tokenHash = hashToken(rawToken);
  const { data, error } = await supabase.rpc('confirm_emergency_acknowledgement', {
    p_token_hash: tokenHash
  });

  if (error) {
    throw new Error(error.message);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || row.outcome === 'invalid') {
    return { outcome: 'invalid' };
  }

  if (row.outcome === 'expired') {
    await recordActivityLog(supabase, {
      alertId: row.alert_id,
      userId: row.user_id,
      eventType: 'acknowledgement_token_expired',
      severity: 'warning',
      message: `Expired acknowledgement link submitted for ${row.contact_name}.`
    });

    publishAlertEvent(row.alert_id, row.user_id, 'acknowledgement_expired', {
      alertId: row.alert_id,
      acknowledgementId: row.acknowledgement_id,
      contactId: row.contact_id,
      contactName: row.contact_name,
      acknowledgementStatus: 'expired',
      alertStatus: row.alert_status
    });

    return {
      outcome: 'expired',
      alertReference: row.alert_id,
      incidentType: row.incident_type,
      incidentTimestamp: row.incident_timestamp
    };
  }

  if (row.outcome === 'confirmed') {
    await recordActivityLog(supabase, {
      alertId: row.alert_id,
      userId: row.user_id,
      eventType: 'contact_acknowledged_emergency',
      severity: 'success',
      message: `${row.contact_name} explicitly confirmed emergency acknowledgement.`,
      metadata: {
        contactId: row.contact_id,
        acknowledgementId: row.acknowledgement_id,
        acknowledgedAt: row.acknowledged_at
      }
    });

    publishAlertEvent(row.alert_id, row.user_id, 'acknowledgement_confirmed', {
      alertId: row.alert_id,
      acknowledgementId: row.acknowledgement_id,
      contactId: row.contact_id,
      contactName: row.contact_name,
      contactRelationship: row.contact_relationship,
      acknowledgementStatus: row.acknowledgement_status,
      acknowledgedAt: row.acknowledged_at,
      alertStatus: row.alert_status
    });
  }

  return {
    outcome: row.outcome,
    alertReference: row.alert_id,
    incidentType: row.incident_type,
    incidentTimestamp: row.incident_timestamp,
    acknowledgementStatus: row.acknowledgement_status,
    acknowledgedAt: row.acknowledged_at,
    alertStatus: row.alert_status
  };
}

module.exports = {
  isValidUuid,
  createEmergencyAlert,
  getAlertWithAcknowledgements,
  resolveEmergencyAlert,
  getPublicAcknowledgementByToken,
  confirmAcknowledgementByToken
};
