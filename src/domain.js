'use strict';
const { normalizePhone } = require('./phone');
const GSM = new Set(Array.from('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'));
const EXTENDED = new Set(Array.from('^{}\\[~]|€\f'));

function messageInfo(message) {
  let units = 0;
  let unicode = false;
  for (const char of message) {
    if (GSM.has(char)) units += 1;
    else if (EXTENDED.has(char)) units += 2;
    else { unicode = true; break; }
  }
  if (unicode) units = message.length;
  const single = unicode ? 70 : 160;
  const multipart = unicode ? 67 : 153;
  return { encoding: unicode ? 'Unicode' : 'GSM-7', units, characters: Array.from(message).length, parts: units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multipart) };
}

// The supplied API PDF defines requests but no response schema. Only explicit
// success/failure indicators are classified; other responses remain uncertain.
function classifyResponse(httpStatus, body) {
  if (httpStatus >= 400 && httpStatus < 500) return 'failed';
  if (httpStatus < 200 || httpStatus >= 300) return 'unknown';
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'unknown';
  if (body.success === false || body.status === false || ['error', 'failed', 'failure'].includes(String(body.status).toLowerCase())) return 'failed';
  if (body.success === true || body.status === true || ['success', 'accepted', 'sent'].includes(String(body.status).toLowerCase())) return 'accepted';
  return 'unknown';
}

module.exports = { normalizePhone, messageInfo, classifyResponse };
