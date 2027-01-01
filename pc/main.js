'use strict';

const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  Menu,
  globalShortcut,
  ipcMain,
  nativeTheme,
  shell,
} = require('electron');

const DEFAULT_SERVER_URL = 'https://alden-dyar.onrender.com/pc';

function getConfigPath() {
  return path.join(app.getPath('userData'), 'alden-pc-config.json');
}

function normalizeUrl(raw) {
  let value = String(raw || '').trim();
  if (!value) return DEFAULT_SERVER_URL;
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_SERVER_URL;
    }
    return parsed.toString();
  } catch {
    return DEFAULT_SERVER_URL;
  }
}

function readConfig() {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const data = JSON.parse(raw);
    return {
      serverUrl: normalizeUrl(data.serverUrl || DEFAULT_SERVER_URL),
      bounds: data.bounds && typeof data.bounds === 'object' ? data.bounds : null,
      maximized: Boolean(data.maximized),
    };
  } catch {
    return {
      serverUrl: DEFAULT_SERVER_URL,
      bounds: null,
      maximized: false,
    };
  }
}

function saveConfig(patch) {
  try {
    const current = readConfig();
    const next = { ...current, ...patch };
    fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
    fs.writeFileSync(getConfigPath(), JSON.stringify(next, null, 2), 'utf8');
    return next;
  } catch {
    return null;
  }
}

let mainWindow = null;
let serverUrl = DEFAULT_SERVER_URL;
let loadingOffline = false;

function showOfflineScreen(errorMessage = '') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  loadingOffline = true;
  const query = new URLSearchParams({
    server: serverUrl,
    error: String(errorMessage || '').slice(0, 260),
  });
  mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
    query: Object.fromEntries(query.entries()),
  });
}

function loadServer(targetUrl) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  serverUrl = normalizeUrl(targetUrl || serverUrl);
  loadingOffline = false;
  mainWindow.loadURL(serverUrl).catch((err) => {
    showOfflineScreen(err?.message || 'No se pudo conectar al servidor de Alden PC.');
  });
}

function buildMenu() {
  const template = [
    {
      label: 'Alden PC',
      submenu: [
        {
          label: 'Inicio',
          accelerator: 'CmdOrCtrl+H',
          click: () => loadServer(serverUrl),
        },
        {
          label: 'Recargar',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
          },
        },
        {
          label: 'Cambiar servidor...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => showOfflineScreen('config'),
        },
        { type: 'separator' },
        {
          label: 'Salir',
          accelerator: 'Alt+F4',
          click: () => app.quit(),
        },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { role: 'togglefullscreen', label: 'Pantalla completa' },
        { type: 'separator' },
        { role: 'zoomIn', label: 'Acercar' },
        { role: 'zoomOut', label: 'Alejar' },
        { role: 'resetZoom', label: 'Zoom normal' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const cfg = readConfig();
  serverUrl = cfg.serverUrl || DEFAULT_SERVER_URL;

  const winOpts = {
    title: 'Alden PC',
    width: cfg.bounds?.width || 1360,
    height: cfg.bounds?.height || 820,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    fullscreen: true,
    fullscreenable: true,
    show: false,
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };

  if (typeof cfg.bounds?.x === 'number' && typeof cfg.bounds?.y === 'number') {
    winOpts.x = cfg.bounds.x;
    winOpts.y = cfg.bounds.y;
  }

  mainWindow = new BrowserWindow(winOpts);

  if (cfg.maximized && !winOpts.fullscreen) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  // Always show window title as Alden PC
  mainWindow.on('page-title-updated', (e) => {
    e.preventDefault();
    mainWindow.setTitle('Alden PC');
  });

  // Open external links in system default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      const current = new URL(serverUrl);
      if (target.origin === current.origin) {
        return { action: 'allow' };
      }
      if (target.protocol === 'https:' || target.protocol === 'http:') {
        shell.openExternal(url);
      }
    } catch {
      /* noop */
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame || loadingOffline) return;
    // Ignore aborted navigations (-3)
    if (errorCode === -3) return;
    showOfflineScreen(errorDescription || `Error de conexión (${errorCode})`);
  });

  mainWindow.on('close', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMax = mainWindow.isMaximized();
    const isFull = mainWindow.isFullScreen();
    const patch = {
      serverUrl,
      maximized: isFull ? readConfig().maximized : isMax,
    };
    if (!isMax && !isFull) {
      patch.bounds = mainWindow.getBounds();
    }
    saveConfig(patch);
  });

  // Keyboard shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '');
    const isF11 = key === 'F11' || input.code === 'F11';
    const isAltEnter = input.alt && (key === 'Enter' || input.code === 'Enter');

    if ((isF11 || isAltEnter) && !input.isAutoRepeat) {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if ((key === 'F5' || input.code === 'F5') && !input.isAutoRepeat) {
      event.preventDefault();
      if (loadingOffline) {
        loadServer(serverUrl);
      } else {
        mainWindow.reload();
      }
    } else if (input.control && input.shift && key.toLowerCase() === 's') {
      event.preventDefault();
      showOfflineScreen('config');
    }
  });

  buildMenu();
  loadServer(serverUrl);
}

// IPC handlers for offline / server config screen
ipcMain.handle('alden-pc:get-server', () => serverUrl);
ipcMain.handle('alden-pc:retry', () => {
  loadServer(serverUrl);
  return true;
});
ipcMain.handle('alden-pc:set-server', (_event, nextUrl) => {
  serverUrl = normalizeUrl(nextUrl);
  saveConfig({ serverUrl });
  loadServer(serverUrl);
  return serverUrl;
});
ipcMain.handle('alden-pc:reset-server', () => {
  serverUrl = DEFAULT_SERVER_URL;
  saveConfig({ serverUrl });
  loadServer(serverUrl);
  return serverUrl;
});

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.alden.pc');
    nativeTheme.themeSource = 'dark';
    createWindow();

    try {
      globalShortcut.register('MediaPlayPause', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.executeJavaScript(
            "(() => { const v = document.querySelector('video'); if (v) { v.paused ? v.play() : v.pause(); } })()",
            true
          ).catch(() => {});
        }
      });
    } catch {
      /* noop */
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
