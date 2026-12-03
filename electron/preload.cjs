const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('clearlist', {
  platform: process.platform,
  usage: {
    ...Object.fromEntries(
      ['query', 'status', 'configure', 'import', 'sync', 'applications'].map((method) => [
        method,
        (...args) => ipcRenderer.invoke(`usage:${method}`, ...args),
      ]),
    ),
    ...(process.platform === 'darwin'
      ? { permission: (kind) => ipcRenderer.invoke('usage:permission', kind) }
      : {}),
  },
  sync: Object.fromEntries(
    [
      'status',
      'discover',
      'pair',
      'now',
      'disconnect',
      'ensureTasks',
      'setEndpoint',
      'enableHub',
      'invite',
      'revoke',
    ].map((method) => [method, (...args) => ipcRenderer.invoke(`sync:${method}`, ...args)]),
  ),
  pickText: () => ipcRenderer.invoke('text:pick'),
  importFudan: () => ipcRenderer.invoke('fudan:import'),
  exportText: (name, data) => ipcRenderer.invoke('text:export', name, data),
  setTheme: (theme, surface) => ipcRenderer.invoke('theme:set', theme, surface),
  systemPalette: () => ipcRenderer.invoke('theme:palette'),
  patch: (delta) => ipcRenderer.invoke('store:patch', delta),
  onState: (callback) => ipcRenderer.on('store:changed', (_event, snapshot) => callback(snapshot)),
  apiInfo: () => ipcRenderer.invoke('api:info'),
  load: () => ipcRenderer.invoke('store:load'),
  exportData: (state) => ipcRenderer.invoke('data:export', state),
  importData: () => ipcRenderer.invoke('data:import'),
  restoreData: () => ipcRenderer.invoke('data:restore'),
  onBeforeClose: (callback) => ipcRenderer.on('window:before-close', () => callback()),
  readyToClose: (success) => ipcRenderer.send('window:ready-close', success),
});
ipcRenderer.on('app:open-settings', () => window.dispatchEvent(new Event('clearlist:settings')));
ipcRenderer.on('theme:palette-changed', () =>
  window.dispatchEvent(new Event('dayweave:system-palette')),
);
