const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getAppPath: () => ipcRenderer.invoke('get-app-path'),
  openStandalonePendientes: () => ipcRenderer.send('open-standalone-pendientes'),
});

// Global keyboard listener for QR scanner
contextBridge.exposeInMainWorld('qrScanner', {
  onQRCodeDetected: (callback) => {
    ipcRenderer.on('qr-scanned', (event, data) => {
      callback(data);
    });
  },
});
