const nodemailer = require('nodemailer');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function getMailTransporter() {
  const user = process.env.GMAIL_USER ? process.env.GMAIL_USER.trim() : '';
  const rawPass = (process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASS || '').trim();
  const pass = rawPass.replace(/\s+/g, '');

  if (user && pass) {
    return {
      transporter: nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user, pass },
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 15000
      }),
      fromEmail: user,
      mode: 'real',
      providerName: 'Gmail SSL SMTP'
    };
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      transporter: nodemailer.createTransport({
        host: process.env.SMTP_HOST.trim(),
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_PORT === '465',
        auth: {
          user: process.env.SMTP_USER.trim(),
          pass: process.env.SMTP_PASS.trim()
        }
      }),
      fromEmail: process.env.SMTP_USER.trim(),
      mode: 'real',
      providerName: 'Custom SMTP'
    };
  }

  return null;
}

async function sendEmergencyAcknowledgementEmail({
  to,
  contactName,
  senderName,
  senderEmail,
  alertId,
  incidentType,
  incidentTimestamp,
  location,
  acknowledgementUrl,
  expiresAt
}) {
  const mailInfo = getMailTransporter();
  if (!mailInfo) {
    return {
      accepted: false,
      mode: 'unconfigured',
      provider: 'None',
      messageId: null,
      error: 'Email provider is not configured on the backend'
    };
  }

  const safeContactName = escapeHtml(contactName || 'Trusted Contact');
  const safeSenderName = escapeHtml(senderName || 'RAKSHA Protected User');
  const safeSenderEmail = escapeHtml(senderEmail || '');
  const safeAlertId = escapeHtml(alertId);
  const safeIncidentType = escapeHtml(incidentType || 'Emergency Distress Alert');
  const formattedTimestamp = new Date(incidentTimestamp || Date.now()).toUTCString();
  const safeTimestamp = escapeHtml(formattedTimestamp);
  const safeExpiresAt = escapeHtml(new Date(expiresAt).toUTCString());
  const safeAckUrl = escapeHtml(acknowledgementUrl);
  const mapUrl = location?.mapUrl && /^https?:\/\//i.test(location.mapUrl) ? location.mapUrl : null;
  const safeMapUrl = mapUrl ? escapeHtml(mapUrl) : '';

  const textBody = [
    'RAKSHA EMERGENCY SAFETY ALERT',
    `Alert ID: ${alertId}`,
    `Incident Type: ${incidentType || 'Emergency Distress Alert'}`,
    `Incident Timestamp: ${formattedTimestamp}`,
    `Protected User: ${senderName || 'RAKSHA Protected User'}${senderEmail ? ` (${senderEmail})` : ''}`,
    `Trusted Contact: ${contactName || 'Trusted Contact'}`,
    mapUrl ? `Emergency Location: ${mapUrl}` : 'Emergency Location: Unavailable or not permitted',
    '',
    'Please confirm that you have received and reviewed this emergency alert:',
    acknowledgementUrl,
    '',
    `This secure acknowledgement link expires at: ${new Date(expiresAt).toUTCString()}`,
    'Note: Opening the link alone does not confirm acknowledgement; please click CONFIRM ACKNOWLEDGEMENT on the page.'
  ].join('\n');

  const htmlBody = `
    <div style="margin:0;padding:24px;background-color:#0B0F0D;font-family:Georgia,'Times New Roman',serif;color:#E8ECE8;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background-color:#131A16;border:1px solid #C95C5C;border-radius:12px;overflow:hidden;">
        <tr>
          <td style="height:4px;background:linear-gradient(90deg,#C95C5C 0%,#C9A45C 50%,#C95C5C 100%);"></td>
        </tr>
        <tr>
          <td style="padding:24px 28px 16px 28px;border-bottom:1px solid #2A3730;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
              <tr>
                <td>
                  <div style="display:inline-block;vertical-align:middle;padding:8px 12px;background-color:#19221D;border:1px solid #2A3730;border-radius:8px;">
                    <span style="font-size:18px;font-weight:bold;letter-spacing:1.2px;color:#E8ECE8;">&#128737;&#65039; RAKSHA</span>
                    <span style="font-size:11px;color:#7BAE8C;margin-left:8px;font-family:monospace;">v2.0</span>
                  </div>
                </td>
                <td align="right">
                  <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:rgba(201,92,92,0.16);border:1px solid #C95C5C;color:#C95C5C;font-size:11px;font-weight:bold;letter-spacing:0.6px;">
                    EMERGENCY ALERT
                  </span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;">
            <h1 style="margin:0 0 12px 0;font-size:21px;line-height:1.3;color:#C95C5C;">
              &#128680; URGENT: EMERGENCY ALERT REQUIRES ACKNOWLEDGEMENT
            </h1>
            <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#E8ECE8;">
              Hello <strong>${safeContactName}</strong>, a distress condition was triggered in <strong>RAKSHA</strong> for
              <strong>${safeSenderName}</strong>${safeSenderEmail ? ` (${safeSenderEmail})` : ''}.
            </p>

            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#19221D;border:1px solid #2A3730;border-left:4px solid #C95C5C;border-radius:8px;margin-bottom:22px;">
              <tr>
                <td style="padding:16px 18px;font-size:13px;line-height:1.7;color:#E8ECE8;">
                  <div><strong style="color:#8D9A91;">ALERT ID:</strong> <span style="font-family:monospace;color:#7BAE8C;">${safeAlertId}</span></div>
                  <div><strong style="color:#8D9A91;">INCIDENT TYPE:</strong> ${safeIncidentType}</div>
                  <div><strong style="color:#8D9A91;">INCIDENT TIMESTAMP:</strong> <span style="font-family:monospace;">${safeTimestamp}</span></div>
                  <div><strong style="color:#8D9A91;">SENDER:</strong> ${safeSenderName}${safeSenderEmail ? ` &lt;${safeSenderEmail}&gt;` : ''}</div>
                  <div>
                    <strong style="color:#8D9A91;">LOCATION:</strong>
                    ${
                      safeMapUrl
                        ? `<a href="${safeMapUrl}" target="_blank" rel="noreferrer" style="color:#7BAE8C;text-decoration:underline;">Open Emergency Location on Google Maps &#8599;</a>`
                        : `<span style="color:#C9A45C;">Unavailable or not permitted</span>`
                    }
                  </div>
                </td>
              </tr>
            </table>

            <div style="text-align:center;margin:26px 0;">
              <a
                href="${safeAckUrl}"
                target="_blank"
                rel="noreferrer"
                style="display:inline-block;background-color:#C95C5C;color:#FFFFFF;text-decoration:none;padding:15px 28px;border-radius:8px;font-size:14px;font-weight:bold;letter-spacing:0.6px;border:1px solid #E07A7A;"
              >
                &#128737;&#65039; ACKNOWLEDGE EMERGENCY
              </a>
            </div>

            <p style="margin:0 0 10px 0;font-size:12px;line-height:1.6;color:#8D9A91;text-align:center;">
              Opening the link will take you to a secure verification page where you can explicitly confirm receipt.
              Your confirmation immediately notifies the user's RAKSHA dashboard.
            </p>
            <p style="margin:0;font-size:11px;line-height:1.5;color:#5E6D63;text-align:center;font-family:monospace;">
              Link expires: ${safeExpiresAt}
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 28px;background-color:#0B0F0D;border-top:1px solid #2A3730;font-size:11px;line-height:1.5;color:#8D9A91;">
            RAKSHA v2.0 — Silent Protection. Smarter Safety.<br/>
            This notification is an automated safety alert and does not guarantee emergency response.
          </td>
        </tr>
      </table>
    </div>
  `;

  try {
    const info = await mailInfo.transporter.sendMail({
      from: `"RAKSHA Safety Alert" <${mailInfo.fromEmail}>`,
      to,
      subject: `🚨 URGENT: RAKSHA Emergency Alert [${alertId.slice(0, 8)}] — Acknowledgement Required`,
      text: textBody,
      html: htmlBody
    });

    return {
      accepted: true,
      mode: 'real',
      provider: mailInfo.providerName,
      messageId: info.messageId,
      error: null
    };
  } catch (mailErr) {
    const errorCode = mailErr.responseCode
      ? `SMTP ${mailErr.responseCode}`
      : (mailErr.code || 'SMTP_ERROR');
    console.error('[EMERGENCY EMAIL ERROR]:', errorCode);
    return {
      accepted: false,
      mode: 'error',
      provider: mailInfo.providerName,
      messageId: null,
      error: `Email delivery failed (${errorCode})`
    };
  }
}

module.exports = {
  getMailTransporter,
  sendEmergencyAcknowledgementEmail
};
