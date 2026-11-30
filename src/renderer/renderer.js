'use strict';
const $ = id => document.getElementById(id);
let state = { contacts: [], messages: [], settings: {} };
let selectedId = null;
let busy = false;
let editingContact = false;
let timer, toastTimer;
let saveQueue = Promise.resolve();
let savedSignature = '';
let editingRevision = 0;
let messageStats = { parts: 0, encoding: 'GSM-7' };
let lastPhoneDigits = '';

function toast(message, error = false) {
  $('toast').textContent = message;
  $('toast').classList.toggle('error', error);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 10000 : 5500);
}
function create(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function formatPhone(phone) { return phone ? `${phone.slice(0, 3)} ${phone.slice(3, 6)} ${phone.slice(6)}` : ''; }
function initials(name) { return name.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase() || '#'; }
function searchMatches(contact, query) {
  if (!query) return true;
  if (contact.name.toLowerCase().includes(query)) return true;
  if (!/^[+0-9\s().-]+$/.test(query)) return false;
  const digits = query.replace(/[^\d]/g, '');
  return digits.length > 0 && [contact.phone, '94' + contact.phone.slice(1)].some(number => number.includes(digits));
}
function renderContacts() {
  $('contact-count').textContent = state.contacts.length;
  const query = $('search').value.trim().toLowerCase();
  const contacts = [...state.contacts].sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt)).filter(c => searchMatches(c, query));
  $('contact-list').replaceChildren();
  if (!contacts.length) $('contact-list').append(create('div', 'sidebar-empty', query ? 'No matching contacts.' : 'Your people, right here. Add a contact to send your first message.'));
  for (const contact of contacts) {
    const button = create('button', `contact-item${selectedId === contact.id ? ' selected' : ''}`);
    button.setAttribute('aria-pressed', String(selectedId === contact.id));
    button.disabled = busy;
    const avatar = create('span', 'avatar', initials(contact.name));
    const copy = create('span', 'contact-copy');
    copy.append(create('strong', '', contact.name || formatPhone(contact.phone)), create('small', '', formatPhone(contact.phone)));
    button.append(avatar, copy, create('span', 'contact-chevron', '›'));
    button.addEventListener('click', () => selectContact(contact.id));
    $('contact-list').append(button);
  }
}
function renderMessages(container, messages) {
  container.replaceChildren();
  if (!messages.length) {
    const empty = create('div', 'empty-history');
    empty.append(create('div', 'empty-icon', '◷'), create('strong', '', 'No messages sent yet.'), create('p', '', 'Your outgoing messages and their results will appear here.'));
    container.append(empty); return;
  }
  const labels = { accepted: 'Accepted', failed: 'Failed', unknown: 'Unconfirmed', sending: 'Sending' };
  for (const message of [...messages].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const item = create('article', 'history-item');
    const header = create('div', 'history-item-header');
    const who = create('div');
    who.append(create('strong', '', message.name || formatPhone(message.phone)), create('small', '', formatPhone(message.phone)));
    header.append(who, create('span', `badge ${message.status}`, labels[message.status] || 'Unconfirmed'));
    item.append(header, create('p', 'message-body', message.text), create('div', 'history-item-footer', `${new Date(message.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · From ${message.senderId}`));
    if (message.status === 'unknown' || message.status === 'sending') item.append(create('p', 'history-warning', 'Delivery is unconfirmed. Check your account dashboard before sending again.'));
    if (message.status === 'accepted') item.append(create('div', 'history-item-footer', 'Message was accepted · Phone delivery is not confirmed'));
    container.append(item);
  }
}
function renderHistory() {
  const messages = state.messages.filter(m => m.contactId === selectedId);
  $('history-count').textContent = messages.length;
  renderMessages($('message-list'), messages);
  const query = $('history-search').value.trim().toLowerCase();
  const filter = $('history-filter').value;
  renderMessages($('all-message-list'), state.messages.filter(m => (filter === 'all' || m.status === filter) && (!query || searchMatches(m, query) || m.text.toLowerCase().includes(query))));
}
function updateSettings() {
  $('setup-banner').hidden = state.settings.configured;
  $('settings-dot').classList.toggle('connected', state.settings.configured);
  $('settings-dot').title = state.settings.configured ? 'Account configured' : 'Account setup needed';
}
function updateSendButton() {
  $('send-button').disabled = busy || editingContact || !$('message').value.trim() || !!window.phoneValidation.phoneError($('contact-phone').value);
  $('send-button').textContent = busy ? (backupInProgress ? 'Please wait…' : 'Sending…') : 'Send message ↗';
}
function validatePhone(warning = '') {
  const error = window.phoneValidation.phoneError($('contact-phone').value);
  $('contact-phone').setAttribute('aria-invalid', String(!!error));
  $('contact-error').textContent = [warning, error].filter(Boolean).join(' ');
  $('contact-error').hidden = !warning && !error;
  if (error) setSaveStatus('Changes not saved', true);
  updateSendButton();
  return !error;
}
async function updateMessageCount() {
  const text = $('message').value;
  const stats = await window.ekrain.messageInfo(text);
  if ($('message').value !== text) return;
  messageStats = stats;
  $('message-count').textContent = `${stats.characters} characters · ${stats.parts} SMS ${stats.parts === 1 ? 'part' : 'parts'} (estimate)`;
  $('encoding').textContent = stats.encoding;
  updateSendButton();
}
function setSaveStatus(text, error = false) { $('save-status').textContent = text; $('save-status').classList.toggle('error', error); }
function currentInput() { return { id: selectedId, name: $('contact-name').value, phone: $('contact-phone').value, text: $('message').value }; }
function updateContactControls() {
  const locked = !!selectedId && !editingContact;
  $('contact-name').readOnly = locked;
  $('contact-phone').readOnly = locked;
  $('create-contact').hidden = !!selectedId;
  $('edit-contact').hidden = !selectedId || editingContact;
  $('save-contact').hidden = !editingContact;
  $('cancel-contact').hidden = !editingContact;
  for (const id of ['create-contact', 'edit-contact', 'save-contact', 'cancel-contact']) $(id).disabled = busy;
  updateSendButton();
}
async function persistEditor(explicit = false) {
  const input = currentInput();
  if (!input.id && !input.name.trim() && !input.phone.trim() && !input.text) return true;
  if (editingContact && !explicit) {
    setSaveStatus('Save or cancel contact changes first');
    return false;
  }
  if (!input.id && !input.text.trim() && !explicit) {
    setSaveStatus('Click Create contact to save without a message');
    return false;
  }
  const signature = JSON.stringify(input);
  if (!validatePhone()) return false;
  if (signature === savedSignature) return true;
  const revision = editingRevision;
  setSaveStatus('Saving…');
  try {
    const contact = await window.ekrain.saveContact(input);
    const index = state.contacts.findIndex(c => c.id === contact.id);
    if (index >= 0) state.contacts[index] = contact; else state.contacts.push(contact);
    // Assign the generated id even if more keystrokes arrived during saving.
    selectedId = contact.id;
    editingContact = false;
    updateContactControls();
    await window.ekrain.saveDraft({ id: contact.id, text: input.text });
    const saved = state.contacts.find(c => c.id === contact.id);
    saved.draft = input.text;
    savedSignature = JSON.stringify({ ...input, id: contact.id });
    if (revision === editingRevision) {
      setSaveStatus('✓ All changes saved'); $('contact-error').hidden = true;
    }
    renderContacts(); renderHistory(); return true;
  } catch (error) {
    setSaveStatus('Changes not saved', true);
    $('contact-error').textContent = error.message;
    $('contact-error').hidden = false;
    return false;
  }
}
function queueSave(explicit = false) {
  saveQueue = saveQueue.then(() => persistEditor(explicit), () => persistEditor(explicit));
  return saveQueue;
}
function scheduleSave() {
  editingRevision++;
  setSaveStatus('Editing…');
  clearTimeout(timer);
  if (!editingContact && (selectedId || $('message').value.trim())) timer = setTimeout(() => queueSave(), 450);
  updateSendButton();
}
async function flushEditor() { clearTimeout(timer); return queueSave(); }
async function selectContact(id) {
  if (busy || !(await flushEditor())) return;
  selectedId = id;
  const contact = state.contacts.find(c => c.id === id);
  $('contact-name').value = contact?.name || '';
  $('contact-phone').value = contact?.phone || '';
  lastPhoneDigits = $('contact-phone').value;
  $('contact-phone').setAttribute('aria-invalid', 'false');
  $('message').value = contact?.draft || '';
  savedSignature = JSON.stringify(currentInput());
  $('compose-title').textContent = contact ? `A message for ${contact.name || formatPhone(contact.phone)}.` : 'Let’s send a message.';
  $('compose-subtitle').textContent = contact ? 'Send your next message. Click Edit to change contact details.' : 'Choose a contact or add someone new to get started.';
  $('page-label').textContent = contact ? 'Send SMS' : 'New message';
  $('compose-view').hidden = false; $('history-view').hidden = true;
  window.dispatchEvent(new Event('workspace-navigation'));
  $('bulk-view').hidden = true;
  $('contact-error').hidden = true;
  setSaveStatus(contact ? '✓ All changes saved' : 'Create a contact or write a message to get started');
  updateContactControls();
  renderContacts(); renderHistory(); await updateMessageCount();
  (contact ? $('message') : $('contact-name')).focus();
}
function openSettings() {
  $('settings-email').value = state.settings.email || 'ekrainglobal@gmail.com';
  $('settings-key').value = '';
  $('key-help').textContent = state.settings.configured ? 'A key is saved. Leave this blank to keep it, or paste a replacement.' : 'Find this in your account dashboard → API Details.';
  $('settings-error').hidden = true; $('settings-dialog').showModal();
}
function setBusy(value) {
  busy = value;
  for (const id of ['contact-name', 'contact-phone', 'message', 'open-admin', 'new-contact', 'all-history', 'open-settings', 'setup-button', 'export-history', 'import-history', 'open-bulk', 'export-contacts', 'template-contacts', 'import-contacts', 'bulk-search', 'bulk-message', 'bulk-select', 'bulk-clear', 'bulk-send']) $(id).disabled = value;
  for (const checkbox of $('bulk-contacts').querySelectorAll('input')) checkbox.disabled = value;
  for (const button of $('bulk-selected').querySelectorAll('button')) button.disabled = value;
  renderContacts(); updateContactControls();
}
async function prepareSend() {
  if (busy || editingContact) return;
  if (!validatePhone()) { $('contact-phone').focus(); return; }
  if (!state.settings.configured) { openSettings(); return; }
  if (!(await flushEditor())) return;
  const contact = state.contacts.find(c => c.id === selectedId);
  if (!contact || !$('message').value.trim()) return;
  messageStats = await window.ekrain.messageInfo($('message').value);
  $('confirm-recipient').textContent = `${contact.name || 'Recipient'} · ${formatPhone(contact.phone)}`;
  $('confirm-message').textContent = $('message').value;
  $('confirm-meta').textContent = `From Ekrain · ${messageStats.parts} estimated SMS ${messageStats.parts === 1 ? 'part' : 'parts'} · ${messageStats.encoding}. SMS charges apply. Accepted does not confirm delivery to the phone.`;
  $('confirm-dialog').returnValue = ''; $('confirm-dialog').showModal();
}
async function sendConfirmed() {
  if (busy) return;
  setBusy(true);
  try {
    const result = await window.ekrain.send({ contactId: selectedId, text: $('message').value });
    state = await window.ekrain.load();
    if (result.status === 'accepted') { $('message').value = ''; toast('Message was accepted.'); }
    else if (result.status === 'failed') toast('The message request failed. Check your account balance and settings before trying again.', true);
    else toast('The result is unconfirmed. Check your account dashboard before sending again.', true);
    savedSignature = JSON.stringify(currentInput());
    renderHistory(); await updateMessageCount();
  } catch (error) {
    toast(error.message, true);
    try { state = await window.ekrain.load(); renderHistory(); } catch { /* Keep existing editor if reading also fails. */ }
  } finally { setBusy(false); }
}

