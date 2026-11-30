const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { AdminVault } = require('../src/admin-vault');
function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ekrain-admin-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const key = randomBytes(32);
  const encryption = {
    isEncryptionAvailable: () => true,
    encryptString(text) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(text), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decryptString(buffer) {
      const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12));
      decipher.setAuthTag(buffer.subarray(12, 28));
      return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]).toString();
    }
  };
  let now = Date.now();
  const clock = () => now;
  return { directory, encryption, clock, vault: new AdminVault(directory, encryption, clock), advance: value => { now += value; } };
}
async function enroll(vault) {
  let code;
  await vault.requestSetup({ phone: '+94 77 123 4567', password: 'abcd', confirmPassword: 'abcd' }, async message => {
    code = message.text.match(/\b\d{6}\b/)[0]; return { status: 'accepted' };
  });
  return code;
}
test('OTP enrollment, admin authorization, encrypted storage, changes and restart', async t => {
  const { vault, directory, encryption, clock } = setup(t);
  assert.throws(() => vault.list(), /Sign in/);
  assert.throws(() => vault.record('test.csv', 'ciphertext', 'abcd'), /Set up/);
  const code = await enroll(vault);
  assert.equal(vault.status().configured, false);
  assert.throws(() => vault.verifySetup('000000'), /Incorrect OTP/);
  vault.verifySetup(code);
  assert.equal(vault.status().configured, true);
  assert.throws(() => vault.verifySetup(code), /already configured/);
  await assert.rejects(enroll(vault), /already configured/);
  vault.record('backup.csv', 'ciphertext', '1234');
  assert.equal(vault.list()[0].password, '1234');
  const disk = fs.readFileSync(vault.file, 'utf8');
  assert.ok(!disk.includes('backup.csv')); assert.ok(!disk.includes('0771234567'));
  vault.lock(); assert.throws(() => vault.list(), /Sign in/);
  assert.throws(() => vault.login('wrong'), /Incorrect/);
  vault.login('abcd');
  assert.throws(() => vault.changePassword({ currentPassword: 'wrong', password: 'efgh', confirmPassword: 'efgh' }), /Incorrect/);
  vault.changePassword({ currentPassword: 'abcd', password: 'efgh', confirmPassword: 'efgh' });
  assert.throws(() => vault.list(), /Sign in/);
  assert.throws(() => vault.login('abcd'), /Incorrect/);
  const reopened = new AdminVault(directory, encryption, clock);
  assert.throws(() => reopened.list(), /Sign in/);
  reopened.login('efgh'); assert.equal(reopened.list()[0].password, '1234');
});
test('OTP cooldown, expiry, attempts and persisted sign-in lockout', async t => {
  const { vault, advance, directory, encryption, clock } = setup(t);
  const oldCode = await enroll(vault);
  await assert.rejects(enroll(vault), /60 seconds/);
  advance(300001); assert.throws(() => vault.verifySetup(oldCode), /expired/);
  const code = await enroll(vault);
  for (let i = 0; i < 5; i++) assert.throws(() => vault.verifySetup('000000'), /Incorrect/);
  assert.throws(() => vault.verifySetup(code), /expired/);
  advance(60001); vault.verifySetup(await enroll(vault));
  advance(300001); assert.throws(() => vault.list(), /Sign in/);
  for (let i = 0; i < 5; i++) assert.throws(() => vault.login('wrong'), /Incorrect/);
  const reopened = new AdminVault(directory, encryption, clock);
  assert.throws(() => reopened.login('abcd'), /Too many/);
  advance(300001); reopened.login('abcd');
  assert.equal(reopened.status().unlocked, true);
});
test('failed OTP transport cannot create admin; insecure storage fails closed', async t => {
  const { vault } = setup(t);
  let code;
  await assert.rejects(vault.requestSetup({ phone: '0771234567', password: 'abcd', confirmPassword: 'abcd' }, async message => {
    code = message.text.match(/\b\d{6}\b/)[0]; return { status: 'failed' };
  }), /failed/);
  assert.throws(() => vault.verifySetup(code), /expired/);
  vault.encryption.isEncryptionAvailable = () => false;
  assert.throws(() => vault.status(), /unavailable/);
});
