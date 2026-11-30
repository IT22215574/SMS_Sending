'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { normalizePhone } = require('./phone');
const { validateWorkspace } = require('./backup');

class Store {
  constructor(directory) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.file = path.join(directory, 'workspace.json');
    this.data = { version: 1, contacts: [], messages: [] };
    if (fs.existsSync(this.file)) {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (this.data.version !== 1 || !Array.isArray(this.data.contacts) || !Array.isArray(this.data.messages)) throw new Error('The saved workspace could not be read. Restore a valid backup before continuing.');
    }
    if (this.data.messages.some(m => m.status === 'sending')) {
      this.data.messages.forEach(m => { if (m.status === 'sending') { m.status = 'unknown'; m.detail = 'The app closed before the result was saved. Check your account dashboard before sending again.'; } });
      this.persist();
    }
  }
  persist() {
    const temporary = this.file + '.tmp';
    const fd = fs.openSync(temporary, 'w', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(this.data, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temporary, this.file);
  }
  transaction(change) {
    const previous = structuredClone(this.data);
    try { const result = change(); this.persist(); return structuredClone(result); }
    catch (error) { this.data = previous; throw error; }
  }
  snapshot() { return structuredClone(this.data); }
  restore(workspace) {
    const restored = validateWorkspace(workspace);
    for (const message of restored.messages) {
      if (message.status === 'sending') {
        message.status = 'unknown';
        message.detail = 'This request was unfinished when backed up. Check your account dashboard before sending again.';
      }
    }
    return this.transaction(() => { this.data = restored; return this.data; });
  }
  saveContact(input) {
    const phone = normalizePhone(input.phone);
    const name = String(input.name ?? '').trim();
    if (name.length > 100) throw new Error('Contact names can contain up to 100 characters.');
    if (this.data.contacts.some(c => c.phone === phone && c.id !== input.id)) throw new Error('This number already belongs to a saved contact. Search for the number in the sidebar.');
    if (input.id && !this.data.contacts.some(c => c.id === input.id)) throw new Error('Contact no longer exists.');
    return this.transaction(() => {
      let contact = this.data.contacts.find(c => c.id === input.id);
      if (!contact) { contact = { id: randomUUID(), createdAt: new Date().toISOString(), draft: '' }; this.data.contacts.push(contact); }
      Object.assign(contact, { name, phone, updatedAt: new Date().toISOString() });
      return contact;
    });
  }
  saveDraft(id, draft) {
    if (typeof draft !== 'string' || draft.length > 2000) throw new Error('Messages can contain up to 2,000 characters.');
    return this.transaction(() => {
      const contact = this.data.contacts.find(c => c.id === id);
      if (!contact) throw new Error('Select a contact first.');
      contact.draft = draft;
      return contact;
    });
  }
  importContacts(rows) {
    const contacts = require('./contacts').validateContacts(rows);
    return this.transaction(() => {
      let added = 0, updated = 0;
      const now = new Date().toISOString();
      for (const input of contacts) {
        const existing = this.data.contacts.find(c => c.phone === input.phone);
        if (existing) { existing.name = input.name; existing.updatedAt = now; updated++; }
        else { this.data.contacts.push({ ...input, id: randomUUID(), draft: '', createdAt: now, updatedAt: now }); added++; }
      }
      return { added, updated };
    });
  }
  beginMessage(contactId, text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 2000) throw new Error('Enter a message between 1 and 2,000 characters.');
    return this.transaction(() => {
      const contact = this.data.contacts.find(c => c.id === contactId);
      if (!contact) throw new Error('Save a valid recipient before sending.');
      const message = { id: randomUUID(), contactId, name: contact.name, phone: normalizePhone(contact.phone), text, senderId: 'Ekrain', createdAt: new Date().toISOString(), status: 'sending', detail: '' };
      this.data.messages.push(message);
      contact.lastMessageAt = message.createdAt;
      return message;
    });
  }
  finishMessage(id, result) {
    return this.transaction(() => {
      const message = this.data.messages.find(m => m.id === id);
      if (!message) throw new Error('Message record missing.');
      Object.assign(message, result);
      const contact = this.data.contacts.find(c => c.id === message.contactId);
      if (contact && contact.draft === message.text && result.status === 'accepted') contact.draft = '';
      return message;
    });
  }
}
module.exports = { Store };
