'use strict';
const { app, BrowserWindow, ipcMain, safeStorage, dialog, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./store');
const { sendSms } = require('./gateway');
const { messageInfo } = require('./domain');
const { encryptBackup, decryptBackup, validatePassword, parseBackup, MAX_BACKUP_BYTES } = require('./backup');
const { readContacts, writeContacts } = require('./contacts');
const { randomUUID } = require('node:crypto');
const { AdminVault } = require('./admin-vault');

if (!app.isPackaged && process.env.EKRAIN_TEST_DATA) app.setPath('userData', process.env.EKRAIN_TEST_DATA);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
let win, store, vault;
let adminOperation = false;
function lockAdmin() {
  vault?.lock();
  if (win && !win.isDestroyed()) win.webContents.send('admin:locked');
}
let sending = false;
let backingUp = false;
function requireWorkspaceIdle() {
  if (backingUp) throw new Error('Please wait for the backup operation to finish.');
}
const credentialsPath = () => path.join(app.getPath('userData'), 'credentials.json');
function readCredentials() {
  if (!fs.existsSync(credentialsPath())) return { email: 'ekrainglobal@gmail.com', apiKey: '' };
  const saved = JSON.parse(fs.readFileSync(credentialsPath(), 'utf8'));
  return { email: saved.email, apiKey: safeStorage.decryptString(Buffer.from(saved.encryptedKey, 'base64')) };
}
function settingsSummary() {
  try { const credentials = readCredentials(); return { email: credentials.email, configured: !!credentials.apiKey, encryptionAvailable: safeStorage.isEncryptionAvailable() }; }
  catch { return { email: 'ekrainglobal@gmail.com', configured: false, encryptionAvailable: safeStorage.isEncryptionAvailable(), error: 'The stored API key could not be unlocked. Enter it again in settings.' }; }
}
function register(channel, handler) {
  ipcMain.handle(channel, async (event, value) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return { ok: false, error: 'Unauthorized request.' };
    try { return { ok: true, value: await handler(value) }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
}
function createWindow() {
  win = new BrowserWindow({ width: 1210, height: 840, minWidth: 900, minHeight: 650, title: 'Ekrain SMS service', backgroundColor: '#f5f7fb', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  win.on('blur', lockAdmin);
  win.webContents.on('did-start-loading', lockAdmin);
  win.on('close', event => {
    if (backingUp) { event.preventDefault(); return; }
    if (sending) { event.preventDefault(); dialog.showMessageBoxSync(win, { type: 'info', message: 'Please wait for sending to finish.', detail: 'Each request takes up to 30 seconds. You can stop a bulk send after its current request.' }); }
  });
  win.on('closed', () => { vault?.lock(); win = null; });
  win.loadFile(path.join(__dirname, 'renderer/index.html'));
}

if (gotLock) app.whenReady().then(() => {
  app.setAboutPanelOptions({ applicationName: 'Ekrain SMS service' });
  try { store = new Store(app.getPath('userData')); }
  catch (error) { dialog.showErrorBox('Unable to open your SMS history', `${error.message}\nYour saved files have not been overwritten.\n${app.getPath('userData')}`); app.quit(); return; }
  vault = new AdminVault(app.getPath('userData'), safeStorage);
  const adminHandler = handler => async input => {
    if (adminOperation) throw new Error('Please wait for the current admin operation.');
    adminOperation = true;
    try { return await handler(input); } finally { adminOperation = false; }
  };
  register('admin:status', () => vault.status());
  register('admin:lock', () => { lockAdmin(); });
  register('admin:setup-request', adminHandler(async input => {
    requireWorkspaceIdle();
    if (sending) throw new Error('Wait for SMS sending to finish.');
    const credentials = readCredentials();
    if (!credentials.apiKey) throw new Error('Configure your SMS account in Settings before requesting an OTP.');
    sending = true;
    try { return await vault.requestSetup(input, message => sendSms(credentials, message)); }
    finally { sending = false; }
  }));
  register('admin:setup-verify', adminHandler(input => vault.verifySetup(input?.code)));
  register('admin:login', adminHandler(input => vault.login(input?.password)));
  register('admin:list', adminHandler(() => vault.list()));
  register('admin:change-password', adminHandler(input => vault.changePassword(input)));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ label: 'Ekrain SMS service', submenu: [{ label: 'About Ekrain SMS service', role: 'about' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] }
  ]));
  register('workspace:load', () => ({ ...store.snapshot(), settings: settingsSummary() }));
  register('contact:save', input => { requireWorkspaceIdle(); return store.saveContact(input); });
  register('draft:save', input => { requireWorkspaceIdle(); return store.saveDraft(input.id, input.text); });
  register('message:info', text => messageInfo(String(text)));
  register('settings:save', input => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Operating system encryption is unavailable. Your API key was not saved.');
    const email = String(input.email ?? '').trim();
    if (!/^[^\s@:]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid account email.');
    const key = String(input.apiKey ?? '').trim() || readCredentials().apiKey;
    if (!key || key.length > 512) throw new Error('Enter your API key.');
    const temporary = credentialsPath() + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify({ email, encryptedKey: safeStorage.encryptString(key).toString('base64') }), { mode: 0o600 });
    fs.renameSync(temporary, credentialsPath());
    return settingsSummary();
  });
  register('message:send', async input => {
    requireWorkspaceIdle();
    if (sending) throw new Error('An SMS is already being sent. Please wait.');
    const credentials = readCredentials();
    if (!credentials.apiKey) throw new Error('Add your API key in settings before sending.');
    sending = true;
    try {
      const message = store.beginMessage(input.contactId, input.text);
      const result = await sendSms(credentials, message);
      try { return store.finishMessage(message.id, result); }
      catch { throw new Error('The request completed, but its result could not be saved. Check your account dashboard before sending again.'); }
    } finally { sending = false; }
  });
  register('history:export', async input => {
    requireWorkspaceIdle();
    if (sending) throw new Error('Wait for the message to finish before downloading a backup.');
    validatePassword(input?.password);
    if (input.password !== input.confirmPassword) throw new Error('The backup passwords do not match.');
    vault.requireConfigured();
    backingUp = true;
    let temporary;
    try {
      const result = await dialog.showSaveDialog(win, { title: 'Download encrypted backup', defaultPath: `Ekrain-backup-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'Encrypted SMS backup', extensions: ['csv'] }] });
      if (result.canceled) return false;
      const encrypted = await encryptBackup(store.snapshot(), input.password);
      temporary = `${result.filePath}.${randomUUID()}.tmp`;
      fs.writeFileSync(temporary, encrypted, { mode: 0o600, flag: 'wx' });
      const recordId = vault.record(result.filePath, encrypted, input.password);
      try { fs.renameSync(temporary, result.filePath); }
      catch (error) { vault.removeRecord(recordId); throw error; }
      return true;
    } finally {
      if (temporary && fs.existsSync(temporary)) fs.unlinkSync(temporary);
      backingUp = false;
    }
  });
  register('history:import', async input => {
    requireWorkspaceIdle();
    if (sending) throw new Error('Wait for the message to finish before restoring a backup.');
    backingUp = true;
    try {
      const result = await dialog.showOpenDialog(win, { title: 'Restore backup', properties: ['openFile'], filters: [{ name: 'SMS backup', extensions: ['json', 'csv'] }] });
      if (result.canceled || !result.filePaths.length) return false;
      const file = result.filePaths[0];
      if (fs.statSync(file).size > MAX_BACKUP_BYTES) throw new Error('The backup is too large. The limit is 50 MB.');
      const text = fs.readFileSync(file, 'utf8');
      const restored = text.startsWith('format,version,salt,iv,tag,payload')
        ? await decryptBackup(text, input?.password)
        : parseBackup(text);
      const current = store.snapshot();
      const confirmation = await dialog.showMessageBox(win, {
        type: 'warning', title: 'Replace contacts and history?', message: `Restore ${restored.contacts.length} contacts and ${restored.messages.length} message records?`,
        detail: `This replaces the current ${current.contacts.length} contacts and ${current.messages.length} message records, including drafts. Download a backup first if you want to keep them. Original timestamps are preserved. No SMS will be sent. Account settings stay unchanged.`,
        buttons: ['Cancel', 'Restore backup'], defaultId: 0, cancelId: 0, noLink: true
      });
      if (confirmation.response !== 1) return false;
      if (text.startsWith('format,version,salt,iv,tag,payload') && vault.status().configured) vault.record(file, text, input.password);
      store.restore(restored);
      return { contacts: restored.contacts.length, messages: restored.messages.length };
    } finally { backingUp = false; }
  });
  let stopBulk = false;
  register('bulk:stop', () => { stopBulk = true; });
  register('bulk:send', async input => {
    requireWorkspaceIdle();
    if (sending) throw new Error('Sending is already in progress.');
    const ids = input?.contactIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 10000 || new Set(ids).size !== ids.length || ids.some(id => !store.data.contacts.some(c => c.id === id))) throw new Error('Select between 1 and 10,000 distinct saved contacts.');
    if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 2000) throw new Error('Enter a message between 1 and 2,000 characters.');
    const credentials = readCredentials();
    if (!credentials.apiKey) throw new Error('Add your API key in settings before sending.');
    sending = true; stopBulk = false;
    const counts = { accepted: 0, failed: 0, unknown: 0, total: ids.length, completed: 0 };
    try {
      for (const id of ids) {
        if (stopBulk) break;
        const message = store.beginMessage(id, input.text);
        const result = await sendSms(credentials, message);
        store.finishMessage(message.id, result);
        counts[result.status]++; counts.completed++;
        win?.webContents.send('bulk:progress', counts);
      }
      return { ...counts, remaining: counts.total - counts.completed };
    } finally { sending = false; }
  });
  register('contacts:export', async input => {
    requireWorkspaceIdle();
    const format = input?.format;
    if (!['csv', 'xlsx'].includes(format)) throw new Error('Choose CSV or Excel.');
    backingUp = true;
    let temporary;
    try {
      const result = await dialog.showSaveDialog(win, { title: 'Download names and phone numbers', defaultPath: `Ekrain-contacts.${format}`, filters: [{ name: 'Contacts', extensions: [format] }] });
      if (result.canceled) return false;
      const data = await writeContacts(input.template ? [] : store.snapshot().contacts, format);
      temporary = `${result.filePath}.${randomUUID()}.tmp`;
      fs.writeFileSync(temporary, data, { mode: 0o600, flag: 'wx' }); fs.renameSync(temporary, result.filePath);
      return true;
    } finally { if (temporary && fs.existsSync(temporary)) fs.unlinkSync(temporary); backingUp = false; }
  });
  register('contacts:import', async () => {
    requireWorkspaceIdle();
    if (sending) throw new Error('Wait for sending to finish before importing contacts.');
    backingUp = true;
    try {
      const result = await dialog.showOpenDialog(win, { title: 'Upload contacts', properties: ['openFile'], filters: [{ name: 'CSV or Excel contacts', extensions: ['csv', 'xlsx'] }] });
      if (result.canceled || !result.filePaths.length) return false;
      const file = result.filePaths[0];
      if (fs.statSync(file).size > 10 * 1024 * 1024) throw new Error('Contact files must be 10 MB or smaller.');
      const contacts = await readContacts(fs.readFileSync(file), path.extname(file).slice(1).toLowerCase());
      const updated = contacts.filter(c => store.data.contacts.some(existing => existing.phone === c.phone)).length;
      const answer = await dialog.showMessageBox(win, { type: 'question', title: 'Import contacts?', message: `Add ${contacts.length - updated} contacts and update ${updated} existing names?`, detail: 'Contacts are matched by phone number. Existing drafts and message history are preserved. No SMS will be sent.', buttons: ['Cancel', 'Import contacts'], defaultId: 0, cancelId: 0 });
      return answer.response === 1 ? store.importContacts(contacts) : false;
    } finally { backingUp = false; }
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } else if (app.isReady()) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
