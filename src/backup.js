'use strict';
const { randomBytes, scrypt, createCipheriv, createDecipheriv } = require('node:crypto');
const { promisify } = require('node:util');
const deriveKey = promisify(scrypt);
const HEADER = 'format,version,salt,iv,tag,payload';
const FORMAT = 'ekrain-encrypted-backup';
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const AAD = Buffer.from(`${FORMAT}:1`);

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) {
    throw new Error('Use a backup password between 12 and 1,024 characters.');
  }
}
function validateWorkspace(data) {
  const invalid = () => { throw new Error('The backup contains invalid contacts or message records.'); };
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const string = (value, max) => typeof value === 'string' && value.length <= max;
  const id = value => string(value, 100) && /^[a-zA-Z0-9-]+$/.test(value);
  const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  const phone = value => typeof value === 'string' && /^07\d{8}$/.test(value);
  if (!object(data) || data.version !== 1 || !Array.isArray(data.contacts) || !Array.isArray(data.messages)) invalid();
  const contactIds = new Set(), phones = new Set(), messageIds = new Set();
  for (const c of data.contacts) {
    if (!object(c) || !id(c.id) || contactIds.has(c.id) || !phone(c.phone) || phones.has(c.phone) || !string(c.name, 100) || !string(c.draft, 2000) || !date(c.createdAt) || !date(c.updatedAt) || (c.lastMessageAt !== undefined && !date(c.lastMessageAt))) invalid();
    contactIds.add(c.id); phones.add(c.phone);
  }
  for (const m of data.messages) {
    if (!object(m) || !id(m.id) || messageIds.has(m.id) || !contactIds.has(m.contactId) || !string(m.name, 100) || !phone(m.phone) || !string(m.text, 2000) || !m.text.trim() || m.senderId !== 'Ekrain' || !date(m.createdAt) || !['accepted', 'failed', 'unknown', 'sending'].includes(m.status) || !string(m.detail, 10000) || (m.completedAt !== undefined && !date(m.completedAt)) || (m.httpStatus !== undefined && (!Number.isInteger(m.httpStatus) || m.httpStatus < 100 || m.httpStatus > 599))) invalid();
    messageIds.add(m.id);
  }
  return structuredClone(data);
}
async function encryptBackup(workspace, password) {
  validatePassword(password);
  const data = validateWorkspace(workspace);
  const plain = Buffer.from(JSON.stringify({ exportedAt: new Date().toISOString(), workspace: data }));
  if (plain.length > 35 * 1024 * 1024) throw new Error('This workspace exceeds the backup size limit.');
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = await deriveKey(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(AAD);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    return `${HEADER}\r\n${FORMAT},1,${salt.toString('base64')},${iv.toString('base64')},${cipher.getAuthTag().toString('base64')},${encrypted.toString('base64')}\r\n`;
  } finally { key.fill(0); plain.fill(0); }
}
async function decryptBackup(csv, password) {
  validatePassword(password);
  if (typeof csv !== 'string' || Buffer.byteLength(csv) > MAX_BACKUP_BYTES) throw new Error('The backup is too large or cannot be read.');
  const lines = csv.trimEnd().split(/\r?\n/);
  if (lines.length !== 2 || lines[0] !== HEADER) throw new Error('Choose an encrypted CSV backup downloaded from this app.');
  const fields = lines[1].split(',');
  if (fields.length !== 6 || fields[0] !== FORMAT || fields[1] !== '1') throw new Error('Unsupported backup format or version.');
  const decode = (value, length) => {
    const buffer = Buffer.from(value, 'base64');
    if (!value || buffer.toString('base64') !== value || (length && buffer.length !== length)) throw new Error('The backup is damaged or has been changed.');
    return buffer;
  };
  const salt = decode(fields[2], 16), iv = decode(fields[3], 12), tag = decode(fields[4], 16), encrypted = decode(fields[5]);
  const key = await deriveKey(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  let plain;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD); decipher.setAuthTag(tag);
    plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch { throw new Error('The password is incorrect, or the backup is damaged or has been changed. Nothing was restored.'); }
  finally { key.fill(0); }
  try { return validateWorkspace(JSON.parse(plain.toString('utf8')).workspace); }
  finally { plain.fill(0); }
}
function serializeBackup(workspace) {
  const result = JSON.stringify({ format: 'ekrain-backup', version: 1, exportedAt: new Date().toISOString(), workspace: validateWorkspace(workspace) }, null, 2);
  if (Buffer.byteLength(result) > MAX_BACKUP_BYTES) throw new Error('This workspace exceeds the 50 MB backup limit.');
  return result;
}
function parseBackup(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BACKUP_BYTES) throw new Error('The backup exceeds the 50 MB limit.');
  if (text.startsWith(HEADER)) throw new Error('This is an older encrypted backup. Restore it in the previous app version with its original password, then download a new password-free backup.');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Choose a valid Ekrain JSON backup.'); }
  if (data?.format !== 'ekrain-backup' || data.version !== 1) throw new Error('Unsupported backup format or version.');
  return validateWorkspace(data.workspace);
}
module.exports = { serializeBackup, parseBackup, encryptBackup, decryptBackup, validateWorkspace, validatePassword, MAX_BACKUP_BYTES };
