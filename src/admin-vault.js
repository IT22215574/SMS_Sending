'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual, createHash } = require('node:crypto');
const { normalizePhone } = require('./phone');
const { validatePassword } = require('./backup');
const hash = (password, salt) => scryptSync(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
class AdminVault {
  constructor(directory, encryption, now = Date.now) {
    this.file = path.join(directory, 'backup-passwords.json');
    this.encryption = encryption;
    this.now = now;
    this.sessionUntil = 0;
    this.pending = null;
  }
  read() {
    if (!this.encryption.isEncryptionAvailable() || this.encryption.getSelectedStorageBackend?.() === 'basic_text') throw new Error('Secure operating system storage is unavailable. Backup passwords cannot be stored.');
    if (!fs.existsSync(this.file)) return { version: 1, admin: null, entries: [], failures: 0, blockedUntil: 0, otpRequests: [] };
    try {
      const data = JSON.parse(this.encryption.decryptString(Buffer.from(fs.readFileSync(this.file, 'utf8'), 'base64')));
      if (data.version !== 1 || !Array.isArray(data.entries) || !Array.isArray(data.otpRequests)) throw new Error();
      return data;
    } catch { throw new Error('The backup password vault cannot be unlocked. Its existing data has not been changed.'); }
  }
  write(data) {
    const encrypted = this.encryption.encryptString(JSON.stringify(data)).toString('base64');
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, encrypted, { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, this.file);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  status() {
    const data = this.read();
    return { configured: !!data.admin, mobile: data.admin ? '••••••' + data.admin.phone.slice(-4) : '', unlocked: !!data.admin && this.sessionUntil > this.now(), sessionUntil: this.sessionUntil };
  }
  requireConfigured() {
    if (!this.read().admin) throw new Error('Set up the admin in Backup passwords before downloading a backup.');
  }
  async requestSetup(input, sendOtp) {
    const data = this.read();
    if (data.admin) throw new Error('An admin is already configured. Sign in with the existing admin password.');
    validatePassword(input?.password);
    if (input.password !== input.confirmPassword) throw new Error('Admin passwords do not match.');
    const phone = normalizePhone(input.phone);
    const now = this.now();
    data.otpRequests = data.otpRequests.filter(time => time > now - 60 * 60 * 1000);
    if (data.otpRequests.some(time => time > now - 60000)) throw new Error('Wait 60 seconds before requesting another OTP.');
    if (data.otpRequests.length >= 5) throw new Error('OTP request limit reached. Try again in one hour.');
    data.otpRequests.push(now); this.write(data);
    const code = String(randomInt(100000, 1000000));
    const salt = randomBytes(16).toString('hex');
    this.pending = { phone, salt, passwordHash: hash(input.password, salt).toString('hex'), codeHash: createHash('sha256').update(code).digest(), expires: now + 300000, attempts: 0 };
    try {
      const result = await sendOtp({ phone, text: `Your Ekrain admin verification code is ${code}. It expires in 5 minutes. Do not share this code.` });
      if (result.status === 'failed') { this.pending = null; throw new Error('The OTP request failed. Check your SMS settings and account balance.'); }
      return { message: result.status === 'accepted' ? 'OTP sent. Enter the six-digit code within 5 minutes.' : 'OTP delivery is unconfirmed. If it arrives, enter it within 5 minutes. Wait before requesting another code.' };
    } catch (error) { this.pending = null; throw error; }
  }
  verifySetup(code) {
    const data = this.read();
    if (data.admin) throw new Error('An admin is already configured.');
    const pending = this.pending;
    if (!pending || pending.expires <= this.now()) { this.pending = null; throw new Error('The OTP expired. Request a new code.'); }
    pending.attempts++;
    const supplied = createHash('sha256').update(typeof code === 'string' ? code : '').digest();
    if (!timingSafeEqual(supplied, pending.codeHash)) {
      if (pending.attempts >= 5) this.pending = null;
      throw new Error('Incorrect OTP. After five attempts you must request a new code.');
    }
    data.admin = { phone: pending.phone, salt: pending.salt, passwordHash: pending.passwordHash };
    this.write(data); this.pending = null;
    this.sessionUntil = this.now() + 300000;
    return this.status();
  }
  checkPassword(data, password) {
    if (!data.admin) throw new Error('Set up the admin first.');
    if (data.blockedUntil > this.now()) throw new Error('Too many incorrect passwords. Try again in 5 minutes.');
    const validInput = typeof password === 'string' && password.length >= 4 && password.length <= 1024;
    if (!validInput || !timingSafeEqual(hash(password, data.admin.salt), Buffer.from(data.admin.passwordHash, 'hex'))) {
      data.failures++;
      if (data.failures >= 5) { data.blockedUntil = this.now() + 300000; data.failures = 0; this.lock(); }
      this.write(data); throw new Error('Incorrect admin password.');
    }
    data.failures = 0; data.blockedUntil = 0;
  }
  login(password) {
    const data = this.read(); this.checkPassword(data, password); this.write(data);
    this.sessionUntil = this.now() + 300000;
    return this.status();
  }
  lock() { this.sessionUntil = 0; }
  requireAdmin() {
    if (!this.status().unlocked) throw new Error('Sign in as admin to access backup passwords.');
  }
  list() { this.requireAdmin(); return this.read().entries.map(entry => ({ ...entry })); }
  changePassword(input) {
    this.requireAdmin();
    validatePassword(input?.password);
    if (input.password !== input.confirmPassword) throw new Error('New admin passwords do not match.');
    const data = this.read(); this.checkPassword(data, input.currentPassword);
    const salt = randomBytes(16).toString('hex');
    data.admin.salt = salt; data.admin.passwordHash = hash(input.password, salt).toString('hex');
    this.write(data); this.lock();
  }
  record(fileName, contents, password) {
    this.requireConfigured(); validatePassword(password);
    const data = this.read();
    const digest = createHash('sha256').update(contents).digest('hex');
    const existing = data.entries.find(entry => entry.digest === digest);
    if (existing) return null;
    const entry = { id: randomUUID(), fileName: path.basename(fileName), createdAt: new Date(this.now()).toISOString(), digest, password };
    data.entries.push(entry); this.write(data); return entry.id;
  }
  removeRecord(id) {
    if (!id) return;
    const data = this.read(); data.entries = data.entries.filter(entry => entry.id !== id); this.write(data);
  }
}
module.exports = { AdminVault };
