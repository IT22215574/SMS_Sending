'use strict';
const { app, BrowserWindow, ipcMain, safeStorage, dialog, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./store');
const { sendSms } = require('./gateway');
const { messageInfo } = require('./domain');

if (!app.isPackaged && process.env.EKRAIN_TEST_DATA) app.setPath('userData', process.env.EKRAIN_TEST_DATA);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
let win, store;
let sending = false;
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
  win.on('close', event => {
    if (sending) { event.preventDefault(); dialog.showMessageBoxSync(win, { type: 'info', message: 'Please wait for the SMS request to finish.', detail: 'This takes up to 30 seconds. Its result will be saved to history.' }); }
  });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'renderer/index.html'));
}

if (gotLock) app.whenReady().then(() => {
  app.setAboutPanelOptions({ applicationName: 'Ekrain SMS service' });
  try { store = new Store(app.getPath('userData')); }
  catch (error) { dialog.showErrorBox('Unable to open your SMS history', `${error.message}\nYour saved files have not been overwritten.\n${app.getPath('userData')}`); app.quit(); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ label: 'Ekrain SMS service', submenu: [{ label: 'About Ekrain SMS service', role: 'about' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] }
  ]));
  register('workspace:load', () => ({ ...store.snapshot(), settings: settingsSummary() }));
  register('contact:save', input => store.saveContact(input));
  register('draft:save', input => store.saveDraft(input.id, input.text));
  register('message:info', text => messageInfo(String(text)));
  register('settings:save', input => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Operating system encryption is unavailable. Your API key was not saved.');
    const email = String(input.email ?? '').trim();
    if (!/^[^\s@:]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid QuickSend account email.');
    const key = String(input.apiKey ?? '').trim() || readCredentials().apiKey;
    if (!key || key.length > 512) throw new Error('Enter your QuickSend API key.');
    const temporary = credentialsPath() + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify({ email, encryptedKey: safeStorage.encryptString(key).toString('base64') }), { mode: 0o600 });
    fs.renameSync(temporary, credentialsPath());
    return settingsSummary();
  });
  register('message:send', async input => {
    if (sending) throw new Error('An SMS is already being sent. Please wait.');
    const credentials = readCredentials();
    if (!credentials.apiKey) throw new Error('Add your QuickSend API key in settings before sending.');
    sending = true;
    try {
      const message = store.beginMessage(input.contactId, input.text);
      const result = await sendSms(credentials, message);
      try { return store.finishMessage(message.id, result); }
      catch { throw new Error('The request completed, but its result could not be saved. Check QuickSend before sending again.'); }
    } finally { sending = false; }
  });
  register('history:export', async () => {
    const result = await dialog.showSaveDialog(win, { title: 'Export contacts and message history', defaultPath: `Ekrain-backup-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON backup', extensions: ['json'] }] });
    if (result.canceled) return false;
    fs.writeFileSync(result.filePath, JSON.stringify(store.snapshot(), null, 2), { mode: 0o600 });
    return true;
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } else if (app.isReady()) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
