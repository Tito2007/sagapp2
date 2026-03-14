const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const path = require('path');

let SerialPort = null;
try {
  SerialPort = require('serialport').SerialPort;
} catch (_e) {
  console.warn('[main] serialport no disponible — funciones ESP32 deshabilitadas.');
}

const isDev = process.env.NODE_ENV === 'development' || process.argv.some((arg) => arg === '--dev');
let mainWindow;
let esp32Port = null;
let esp32ReadBuffer = '';
const esp32State = {
  connected: false,
  path: null,
  baudRate: 115200,
  lastMessageAt: null,
  lastError: null,
};

function emitEsp32(event, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(`esp32:${event}`, payload);
  }
}

function updateEsp32State(partial) {
  Object.assign(esp32State, partial);
  emitEsp32('state', { ...esp32State });
}

function handleEsp32Line(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) {
    return;
  }

  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    parsed = null;
  }

  updateEsp32State({ lastMessageAt: new Date().toISOString() });
  emitEsp32('data', {
    raw: trimmed,
    parsed,
    timestamp: new Date().toISOString(),
  });
}

function attachEsp32Listeners(port) {
  port.on('data', (chunk) => {
    esp32ReadBuffer += chunk.toString('utf8');

    let endOfLine = esp32ReadBuffer.indexOf('\n');
    while (endOfLine >= 0) {
      const line = esp32ReadBuffer.slice(0, endOfLine);
      esp32ReadBuffer = esp32ReadBuffer.slice(endOfLine + 1);
      handleEsp32Line(line);
      endOfLine = esp32ReadBuffer.indexOf('\n');
    }
  });

  port.on('error', (error) => {
    updateEsp32State({
      connected: false,
      lastError: error.message,
    });
    emitEsp32('error', {
      message: error.message,
      timestamp: new Date().toISOString(),
    });
  });

  port.on('close', () => {
    esp32Port = null;
    esp32ReadBuffer = '';
    updateEsp32State({
      connected: false,
      path: null,
    });
  });
}

async function closeEsp32Port() {
  if (!esp32Port) {
    return;
  }

  await new Promise((resolve) => {
    esp32Port.close(() => {
      resolve();
    });
  });

  esp32Port = null;
  esp32ReadBuffer = '';
  updateEsp32State({
    connected: false,
    path: null,
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 320,
    minHeight: 480,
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

// IPC Handlers
ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});

ipcMain.handle('get-app-path', () => {
  return app.getAppPath();
});

ipcMain.handle('esp32-list-ports', async () => {
  if (!SerialPort) return [];
  const ports = await SerialPort.list();
  return ports
    .filter((port) => port.path)
    .map((port) => ({
      path: port.path,
      manufacturer: port.manufacturer || '',
      serialNumber: port.serialNumber || '',
      vendorId: port.vendorId || '',
      productId: port.productId || '',
      friendlyName: [port.manufacturer, port.path].filter(Boolean).join(' - '),
    }));
});

ipcMain.handle('esp32-get-state', () => {
  return { ...esp32State };
});

ipcMain.handle('esp32-connect', async (_event, payload = {}) => {
  if (!SerialPort) throw new Error('serialport no instalado.');
  const portPath = payload.path;
  const baudRate = Number(payload.baudRate) || 115200;

  if (!portPath) {
    throw new Error('No se especifico puerto serial para ESP32.');
  }

  if (esp32Port && esp32Port.path === portPath && esp32Port.isOpen) {
    return { ...esp32State };
  }

  await closeEsp32Port();

  const port = new SerialPort({
    path: portPath,
    baudRate,
    autoOpen: false,
  });

  attachEsp32Listeners(port);

  await new Promise((resolve, reject) => {
    port.open((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

  esp32Port = port;
  updateEsp32State({
    connected: true,
    path: portPath,
    baudRate,
    lastError: null,
  });

  return { ...esp32State };
});

ipcMain.handle('esp32-disconnect', async () => {
  await closeEsp32Port();
  return { ...esp32State };
});

ipcMain.handle('esp32-send-line', async (_event, payload = {}) => {
  if (!esp32Port || !esp32Port.isOpen) {
    throw new Error('ESP32 no esta conectado.');
  }

  const line = String(payload.line || '').trim();
  if (!line) {
    return { ok: true };
  }

  await new Promise((resolve, reject) => {
    esp32Port.write(`${line}\n`, (error) => {
      if (error) {
        reject(error);
        return;
      }

      esp32Port.drain((drainError) => {
        if (drainError) {
          reject(drainError);
          return;
        }
        resolve();
      });
    });
  });

  return { ok: true };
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
      submenu: [{ label: 'Salir', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }],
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

app.on('ready', () => {
  createWindow();
  createMenu();
});

app.on('window-all-closed', () => {
  closeEsp32Port().catch(() => null);
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
