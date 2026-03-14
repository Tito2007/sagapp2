const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getAppPath: () => ipcRenderer.invoke('get-app-path'),
  openStandalonePendientes: () => ipcRenderer.send('open-standalone-pendientes'),
  esp32: {
    listPorts: () => ipcRenderer.invoke('esp32-list-ports'),
    getState: () => ipcRenderer.invoke('esp32-get-state'),
    connect: (config) => ipcRenderer.invoke('esp32-connect', config),
    disconnect: () => ipcRenderer.invoke('esp32-disconnect'),
    sendLine: (line) => ipcRenderer.invoke('esp32-send-line', { line }),
    onData: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('esp32:data', handler);
      return () => ipcRenderer.removeListener('esp32:data', handler);
    },
    onState: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('esp32:state', handler);
      return () => ipcRenderer.removeListener('esp32:state', handler);
    },
    onError: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('esp32:error', handler);
      return () => ipcRenderer.removeListener('esp32:error', handler);
    },
  },
});

// Global keyboard listener for QR scanner
contextBridge.exposeInMainWorld('qrScanner', {
  onQRCodeDetected: (callback) => {
    ipcRenderer.on('qr-scanned', (event, data) => {
      callback(data);
    });
  },
});
