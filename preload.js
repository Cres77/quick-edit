// Gives the page one capability: saving a file through the system Save dialog.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('quickEditNative', {
  save: (filename, bytes) => ipcRenderer.invoke('qe:save', filename, bytes),
  platform: process.platform
});
