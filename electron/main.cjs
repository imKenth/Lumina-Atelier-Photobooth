const { app, BrowserWindow, dialog, session } = require('electron');
const path = require('node:path');

// Keep the existing user-data folder even after the packaged product name
// changes. Production databases and photos live here.
const LEGACY_USER_DATA_FOLDER = 'photobooth-system';
app.setPath('userData', path.join(app.getPath('appData'), LEGACY_USER_DATA_FOLDER));

const { registerSystemIpc } = require('./ipc/systemIpc.cjs');
const { registerPrinterIpc } = require('./ipc/printerIpc.cjs');
const { registerDatabaseIpc } = require('./ipc/databaseIpc.cjs');
const { createAllowedOriginChecker } = require('./services/originPolicy.cjs');
const {
  cleanupStalePrintTemporaryFiles,
  cleanupStaleTemporaryPhotoFiles,
} = require('./services/storageService.cjs');
const {
  disconnectDatabase,
  initializeDatabase,
} = require('./services/databaseService.cjs');

const isDev = process.env.NODE_ENV === 'development';
const DEV_SERVER_URL = 'http://127.0.0.1:5173';

let mainWindow = null;

/**
 * Validates whether a URL is an authorized application origin.
 * @param {string} targetUrl
 * @returns {boolean}
 */
const isAllowedOrigin = createAllowedOriginChecker({
  isDev,
  devServerUrl: DEV_SERVER_URL,
  appPath: app.getAppPath(),
});

/**
 * Creates the main desktop application window with strict Electron security settings.
 */
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#172554',
    title: 'Lumina Studio — Desktop Photobooth System',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  // Fallback: ensure window becomes visible even if ready-to-show is delayed
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error('[Renderer] did-fail-load:', errorCode, errorDescription, validatedURL);
    if (isDev && validatedURL?.startsWith(DEV_SERVER_URL)) {
      mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html')).catch(() => {});
    }
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error('[Renderer] preload-error:', preloadPath, error);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Renderer] render-process-gone:', details);
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      console.error(`[Renderer console.${level === 2 ? 'warn' : 'error'}] ${message} (${sourceId}:${line})`);
    }
  });

  // Deny any popup windows opened by renderer scripts
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Prevent navigation to untrusted external URLs
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isAllowedOrigin(navigationUrl)) {
      event.preventDefault();
    }
  });

  // Notify renderer whenever fullscreen state changes (via shortcut, OS, or IPC)
  mainWindow.on('enter-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:fullscreen-changed', true);
    }
  });

  mainWindow.on('leave-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:fullscreen-changed', false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (isDev) {
    mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await initializeDatabase();
      const photoTemps = cleanupStaleTemporaryPhotoFiles();
      const printTemps = cleanupStalePrintTemporaryFiles();
      if (photoTemps.removed || printTemps.removed) {
        console.info('[Recovery] Removed abandoned temporary files:', {
          photos: photoTemps.removed,
          printing: printTemps.removed,
        });
      }
    } catch (err) {
      console.error('Database initialization failed:', err);
      dialog.showErrorBox(
        'Database initialization failed',
        err.message || 'Lumina could not open its local database.'
      );
      app.quit();
      return;
    }

    if (!isDev) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self';",
            ],
          },
        });
      });
    }

    registerSystemIpc({ isDev, isAllowedOrigin });
    registerPrinterIpc({ isDev, isAllowedOrigin });
    registerDatabaseIpc({ isDev, isAllowedOrigin });
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('will-quit', async () => {
    await disconnectDatabase().catch(() => {});
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
