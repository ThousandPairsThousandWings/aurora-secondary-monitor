'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const handler = (_event, payload) => {
    try { callback(payload); } catch (error) { console.error(error); }
  };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('monitor', {
  platform: process.platform,
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  getMetrics: () => ipcRenderer.invoke('metrics:get'),
  getDisplays: () => ipcRenderer.invoke('displays:list'),
  getAutostartStatus: () => ipcRenderer.invoke('autostart:status'),
  useDefaultSetup: (displayId) => ipcRenderer.invoke('setup:use-default', displayId),
  openSetupSettings: (displayId) => ipcRenderer.invoke('setup:open-settings', displayId),
  restartSetup: () => ipcRenderer.invoke('setup:restart'),
  closeWelcome: () => ipcRenderer.invoke('window:close-welcome'),
  getSystem: () => ipcRenderer.invoke('system:patch'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  resetConfig: () => ipcRenderer.invoke('config:reset'),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  importConfig: () => ipcRenderer.invoke('config:import'),
  getExtensions: () => ipcRenderer.invoke('extensions:list'),
  importExtension: () => ipcRenderer.invoke('extensions:import'),
  removeExtension: (id) => ipcRenderer.invoke('extensions:remove', id),
  openExtensions: () => ipcRenderer.invoke('extensions:open-folder'),
  openExtensionExamples: () => ipcRenderer.invoke('extensions:open-examples'),
  pickBackground: () => ipcRenderer.invoke('background:pick'),
  openSettings: () => ipcRenderer.invoke('dashboard:open-settings'),
  contextMenu: () => ipcRenderer.invoke('dashboard:context-menu'),
  hideDashboard: () => ipcRenderer.invoke('dashboard:hide'),
  showDashboard: () => ipcRenderer.invoke('dashboard:show'),
  toggleFullscreen: () => ipcRenderer.invoke('dashboard:toggle-fullscreen'),
  controlMedia: (action) => ipcRenderer.invoke('media:control', action),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  closeSettings: () => ipcRenderer.invoke('window:close-settings'),
  quit: () => ipcRenderer.invoke('app:quit'),
  openUserData: () => ipcRenderer.invoke('app:open-userdata'),
  onMetrics: (callback) => subscribe('metrics:data', callback),
  onMedia: (callback) => subscribe('media:data', callback),
  onConfig: (callback) => subscribe('config:changed', callback),
  onExtensions: (callback) => subscribe('extensions:changed', callback),
  onDisplays: (callback) => subscribe('displays:changed', callback),
  onDisplayState: (callback) => subscribe('display:state', callback)
});
