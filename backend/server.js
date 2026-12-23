require('dotenv').config();

const path = require('path');
const dotenv = require('dotenv');
const loadBackendEnv = () => dotenv.config({ path: path.join(__dirname, '.env'), override: true });
loadBackendEnv();

const express = require('express');
const cors = require('cors');
const { getMailTransporter } = require('./services/emergencyEmailService');
const { isSupabaseConfigured } = require('./services/supabaseAdmin');
const acknowledgementRoutes = require('./routes/acknowledgementRoutes');

const app = express();

const allowedOrigins = (process.env.FRONTEND_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const isProduction = process.env.NODE_ENV === 'production';

app.use(cors({
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }
    const normalizedOrigin = origin.replace(/\/+$/, '');
    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }
    if (!isProduction && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(normalizedOrigin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json());
app.use('/api', acknowledgementRoutes);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

// Health-check endpoint for Render
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'raksha-express-backend',
    supabase: isSupabaseConfigured() ? 'configured' : 'unconfigured'
  });
});

// Status endpoint
app.get('/api/status', (req, res) => {
  loadBackendEnv();

  const mailInfo = getMailTransporter();
  const fast2smsActive = Boolean(process.env.FAST2SMS_API_KEY);

  res.json({
    status: 'online',
    providers: {
      email: mailInfo
        ? `Configured (${mailInfo.providerName})`
        : 'Not configured',

      sms: fast2smsActive
        ? 'Configured (Fast2SMS)'
        : 'Not configured',

      supabase: isSupabaseConfigured()
        ? 'Configured'
        : 'Not configured'
    }
  });
});

