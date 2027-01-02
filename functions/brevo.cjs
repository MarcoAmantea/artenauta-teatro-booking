'use strict';

const { readFileSync } = require('node:fs');
const { companyContactEmail } = require('./brand.cjs');
const { join } = require('node:path');

const template = readFileSync(join(__dirname, 'booking_user_confirmation.html'), 'utf8');
const adminTemplate = readFileSync(join(__dirname, 'booking_admin_notification.html'), 'utf8');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function renderConfirmation(params, source = template) {
  // The spectator template uses simple positive and inverted sections.
  const visible = source.replace(/{{([#^])(\w+)}}([\s\S]*?){{\/\2}}/g,
    (_, type, key, content) => Boolean(params[key]) === (type === '#') ? content : '');
  return visible.replace(/{{(\w+)}}/g, (_, key) =>
    String(params[key] ?? '').replace(/[&<>"']/g, char => entities[char]));
}

async function sendEmail(params, source) {
  const apiKey = process.env.BREVO_API_KEY;
  const sender = process.env.BREVO_SENDER_EMAIL;
  if (!apiKey || !sender || !params.to_email) throw new Error('Configurazione email incompleta');
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      sender: { name: 'Artenauta Teatro', email: sender },
      replyTo: { name: 'Artenauta Teatro', email: companyContactEmail },
      to: [{ email: params.to_email }],
      subject: params.oggetto_email,
      htmlContent: renderConfirmation(params, source)
    })
  });
  if (!response.ok) throw Object.assign(new Error('Invio email non riuscito (Brevo HTTP ' + response.status + ')'), {status:response.status});
}

const sendSpectatorEmail = params => sendEmail(params, template);
const sendAdminEmail = params => sendEmail(params, adminTemplate);
module.exports = { sendSpectatorEmail, sendAdminEmail, renderConfirmation };
