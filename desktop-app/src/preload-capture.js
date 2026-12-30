const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('capture', {
  onStart: (cb) => ipcRenderer.on('capture:start', () => cb()),
  onStop: (cb) => ipcRenderer.on('capture:stop', () => cb()),
  send: (payload) => ipcRenderer.send('capture:result', payload),
  error: (message) => ipcRenderer.send('capture:error', message)
});