$('search').addEventListener('input', renderContacts);
$('history-search').addEventListener('input', renderHistory);
$('history-filter').addEventListener('change', renderHistory);
$('new-contact').addEventListener('click', () => selectContact(null));
async function saveContactExplicitly() {
  if (busy) return;
  clearTimeout(timer);
  if (!validatePhone()) return;
  setBusy(true);
  try {
    if (await queueSave(true)) {
      editingContact = false;
      updateContactControls();
      setSaveStatus('✓ All changes saved');
      $('compose-title').textContent = `A message for ${$('contact-name').value || formatPhone($('contact-phone').value)}.`;
      $('compose-subtitle').textContent = 'Send your next message. Click Edit to change contact details.';
      toast('Contact saved.');
    }
  } finally { setBusy(false); }
}
$('create-contact').addEventListener('click', saveContactExplicitly);
$('save-contact').addEventListener('click', saveContactExplicitly);
$('edit-contact').addEventListener('click', async () => {
  if (busy || !(await flushEditor())) return;
  editingContact = true;
  updateContactControls();
  setSaveStatus('Click Save when you finish editing');
  $('contact-name').focus();
});
$('cancel-contact').addEventListener('click', () => {
  if (busy) return;
  const contact = state.contacts.find(c => c.id === selectedId);
  $('contact-name').value = contact.name;
  $('contact-phone').value = contact.phone;
  lastPhoneDigits = contact.phone;
  editingContact = false;
  $('contact-error').hidden = true;
  $('contact-phone').setAttribute('aria-invalid', 'false');
  updateContactControls();
  flushEditor().then(saved => { if (saved) setSaveStatus('✓ All changes saved'); });
});
$('contact-name').addEventListener('input', scheduleSave);
$('contact-name').addEventListener('blur', () => { if (!busy && !editingContact && selectedId) flushEditor(); });
$('contact-phone').addEventListener('beforeinput', event => {
  if (event.data && /[^0-9+\s]/.test(event.data)) {
    event.preventDefault();
    validatePhone('Use digits, spaces, or a leading +94 prefix.');
  }
});
$('contact-phone').addEventListener('paste', event => {
  const input = $('contact-phone');
  if (input.readOnly || input.disabled) return;
  const text = event.clipboardData?.getData('text') || '';
  event.preventDefault();
  if (/[^0-9+\s]/.test(text)) {
    validatePhone('Paste a mobile number using digits, spaces, or a +94 prefix.');
    return;
  }
  input.setRangeText(text.replace(/\s/g, ''), input.selectionStart, input.selectionEnd, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
$('contact-phone').addEventListener('input', () => {
  // Fallback for autofill, drag/drop and input methods without cancellable beforeinput.
  const cleaned = window.phoneValidation.cleanPhone($('contact-phone').value);
  if (!/^\+?[0-9]*$/.test(cleaned)) {
    $('contact-phone').value = lastPhoneDigits;
    validatePhone('Use digits with an optional leading +94 prefix.');
    return;
  }
  if ($('contact-phone').value !== cleaned) $('contact-phone').value = cleaned;
  lastPhoneDigits = $('contact-phone').value;
  scheduleSave();
  validatePhone();
});
$('contact-phone').addEventListener('blur', () => { if (!busy) { validatePhone(); if (!editingContact && selectedId) flushEditor(); } });
$('message').addEventListener('input', () => { scheduleSave(); updateMessageCount(); });
$('message').addEventListener('blur', () => { if (!busy) flushEditor(); });
$('send-button').addEventListener('click', prepareSend);
$('confirm-dialog').addEventListener('close', () => { if ($('confirm-dialog').returnValue === 'send') { if (pendingBulk) sendBulkConfirmed(); else sendConfirmed(); } else pendingBulk = null; });
$('open-settings').addEventListener('click', openSettings);
$('setup-button').addEventListener('click', openSettings);
$('close-settings').addEventListener('click', () => $('settings-dialog').close());
$('all-history').addEventListener('click', async () => {
  if (!(await flushEditor())) return;
  $('compose-view').hidden = true; $('history-view').hidden = false; $('page-label').textContent = 'Message history'; renderHistory();
  window.dispatchEvent(new Event('workspace-navigation'));
  $('bulk-view').hidden = true;
});
let backupInProgress = false;
$('settings-form').addEventListener('submit', async event => {
  event.preventDefault(); $('save-settings').disabled = true;
  try {
    state.settings = await window.ekrain.saveSettings({ email: $('settings-email').value, apiKey: $('settings-key').value });
    $('settings-key').value = ''; $('settings-dialog').close(); updateSettings(); toast('Connection saved securely.');
  } catch (error) { $('settings-error').textContent = error.message; $('settings-error').hidden = false; }
  finally { $('save-settings').disabled = false; }
});
let closing = false;
window.addEventListener('beforeunload', event => {
  if (closing) return;
  if (busy) { event.preventDefault(); event.returnValue = ''; return; }
  if (JSON.stringify(currentInput()) !== savedSignature) {
    event.preventDefault(); event.returnValue = '';
    flushEditor().then(saved => { if (saved) { closing = true; window.close(); } else { toast('Finish editing a valid mobile number before closing so your changes can be saved.', true); } });
  }
});
async function initialize() {
  try { state = await window.ekrain.load(); savedSignature = JSON.stringify(currentInput()); updateSettings(); renderContacts(); renderHistory(); await updateMessageCount(); if (state.settings.error) toast(state.settings.error, true); }
  catch (error) { toast(`Unable to open workspace: ${error.message}`, true); }
}
initialize();

async function transfer(action) {
  if (busy || !(await flushEditor())) return;
  backupInProgress = true; setBusy(true);
  try { await action(); }
  catch (error) { toast(error.message, true); }
  finally { backupInProgress = false; setBusy(false); }
}
$('export-history').addEventListener('click', () => transfer(async () => {
  try {
    if (await window.ekrain.exportHistory({ password: $('backup-password').value, confirmPassword: $('backup-confirm').value })) toast('Encrypted CSV backup downloaded. Keep its password safe for restoring.');
  } finally { $('backup-password').value = ''; $('backup-confirm').value = ''; }
}));
$('import-history').addEventListener('click', () => transfer(async () => {
  let result;
  try { result = await window.ekrain.importHistory({ password: $('backup-password').value }); }
  finally { $('backup-password').value = ''; $('backup-confirm').value = ''; }
  if (!result) return;
  state = await window.ekrain.load(); selectedId = null; bulkSelection.clear();
  $('contact-name').value = ''; $('contact-phone').value = ''; $('message').value = '';
  lastPhoneDigits = ''; savedSignature = JSON.stringify(currentInput());
  $('search').value = ''; $('history-search').value = ''; $('history-filter').value = 'all';
  $('contact-error').hidden = true;
  updateSettings(); renderHistory(); await updateMessageCount();
  toast(`Restored ${result.contacts} contacts and ${result.messages} messages.`);
}));
for (const [id, template] of [['export-contacts', false], ['template-contacts', true]]) {
  $(id).addEventListener('click', () => transfer(async () => {
    if (await window.ekrain.exportContacts({ format: $('contacts-format').value, template })) toast('Contact file downloaded. Edit name and phone columns, then upload it here.');
  }));
}
$('import-contacts').addEventListener('click', () => transfer(async () => {
  const result = await window.ekrain.importContacts();
  if (!result) return;
  state = await window.ekrain.load();
  const contact = state.contacts.find(c => c.id === selectedId);
  if (contact) { $('contact-name').value = contact.name; savedSignature = JSON.stringify(currentInput()); }
  renderHistory(); toast(`Added ${result.added} contacts and updated ${result.updated} names.`);
}));
const bulkSelection = new Set();
let pendingBulk = null;
function matchingBulkContacts() { return state.contacts.filter(c => searchMatches(c, $('bulk-search').value.trim().toLowerCase())); }
function visibleBulkContacts() { return matchingBulkContacts().slice(0, 6); }
function renderBulkSelection() {
  $('bulk-selected').replaceChildren();
  for (const contact of state.contacts.filter(c => bulkSelection.has(c.id))) {
    const chip = create('span', 'recipient-chip');
    const description = `${contact.name || 'Unnamed'} · ${formatPhone(contact.phone)}`;
    const remove = create('button', 'remove-recipient', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${description}`);
    remove.disabled = busy;
    remove.addEventListener('click', () => {
      if (busy) return;
      bulkSelection.delete(contact.id);
      renderBulkContacts();
    });
    chip.append(create('span', '', description), remove);
    $('bulk-selected').append(chip);
  }
  if (!bulkSelection.size) $('bulk-selected').append(create('span', 'selection-empty', 'No recipients selected yet.'));
}
function renderBulkContacts() {
  $('bulk-contacts').replaceChildren();
  for (const contact of visibleBulkContacts()) {
    const label = create('label', 'bulk-contact');
    const check = create('input'); check.type = 'checkbox'; check.checked = bulkSelection.has(contact.id); check.disabled = busy;
    check.addEventListener('change', () => { if (check.checked) bulkSelection.add(contact.id); else bulkSelection.delete(contact.id); renderBulkSelection(); updateBulkCount(); });
    label.append(check, create('span', '', `${contact.name || 'Unnamed'} · ${formatPhone(contact.phone)}`));
    $('bulk-contacts').append(label);
  }
  if (!$('bulk-contacts').children.length) $('bulk-contacts').append(create('p', '', 'No contacts found. Add or upload contacts first.'));
  const count = matchingBulkContacts().length;
  $('bulk-results-hint').textContent = count > 6 ? `Showing 6 of ${count} contacts. Search by name or number to find others.` : `${count} matching ${count === 1 ? 'contact' : 'contacts'}. Search by name or number.`;
  renderBulkSelection();
  updateBulkCount();
}
async function updateBulkCount() {
  $('bulk-count').textContent = `${bulkSelection.size} selected`;
  $('bulk-send').disabled = busy || !bulkSelection.size || !$('bulk-message').value.trim();
  const text = $('bulk-message').value;
  const stats = await window.ekrain.messageInfo(text);
  if (text === $('bulk-message').value) $('bulk-meta').textContent = `${stats.characters} characters · ${stats.parts} SMS parts per recipient · ${stats.parts * bulkSelection.size} total estimated parts. SMS charges apply.`;
}
$('open-bulk').addEventListener('click', async () => {
  if (busy || !(await flushEditor())) return;
  $('compose-view').hidden = true; $('history-view').hidden = true; $('bulk-view').hidden = false;
  window.dispatchEvent(new Event('workspace-navigation'));
  $('page-label').textContent = 'Bulk SMS'; renderBulkContacts();
});
$('bulk-search').addEventListener('input', renderBulkContacts);
$('bulk-select').addEventListener('click', () => { visibleBulkContacts().forEach(c => bulkSelection.add(c.id)); renderBulkContacts(); });
$('bulk-clear').addEventListener('click', () => { bulkSelection.clear(); renderBulkContacts(); });
$('bulk-message').addEventListener('input', updateBulkCount);
$('bulk-send').addEventListener('click', async () => {
  if (busy || !bulkSelection.size || !$('bulk-message').value.trim()) return;
  if (!state.settings.configured) { openSettings(); return; }
  pendingBulk = { contactIds: [...bulkSelection], text: $('bulk-message').value };
  const stats = await window.ekrain.messageInfo(pendingBulk.text);
  $('confirm-recipient').textContent = `Send to ${pendingBulk.contactIds.length} contacts: ` + state.contacts.filter(c => bulkSelection.has(c.id)).map(c => `${c.name || 'Unnamed'} (${c.phone})`).join(', ');
  $('confirm-message').textContent = pendingBulk.text;
  $('confirm-meta').textContent = `${stats.parts * pendingBulk.contactIds.length} estimated SMS parts. SMS charges apply. Each recipient receives a separate message. Accepted does not confirm phone delivery.`;
  $('confirm-dialog').returnValue = ''; $('confirm-dialog').showModal();
});
function showBulkProgress(result) {
  $('bulk-progress').textContent = `${result.completed} of ${result.total} processed · ${result.accepted} accepted · ${result.failed} failed · ${result.unknown} unconfirmed` + (result.remaining !== undefined ? ` · ${result.remaining} not sent. Check your account dashboard before resending unconfirmed messages.` : '');
}
window.ekrain.onBulkProgress(showBulkProgress);
function updateSidebarNavigation() {
  const active = $('settings-dialog').open ? 'open-settings'
    : !$('admin-view').hidden ? 'open-admin'
      : !$('bulk-view').hidden ? 'open-bulk'
        : !$('history-view').hidden ? 'all-history' : null;
  for (const id of ['all-history', 'open-bulk', 'open-admin', 'open-settings']) {
    if (id === active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
}
const navigationObserver = new MutationObserver(updateSidebarNavigation);
for (const id of ['admin-view', 'bulk-view', 'history-view', 'settings-dialog']) {
  navigationObserver.observe($(id), { attributes: true, attributeFilter: ['hidden', 'open'] });
}
updateSidebarNavigation();
$('bulk-stop').addEventListener('click', async () => {
  $('bulk-stop').disabled = true;
  try { await window.ekrain.stopBulk(); } catch (error) { toast(error.message, true); }
});
async function sendBulkConfirmed() {
  if (busy || !pendingBulk) return;
  const input = pendingBulk; pendingBulk = null;
  setBusy(true); $('bulk-stop').hidden = false; $('bulk-stop').disabled = false;
  $('bulk-progress').textContent = 'Sending…';
  try { showBulkProgress(await window.ekrain.sendBulk(input)); }
  catch (error) { $('bulk-progress').textContent = `Sending stopped: ${error.message} Review history before sending again.`; }
  finally {
    try { state = await window.ekrain.load(); renderHistory(); } catch (error) { toast(error.message, true); }
    bulkSelection.clear(); $('bulk-stop').hidden = true; setBusy(false); renderBulkContacts();
  }
}
