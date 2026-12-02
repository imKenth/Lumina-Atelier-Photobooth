const { app, BrowserWindow, ipcMain } = require('electron');
const os = require('node:os');

/**
 * Registers validated system and window management IPC handlers.
 * @param {{ isDev: boolean, isAllowedOrigin: (url: string) => boolean }} options
 */
function registerSystemIpc({ isDev, isAllowedOrigin }) {
  /**
   * Ensures the IPC call originates from an authorized app frame.
   * @param {Electron.IpcMainInvokeEvent} event
   */
  function assertValidSender(event) {
    const senderUrl = event?.senderFrame?.url || '';
    if (!isAllowedOrigin(senderUrl)) {
      throw new Error('Unauthorized IPC sender origin.');
    }
  }

  ipcMain.handle('app:getSystemInfo', (event) => {
    assertValidSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);

    return {
      appName: app.getName(),
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      hostname: os.hostname(),
      isDev,
      isFullScreen: win ? win.isFullScreen() : false,
      security: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    };
  });

  ipcMain.handle('window:getFullscreen', (event) => {
    assertValidSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? win.isFullScreen() : false;
  });

  ipcMain.handle('window:setFullscreen', (event, nextState) => {
    assertValidSender(event);
    if (typeof nextState !== 'boolean') {
      throw new TypeError('Fullscreen state must be a boolean.');
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) {
      return false;
    }
    win.setFullScreen(nextState);
    return win.isFullScreen();
  });

  ipcMain.handle('window:toggleFullscreen', (event) => {
    assertValidSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) {
      return false;
    }
    const nextState = !win.isFullScreen();
    win.setFullScreen(nextState);
    return win.isFullScreen();
  });
}

module.exports = { registerSystemIpc };
