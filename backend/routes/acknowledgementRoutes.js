const express = require('express');
const rateLimit = require('express-rate-limit');
const { verifyAccessToken } = require('../services/supabaseAdmin');
const {
  isValidUuid,
  createEmergencyAlert,
  getAlertWithAcknowledgements,
  resolveEmergencyAlert,
  getPublicAcknowledgementByToken,
  confirmAcknowledgementByToken
} = require('../services/acknowledgementService');
const {
  addClient,
  ensureSupabaseRealtimeBridge
} = require('../services/realtimeNotificationService');

const router = express.Router();

const alertCreationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many emergency alert requests. Please wait a moment.' }
});

const acknowledgeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many acknowledgement requests. Please try again shortly.' }
});

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (typeof req.query.access_token === 'string' && req.query.access_token.trim()) {
    return req.query.access_token.trim();
  }
  return null;
}

async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  const { user, error } = await verifyAccessToken(token);
  if (!user) {
    return res.status(401).json({ error: error || 'Unauthorized' });
  }
  req.user = user;
  return next();
}

// POST /api/emergency-alerts
router.post('/emergency-alerts', alertCreationLimiter, requireAuth, async (req, res) => {
  try {
    const { incidentType, incidentTimestamp, location, contacts } = req.body || {};
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ error: 'At least one active trusted contact is required.' });
    }

    const result = await createEmergencyAlert({
      user: req.user,
      incidentType,
      incidentTimestamp,
      location,
      contacts
    });

    return res.status(201).json(result);
  } catch (err) {
    const status = err.statusCode || 500;
    console.error('[POST /api/emergency-alerts ERROR]:', err.message);
    return res.status(status).json({ error: err.message || 'Failed to create emergency alert.' });
  }
});

// GET /api/emergency-alerts/:alertId
router.get('/emergency-alerts/:alertId', requireAuth, async (req, res) => {
  const { alertId } = req.params;
  if (!isValidUuid(alertId)) {
    return res.status(400).json({ error: 'Invalid alert ID format.' });
  }

  try {
    const data = await getAlertWithAcknowledgements({ alertId, userId: req.user.id });
    if (!data) {
      return res.status(404).json({ error: 'Emergency alert not found.' });
    }
    return res.json(data);
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || 'Failed to retrieve emergency alert.' });
  }
});

// POST /api/emergency-alerts/:alertId/resolve
router.post('/emergency-alerts/:alertId/resolve', requireAuth, async (req, res) => {
  const { alertId } = req.params;
  if (!isValidUuid(alertId)) {
    return res.status(400).json({ error: 'Invalid alert ID format.' });
  }

  try {
    const alert = await resolveEmergencyAlert({ alertId, userId: req.user.id });
    if (!alert) {
      return res.status(404).json({ error: 'Emergency alert not found.' });
    }
    return res.json({ alert });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || 'Failed to resolve emergency alert.' });
  }
});

// GET /api/emergency-alerts/:alertId/acknowledgements
router.get('/emergency-alerts/:alertId/acknowledgements', requireAuth, async (req, res) => {
  const { alertId } = req.params;
  if (!isValidUuid(alertId)) {
    return res.status(400).json({ error: 'Invalid alert ID format.' });
  }

  try {
    const data = await getAlertWithAcknowledgements({ alertId, userId: req.user.id });
    if (!data) {
      return res.status(404).json({ error: 'Emergency alert not found.' });
    }
    return res.json({
      alertId: data.alert.id,
      alertStatus: data.alert.status,
      acknowledgements: data.acknowledgements
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || 'Failed to retrieve acknowledgements.' });
  }
});

// GET /api/emergency-alerts/:alertId/events (Server-Sent Events)
router.get('/emergency-alerts/:alertId/events', requireAuth, async (req, res) => {
  const { alertId } = req.params;
  if (!isValidUuid(alertId)) {
    return res.status(400).json({ error: 'Invalid alert ID format.' });
  }

  try {
    const data = await getAlertWithAcknowledgements({ alertId, userId: req.user.id });
    if (!data) {
      return res.status(404).json({ error: 'Emergency alert not found.' });
    }

    ensureSupabaseRealtimeBridge();

    const cleanup = addClient({
      alertId,
      userId: req.user.id,
      res
    });

    req.on('close', () => {
      cleanup();
    });
  } catch (err) {
    const status = err.statusCode || 500;
    if (!res.headersSent) {
      return res.status(status).json({ error: err.message || 'Failed to establish event stream.' });
    }
  }
});

// GET /api/acknowledge/:token (Public read-only validation; NEVER acknowledges)
router.get('/acknowledge/:token', acknowledgeLimiter, async (req, res) => {
  try {
    const result = await getPublicAcknowledgementByToken(req.params.token);
    if (result.status === 'invalid') {
      return res.status(404).json({ error: 'Invalid or unrecognized acknowledgement link.' });
    }
    return res.json(result);
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || 'Unable to validate acknowledgement link.' });
  }
});

// POST /api/acknowledge/:token/confirm (Public explicit POST confirmation; idempotent)
router.post('/acknowledge/:token/confirm', acknowledgeLimiter, async (req, res) => {
  try {
    const result = await confirmAcknowledgementByToken(req.params.token);
    if (result.outcome === 'invalid') {
      return res.status(404).json({ error: 'Invalid or unrecognized acknowledgement link.' });
    }
    if (result.outcome === 'expired') {
      return res.status(410).json({
        error: 'This acknowledgement link has expired.',
        ...result
      });
    }
    return res.json({
      success: true,
      confirmed: result.outcome === 'confirmed',
      alreadyAcknowledged: result.outcome === 'already_acknowledged',
      ...result
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || 'Unable to confirm acknowledgement.' });
  }
});

module.exports = router;
