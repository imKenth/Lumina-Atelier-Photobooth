/**
 * Safe renderer-side bridge to the Electron preload API.
 * Falls back gracefully when running in a standard browser preview.
 */
export function isElectronRuntime() {
  return Boolean(typeof window !== 'undefined' && window.electronAPI?.isElectron);
}

export async function fetchSystemInfo() {
  if (!isElectronRuntime()) {
    return {
      appName: 'photobooth-system',
      appVersion: '0.1.0',
      electronVersion: null,
      chromeVersion: null,
      nodeVersion: null,
      platform: navigator.platform || 'browser',
      arch: 'web',
      hostname: window.location.hostname || 'localhost',
      isDev: import.meta.env.DEV,
      isFullScreen: Boolean(document.fullscreenElement),
      security: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    };
  }
  return window.electronAPI.getSystemInfo();
}

export async function toggleAppFullscreen() {
  if (!isElectronRuntime()) {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      return true;
    }
    await document.exitFullscreen?.();
    return false;
  }
  return window.electronAPI.toggleFullscreen();
}

export function subscribeFullscreenChange(callback) {
  if (!isElectronRuntime()) {
    const handler = () => callback(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }
  return window.electronAPI.onFullscreenChange(callback);
}

/**
 * Fetch available Windows printers from Electron main process
 */
export async function fetchPrinters() {
  if (!isElectronRuntime() || !window.electronAPI?.getPrinters) {
    // Simulated fallback printers for browser preview mode
    return [
      {
        name: 'Epson EcoTank L8050 Series',
        displayName: 'Epson EcoTank L8050 Series (Inkjet)',
        description: '6-Color Photo Inkjet Printer',
        status: 0,
        isDefault: true,
      },
      {
        name: 'Canon PIXMA G620 Wireless',
        displayName: 'Canon PIXMA G620 Wireless Photo',
        description: 'MegaTank Photo Printer',
        status: 0,
        isDefault: false,
      },
      {
        name: 'Microsoft Print to PDF',
        displayName: 'Microsoft Print to PDF',
        description: 'Virtual Document Printer',
        status: 0,
        isDefault: false,
      },
    ];
  }
  return window.electronAPI.getPrinters();
}

/**
 * Send print payload to Electron main process
 */
export async function sendPrintImage(payload) {
  if (!isElectronRuntime() || !window.electronAPI?.printImage) {
    // A browser preview cannot send a real print job. Never report simulated
    // printing as a completed/paid Electron print.
    return {
      success: false,
      simulated: true,
      jobId: payload?.jobId,
      error: 'Electron printing is unavailable in this browser preview.',
    };
  }
  return window.electronAPI.printImage(payload);
}
