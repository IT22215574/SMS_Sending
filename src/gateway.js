'use strict';
const { classifyResponse } = require('./domain');
const ENDPOINT = 'https://quicksend.lk/Client/api.php?FUN=SEND_SINGLE';

async function sendSms(credentials, message, fetchImpl = fetch) {
  const authorization = Buffer.from(`${credentials.email}:${credentials.apiKey}`, 'utf8').toString('base64');
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ senderID: 'Ekrain', to: message.phone, msg: message.text })
    });
    const raw = await response.text();
    let body;
    try { body = JSON.parse(raw); } catch { body = null; }
    const status = classifyResponse(response.status, body);
    // Never persist credentials, including an API key echoed by the gateway.
    let detail = raw.slice(0, 4000);
    for (const secret of [credentials.apiKey, authorization, credentials.email]) {
      if (secret) detail = detail.split(secret).join('[redacted]');
    }
    return { status, httpStatus: response.status, detail: detail || `HTTP ${response.status}: no response body.`, completedAt: new Date().toISOString() };
  } catch {
    return { status: 'unknown', detail: 'No confirmed response was received. The SMS may have been accepted. Check the QuickSend dashboard before sending again.', completedAt: new Date().toISOString() };
  }
}
module.exports = { sendSms, ENDPOINT };