// Primary Alert Dispatch Endpoint
app.post('/api/alert', async (req, res) => {
  loadBackendEnv();

  const {
    channel: requestedChannel,
    contact,
    payload,
    location,
    recipientName,
    contactPhone,
    contactEmail
  } = req.body;

  const channel = String(requestedChannel || 'ALL').trim().toUpperCase();
  let targetEmail = contactEmail || (channel === 'EMAIL' ? contact : null);

  if (targetEmail) {
    targetEmail = String(targetEmail)
      .trim()
      .replace(/\.com\.com$/i, '.com');
  }

  const rawPhone = contactPhone || (channel === 'SMS' ? contact : null);
  const targetPhone = rawPhone == null ? null : String(rawPhone).trim();
  const safeRecipientName = escapeHtml(recipientName || 'Protected User');
  const safePayload = escapeHtml(payload || 'Potential distress detected.');
  const safeLocation = escapeHtml(location || '');

  console.log('\n=======================================================');
  console.log(`🚨 [CRITICAL ALERT] DISTRESS DISPATCH REQUEST [${channel || 'ALL'}]`);
  console.log('Recipient details and location omitted from logs.');
  console.log('=======================================================');

  const results = {
    email: null,
    sms: null
  };

  // EMAIL
  if (targetEmail && (channel === 'EMAIL' || channel === 'ALL' || !channel)) {
    const mailInfo = getMailTransporter();

    if (mailInfo) {
      try {
        const mailOptions = {
          from: `"RAKSHA Safety Alert" <${mailInfo.fromEmail}>`,
          to: targetEmail,
          subject: '🚨 URGENT: RAKSHA Safety Distress Alert',

          text:
            payload ||
            'A potential distress event has been detected. Please check on the user immediately.',

          html: `
            <div style="font-family: Arial, sans-serif; background: #0B0F0D; color: #E8ECE8; padding: 24px; border-radius: 8px; max-width: 600px; border: 1px solid #C95C5C;">

              <h2 style="color: #C95C5C; margin-top: 0;">
                🚨 RAKSHA EMERGENCY SAFETY ALERT
              </h2>

              <p style="font-size: 15px; line-height: 1.6; color: #E8ECE8;">
                A critical distress condition was detected by the
                <strong>RAKSHA</strong> safety monitoring system for your contact
                <strong>${safeRecipientName}</strong>.
              </p>

              <div style="background: #19221D; border-left: 4px solid #C95C5C; padding: 16px; margin: 20px 0; border-radius: 4px;">
                <p style="margin: 0; font-size: 14px; color: #E8ECE8; font-family: monospace; white-space: pre-wrap;">
                  ${safePayload}
                </p>
              </div>

              ${
                location
                  ? `
                    <div style="text-align: center; margin: 26px 0;">
                      <a
                        href="${safeLocation}"
                        target="_blank"
                        style="background: #C95C5C; color: #FFFFFF; text-decoration: none; padding: 14px 28px; font-weight: bold; border-radius: 6px; display: inline-block; font-size: 14px;"
                      >
                        📍 OPEN LIVE EMERGENCY LOCATION ON GOOGLE MAPS ↗
                      </a>
                    </div>
                  `
                  : `
                    <p style="color: #C95C5C; font-weight: bold;">
                      📍 Location unavailable.
                    </p>
                  `
              }

              <p style="font-size: 12px; color: #8D9A91; border-top: 1px solid #2A3730; padding-top: 14px; margin-bottom: 0;">
                RAKSHA — Silent Protection. Smarter Safety.<br/>
                Time of incident: ${new Date().toLocaleString()}
              </p>

            </div>
          `
        };

        const info = await mailInfo.transporter.sendMail(mailOptions);

        console.log(
          `[EMAIL DISPATCH] ✅ Accepted by ${mailInfo.providerName}. ID: ${info.messageId}`
        );

        results.email = {
          success: true,
          mode: 'real',
          provider: mailInfo.providerName,
          messageId: info.messageId,
          detail: `Accepted by ${mailInfo.providerName} for ${targetEmail}`
        };

      } catch (mailErr) {
        const errorCode = mailErr.responseCode
          ? `SMTP ${mailErr.responseCode}`
          : (mailErr.code || 'SMTP_ERROR');
        console.error('[EMAIL ERROR]:', errorCode);

        results.email = {
          success: false,
          mode: 'error',
          provider: mailInfo.providerName,
          messageId: null,
          detail: `Email delivery failed (${errorCode})`
        };
      }

    } else {
      results.email = {
        success: false,
        mode: 'unconfigured',
        provider: 'None',
        messageId: null,
        detail: 'Email provider is not configured'
      };

      console.log(
        `[EMAIL DISPATCH] ❌ No email provider configured for ${targetEmail}`
      );
    }
  }

  // SMS
  if (targetPhone && (channel === 'SMS' || channel === 'ALL' || !channel)) {
    const phoneDigits = targetPhone.replace(/[^0-9]/g, '');
    const cleanNumber = phoneDigits.length === 12 && phoneDigits.startsWith('91')
      ? phoneDigits.slice(2)
      : phoneDigits;

    const apiKey = (process.env.FAST2SMS_API_KEY || '').trim();

    console.log(
        '[SMS DISPATCH] Processing SMS request.'
    );

    let smsDispatched = false;
    let detailMsg = 'SMS provider is not configured';

    if (cleanNumber.length !== 10) {
      detailMsg = 'Invalid phone number for the configured SMS provider';
    } else if (apiKey) {
      try {
        const fastResponse = await fetch(
          'https://www.fast2sms.com/dev/bulkV2',
          {
            method: 'POST',
            signal: AbortSignal.timeout(15000),

            headers: {
              authorization: apiKey,
              'Content-Type': 'application/json'
            },

            body: JSON.stringify({
              route: 'q',
              message: `RAKSHA ALERT: Distress detected for ${recipientName || 'Protected User'}. Location: ${location || 'Unavailable'}`,
              numbers: cleanNumber
            })
          }
        );

        const fastData = await fastResponse.json();

        if (!fastResponse.ok || fastData.return !== true) {
          const providerMessage = fastData.message?.[0] || 'Fast2SMS rejected the request';
          console.error('[FAST2SMS ERROR]:', fastResponse.status, fastData.status_code || 'no provider code');
          throw new Error(providerMessage);
        }

        smsDispatched = true;

        detailMsg =
          fastData.message?.[0] ||
          'Delivered via Fast2SMS';

      } catch (fErr) {
        console.error('[FAST2SMS ERROR]:', fErr.name || 'request failed');

        smsDispatched = false;

        detailMsg =
          `SMS delivery failed: ${fErr.message}`;
      }

    } else {
      smsDispatched = false;
      detailMsg = 'SMS provider is not configured';

      console.log(
        '[SMS DISPATCH] ❌ Fast2SMS API key not configured'
      );
    }

    results.sms = {
      success: smsDispatched,

      mode: apiKey
        ? (smsDispatched ? 'real' : 'error')
        : 'unconfigured',

      provider: apiKey ? 'Fast2SMS' : 'None',

      messageId: smsDispatched
        ? `f2s-${Date.now()}`
        : null,

      detail: detailMsg
    };

    console.log(
      `[SMS DISPATCH] ${smsDispatched ? '✅' : '❌'} ${detailMsg}`
    );
  }

  // Return formatted results
  const isChannelEmail = channel === 'EMAIL';
  const isChannelSMS = channel === 'SMS';

  const primaryResult =
    isChannelEmail
      ? results.email
      : isChannelSMS
        ? results.sms
        : results;

  return res.status(200).json({
    success: Boolean(results.email?.success || results.sms?.success),
    channel: channel || 'ALL',
    results,
    message:
      primaryResult?.detail ||
      'Alert processing completed',
    timestamp: new Date().toLocaleTimeString()
  });
});

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log('\n=======================================================');
  console.log(`🛡️ RAKSHA Backend Dispatch Server running on ${HOST}:${PORT}`);
  console.log('=======================================================\n');
});
