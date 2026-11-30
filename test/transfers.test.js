const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/store');
const { serializeBackup, parseBackup } = require('../src/backup');
const { readContacts, writeContacts } = require('../src/contacts');
function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ekrain-transfer-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return new Store(directory);
}
for (const format of ['csv', 'xlsx']) test(`${format} editable contacts round trip preserves names, Unicode and zeros`, async () => {
  const contacts = [{ name: 'සිංහල, "தமிழ்"\nName', phone: '0771234567' }, { name: '=SUM(A1)', phone: '0711234567' }];
  const file = await writeContacts(contacts, format);
  assert.deepEqual(await readContacts(Buffer.from(file), format), contacts);
});
test('CSV imports Excel-stripped zero and rejects malformed or duplicate rows', async () => {
  assert.deepEqual(await readContacts(Buffer.from('phone,name\r\n771234567,Jane'), 'csv'), [{ name: 'Jane', phone: '0771234567' }]);
  for (const csv of ['name,phone\nA,0771234567\nB,0771234567', 'name,phone\nA,invalid', 'name,phone\n"unfinished,0771234567', 'wrong,headers\nA,0771234567']) await assert.rejects(readContacts(Buffer.from(csv), 'csv'));
});
test('contact import preserves drafts/history and commits atomically', t => {
  const store = setup(t);
  const contact = store.saveContact({ name: 'Old', phone: '0771234567' });
  store.saveDraft(contact.id, 'Draft'); store.beginMessage(contact.id, 'Historical message');
  assert.deepEqual(store.importContacts([{ name: 'New', phone: contact.phone }, { name: 'Other', phone: '0711234567' }]), { added: 1, updated: 1 });
  assert.equal(store.data.contacts[0].draft, 'Draft'); assert.equal(store.data.messages[0].name, 'Old');
  const before = store.snapshot();
  assert.throws(() => store.importContacts([{ name: 'Changed', phone: contact.phone }, { phone: 'bad' }]));
  assert.deepEqual(store.snapshot(), before);
  store.persist = () => { throw new Error('Disk full'); };
  assert.throws(() => store.importContacts([{ name: 'Changed', phone: contact.phone }]));
  assert.deepEqual(store.snapshot(), before);
});
test('password-free backup restores timestamps and unfinished sends without resending', t => {
  const store = setup(t); const contact = store.saveContact({ name: 'Jane', phone: '0771234567' });
  store.saveDraft(contact.id, 'Draft'); store.beginMessage(contact.id, 'Message');
  const before = store.snapshot(); const file = serializeBackup(before);
  assert.deepEqual(parseBackup(file), before);
  store.restore(parseBackup(file));
  assert.equal(store.data.messages[0].status, 'unknown');
  assert.equal(store.data.messages[0].createdAt, before.messages[0].createdAt);
  assert.equal(store.data.contacts[0].draft, 'Draft');
  assert.throws(() => parseBackup(file.replace('0771234567', 'bad')));
  assert.throws(() => parseBackup('{broken'));
});
