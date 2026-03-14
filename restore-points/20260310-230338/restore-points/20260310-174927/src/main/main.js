const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const path = require('path');

const isDev = process.env.NODE_ENV === 'development' || process.argv.some(arg => arg === '--dev');
let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
    },
  });

  const startUrl = isDev
    ? 'http://localhost:3000'
    : `file://${path.join(__dirname, '../../build/index.html')}`;

  mainWindow.loadURL(startUrl);

  if (isDev) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

// IPC Handlers
ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});

ipcMain.handle('get-app-path', () => {
  return app.getAppPath();
});

// Abrir ventana standalone de pendientes
const { createStandalonePendientesWindow } = require('./standalonePendientes');
ipcMain.on('open-standalone-pendientes', () => {
  createStandalonePendientesWindow();
});

// Menu
const createMenu = () => {
  const template = [
    {
      label: 'Archivo',
      submenu: [
        { label: 'Salir', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { label: 'Deshacer', accelerator: 'CmdOrCtrl+Z', selector: 'undo:' },
        { label: 'Rehacer', accelerator: 'Shift+CmdOrCtrl+Z', selector: 'redo:' },
        { type: 'separator' },
        { label: 'Cortar', accelerator: 'CmdOrCtrl+X', selector: 'cut:' },
        { label: 'Copiar', accelerator: 'CmdOrCtrl+C', selector: 'copy:' },
        { label: 'Pegar', accelerator: 'CmdOrCtrl+V', selector: 'paste:' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Recarga', accelerator: 'CmdOrCtrl+R', click: () => mainWindow.reload() },
        {
          label: 'DevTools',
          accelerator: 'Alt+CmdOrCtrl+I',
          click: () => mainWindow.webContents.toggleDevTools(),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
};

app.on('ready', createMenu);
