const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/store');
function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ekrain-store-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return { directory, store: new Store(directory) };
}
test('contacts and drafts persist across restarts', t => {
  const { directory, store } = setup(t);
  const contact = store.saveContact({ name: 'User one', phone: '0771234567' });
  store.saveDraft(contact.id, 'Hello!');
  const reopened = new Store(directory).snapshot();
  assert.equal(reopened.contacts[0].name, 'User one');
  assert.equal(reopened.contacts[0].phone, '0771234567');
  assert.equal(reopened.contacts[0].draft, 'Hello!');
});
test('contact edits preserve historical name, number, and message', t => {
  const { store } = setup(t);
  const contact = store.saveContact({ name: 'User one', phone: '0771234567' });
  const sent = store.beginMessage(contact.id, 'Your order is ready.');
  store.finishMessage(sent.id, { status: 'accepted' });
  store.saveContact({ id: contact.id, name: 'User two', phone: '0711234567' });
  assert.equal(store.snapshot().messages[0].name, 'User one');
  assert.equal(store.snapshot().messages[0].phone, '0771234567');
  assert.equal(store.snapshot().contacts[0].name, 'User two');
});
test('duplicate phone numbers and invalid edits are rejected without damaging data', t => {
  const { store } = setup(t);
  const one = store.saveContact({ name: 'One', phone: '0771234567' });
  const two = store.saveContact({ name: 'Two', phone: '0711234567' });
  assert.throws(() => store.saveContact({ name: 'Duplicate', phone: '0771234567' }), /already belongs/);
  assert.throws(() => store.saveContact({ name: 'Duplicate international', phone: '+94 77 123 4567' }), /already belongs/);
  assert.throws(() => store.saveContact({ id: two.id, name: 'Duplicate', phone: one.phone }));
  assert.throws(() => store.saveContact({ id: one.id, phone: 'bad' }));
  assert.equal(store.snapshot().contacts[0].phone, one.phone);
});
test('invalid length is rejected for contact edits and before a send record is created', t => {
  const { store } = setup(t);
  const contact = store.saveContact({ phone: '0771234567' });
  for (const phone of ['077123456', '07712345678']) {
    assert.throws(() => store.saveContact({ id: contact.id, phone }), /exactly 10 digits/);
    assert.equal(store.snapshot().contacts[0].phone, '0771234567');
  }
  store.data.contacts[0].phone = '077123456';
  assert.throws(() => store.beginMessage(contact.id, 'Hello'), /exactly 10 digits/);
  assert.equal(store.snapshot().messages.length, 0);
});
test('unfinished sends become unconfirmed on restart and are not resent', t => {
  const { store, directory } = setup(t);
  const contact = store.saveContact({ phone: '0771234567' });
  store.beginMessage(contact.id, 'A message');
  const reopened = new Store(directory);
  assert.equal(reopened.snapshot().messages[0].status, 'unknown');
  assert.equal(reopened.snapshot().messages.length, 1);
});
test('draft clears only after acceptance; failure and unknown preserve it', t => {
  const { store } = setup(t);
  const contact = store.saveContact({ phone: '0771234567' });
  for (const status of ['failed', 'unknown', 'accepted']) {
    store.saveDraft(contact.id, 'A message');
    const message = store.beginMessage(contact.id, 'A message');
    store.finishMessage(message.id, { status });
    assert.equal(store.snapshot().contacts[0].draft, status === 'accepted' ? '' : 'A message');
  }
});
test('a corrupted store is not silently replaced', t => {
  const { directory, store } = setup(t);
  fs.writeFileSync(store.file, '{broken json');
  assert.throws(() => new Store(directory));
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{broken json');
});
test('failed persistence rolls the in-memory state back', t => {
  const { store } = setup(t);
  store.persist = () => { throw new Error('Disk is full'); };
  assert.throws(() => store.saveContact({ phone: '0771234567' }), /Disk is full/);
  assert.deepEqual(store.snapshot().contacts, []);
});
test('empty and overly long messages never create a send record', t => {
  const { store } = setup(t);
  const contact = store.saveContact({ phone: '0771234567' });
  for (const text of ['', '   ', 'a'.repeat(2001)]) assert.throws(() => store.beginMessage(contact.id, text));
  assert.equal(store.snapshot().messages.length, 0);
});
