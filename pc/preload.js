'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aldenPC', {
  getServerUrl: () => ipcRenderer.invoke('alden-pc:get-server'),
  retry: () => ipcRenderer.invoke('alden-pc:retry'),
  setServerUrl: (url) => ipcRenderer.invoke('alden-pc:set-server', url),
  resetServerUrl: () => ipcRenderer.invoke('alden-pc:reset-server'),
});
