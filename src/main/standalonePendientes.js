const { app, BrowserWindow } = require('electron');
const path = require('path');

function createStandalonePendientesWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 900,
    minWidth: 600,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
    },
  });

  const isDev = process.env.NODE_ENV === 'development' || process.argv.some(arg => arg === '--dev');
  const startUrl = isDev
    ? 'http://localhost:3000/standalone-pendientes'
    : `file://${path.join(__dirname, '../../build/index.html')}?standalone-pendientes`;

  win.loadURL(startUrl);
}

module.exports = { createStandalonePendientesWindow };
