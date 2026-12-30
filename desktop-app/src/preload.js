const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('abber', {
  start: () => ipcRenderer.invoke('rec:start'),
  stop: () => ipcRenderer.invoke('rec:stop'),
  cancel: () => ipcRenderer.invoke('rec:cancel'),
  copy: (text) => ipcRenderer.invoke('app:copy', text),
  getState: () => ipcRenderer.invoke('app:state'),
  saveSettings: (patch) => ipcRenderer.invoke('app:save-settings', patch),
  downloadModel: () => ipcRenderer.invoke('app:download-model'),
  quit: () => ipcRenderer.invoke('win:quit'),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  hide: () => ipcRenderer.invoke('win:hide'),
  history: () => ipcRenderer.invoke('app:history'),
  historyClear: () => ipcRenderer.invoke('app:history-clear'),
  historyDelete: (id) => ipcRenderer.invoke('app:history-delete', id),
  historyExport: () => ipcRenderer.invoke('app:history-export'),
  translateClipboard: () => ipcRenderer.invoke('app:translate-clipboard'),
  onEvent: (cb) => ipcRenderer.on('ui:event', (_e, payload) => cb(payload))
});
