const { contextBridge, ipcRenderer } = require('electron');
const invoke = async (channel, input) => {
  const result = await ipcRenderer.invoke(channel, input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
contextBridge.exposeInMainWorld('ekrain', {
  load: () => invoke('workspace:load'),
  saveContact: input => invoke('contact:save', input),
  saveDraft: input => invoke('draft:save', input),
  messageInfo: text => invoke('message:info', text),
  saveSettings: input => invoke('settings:save', input),
  send: input => invoke('message:send', input),
  sendBulk: input => invoke('bulk:send', input),
  stopBulk: () => invoke('bulk:stop'),
  onBulkProgress: callback => { ipcRenderer.on('bulk:progress', (_event, value) => callback(value)); },
  exportContacts: input => invoke('contacts:export', input),
  importContacts: () => invoke('contacts:import'),
  exportHistory: input => invoke('history:export', input),
  importHistory: input => invoke('history:import', input)
});
