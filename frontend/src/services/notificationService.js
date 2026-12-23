/**
 * notificationService.js
 * Decoupled notification dispatch service for RAKSHA Silent Alerts.
 * Dispatches emergency payloads to trusted contacts via SMS and Email abstractions.
 * Connects to RAKSHA backend dispatch server (port 3000) for real delivery.
 */

const DISPATCH_BASE_URL = (
  import.meta.env.VITE_DISPATCH_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '');
const BACKEND_ENDPOINT = `${DISPATCH_BASE_URL}/api/alert`;

/**
 * Builds the official RAKSHA distress alert message.
 */
export const buildAlertMessage = ({ locationLink, timestamp, detectedTrigger }) => {
  return [
    '🚨 RAKSHA SAFETY ALERT 🚨',
    'A potential distress event has been detected.',
    'Please check on the user immediately.',
    '',
    `📍 Current Location: ${locationLink || 'Location unavailable'}`,
    `🕒 Time: ${timestamp || new Date().toLocaleTimeString()}`,
    `⚠️ Detected signals: ${detectedTrigger || 'Elevated vocal distress'}`,
    '',
    '🛡️ This is an automated safety alert from RAKSHA.'
  ].join('\n');
};

/**
 * Send SMS alert to a contact.
 */
export const sendSMS = async (contact, alertData) => {
  const message = buildAlertMessage(alertData);
  let timeoutId;

  try {
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(BACKEND_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactPhone: contact.phone,
        contact: contact.phone,
        channel: 'SMS',
        payload: message,
        location: alertData.locationLink,
        recipientName: contact.name
      }),
      signal: controller.signal
    });

    if (response.ok) {
      const data = await response.json();
      const smsRes = data.results?.sms;
      if (smsRes) {
        return {
          success: Boolean(smsRes.success),
          mode: smsRes.mode,
          provider: smsRes.provider || 'Fast2SMS',
          messageId: smsRes.messageId || `sms-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          detail: smsRes.detail || data.message,
          error: smsRes.error || null
        };
      }
      return {
        success: Boolean(data.success),
        mode: 'backend',
        provider: 'Fast2SMS',
        messageId: `sms-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(),
        detail: data.message || 'Dispatched via server'
      };
    }
  } catch {
    // Backend offline
  } finally {
    clearTimeout(timeoutId);
  }

  // If backend is unreachable
  return {
    success: false,
    mode: 'offline',
    provider: 'Backend Offline',
    messageId: `sms-offline-${Date.now()}`,
    timestamp: new Date().toLocaleTimeString(),
    detail: 'Backend offline on port 3000. Start backend to dispatch cellular SMS.',
    error: 'Backend offline'
  };
};

/**
 * Send Email alert to a contact.
 */
export const sendEmail = async (contact, alertData) => {
  const message = buildAlertMessage(alertData);
  let timeoutId;

  try {
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(BACKEND_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactEmail: contact.email,
        contact: contact.email,
        channel: 'EMAIL',
        payload: message,
        location: alertData.locationLink,
        recipientName: contact.name
      }),
      signal: controller.signal
    });

    if (response.ok) {
      const data = await response.json();
      const emailRes = data.results?.email;
      if (emailRes) {
        return {
          success: Boolean(emailRes.success),
          mode: emailRes.mode,
          provider: emailRes.provider || 'SMTP Relay',
          messageId: emailRes.messageId || `email-${Date.now()}`,
          previewUrl: emailRes.previewUrl || null,
          timestamp: new Date().toLocaleTimeString(),
          detail: emailRes.detail || data.message,
          error: emailRes.error || null
        };
      }
      return {
        success: Boolean(data.success),
        mode: 'backend',
        provider: 'SMTP Relay',
        messageId: `email-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(),
        detail: data.message || 'Dispatched via server'
      };
    }
  } catch {
    // Backend offline
  } finally {
    clearTimeout(timeoutId);
  }

  return {
    success: false,
    mode: 'offline',
    provider: 'Backend Offline',
    messageId: `email-offline-${Date.now()}`,
    timestamp: new Date().toLocaleTimeString(),
    detail: 'Backend offline on port 3000. Start backend to dispatch email.',
    error: 'Backend offline'
  };
};

/**
 * Dispatches both SMS and Email to an individual contact.
 */
export const sendAlertToContact = async (contact, alertData) => {
  const [smsResult, emailResult] = await Promise.all([
    sendSMS(contact, alertData),
    sendEmail(contact, alertData)
  ]);

  return {
    contactId: contact.id,
    name: contact.name,
    sms: smsResult,
    email: emailResult,
    success: smsResult.success || emailResult.success
  };
};

/**
 * Dispatches emergency alert to all ACTIVE trusted contacts in parallel.
 * Disabled contacts are safely excluded.
 */
export const dispatchAlertToActiveContacts = async (contacts, alertData) => {
  const activeContacts = contacts.filter((c) => c.status === 'Active');

  if (activeContacts.length === 0) {
    return {
      activeCount: 0,
      results: [],
      timestamp: new Date().toLocaleTimeString()
    };
  }

  const results = await Promise.all(
    activeContacts.map((contact) => sendAlertToContact(contact, alertData))
  );

  return {
    activeCount: activeContacts.length,
    results,
    timestamp: new Date().toLocaleTimeString()
  };
};
