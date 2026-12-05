const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('trenchdeskDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  onOpenSetup: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('trenchdesk:open-setup', handler);
    return () => ipcRenderer.removeListener('trenchdesk:open-setup', handler);
  },
});
