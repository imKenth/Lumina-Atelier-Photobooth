const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

// Tracks active printing jobs to prevent duplicate concurrent submissions.
const activePrintJobs = new Set();

function safeJobToken(jobId) {
  return String(jobId || 'JOB').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

function jobIdFromPayload(payload) {
  return typeof payload?.jobId === 'string' ? payload.jobId : '';
}

/**
 * Creates the printer IPC handlers. Dependencies are injectable so the full
 * handler can be unit-tested with fake BrowserWindow/fs objects; production
 * supplies the real Electron modules by default.
 *
 * @param {{
 *   isAllowedOrigin: (url: string) => boolean,
 *   dependencies?: {
 *     electron?: any,
 *     fsPromises?: any,
 *     crypto?: any,
 *     printService?: any,
 *     storage?: any,
 *   },
 * }} options
 */
function createPrinterIpc({ isAllowedOrigin, dependencies = {} }) {
  const { BrowserWindow, ipcMain } = dependencies.electron || require('electron');
  const fsPromises = dependencies.fsPromises || fsp;
  const cryptoLib = dependencies.crypto || crypto;
  const printService =
    dependencies.printService || require('../services/printService.cjs');
  const recordPrintSuccess =
    dependencies.recordPrintSuccess || require('../services/printProof.cjs').recordPrintSuccess;
  const storage = dependencies.storage || require('../services/storageService.cjs');

  const {
    buildPrintDocument,
    buildPrintOptions,
    localFileUrl,
    readPngDimensions,
    validatePrintPayload,
  } = printService;
  const { getPhotosRootDir, resolveSafePhotoPath } = storage;

  function assertValidSender(event) {
    const senderUrl = event?.senderFrame?.url || '';
    if (!isAllowedOrigin(senderUrl)) {
      throw new Error('Unauthorized IPC sender origin.');
    }
  }

  /**
   * Resolves the approved PNG to a local file. Saved composition paths are
   * preferred. PNG data URLs are accepted only as a fallback and are written to
   * a temporary local file so no oversized URL is ever passed to loadURL().
   */
  async function resolveApprovedPngImage(normalized, tempFiles) {
    if (normalized.imagePath) {
      const absolutePath = resolveSafePhotoPath(normalized.imagePath);
      const stat = await fsPromises.stat(absolutePath);
      if (!stat.isFile()) {
        throw new Error(`Print image is not a file: ${normalized.imagePath}`);
      }
      const buffer = await fsPromises.readFile(absolutePath);
      const dimensions = readPngDimensions(buffer);
      return {
        absolutePath,
        fileUrl: localFileUrl(absolutePath),
        storedPath: normalized.imagePath,
        dimensions,
      };
    }

    const base64 = normalized.imageDataUrl.slice(normalized.imageDataUrl.indexOf(',') + 1);
    const buffer = Buffer.from(base64, 'base64');
    const dimensions = readPngDimensions(buffer);

    const cacheDir = path.join(getPhotosRootDir(), '.print-cache');
    await fsPromises.mkdir(cacheDir, { recursive: true });
    const filename = `${safeJobToken(normalized.jobId)}-${cryptoLib
      .randomBytes(4)
      .toString('hex')}.png`;
    const absolutePath = path.join(cacheDir, filename);
    await fsPromises.writeFile(absolutePath, buffer);
    tempFiles.push(absolutePath);

    return {
      absolutePath,
      fileUrl: localFileUrl(absolutePath),
      storedPath: null,
      dimensions,
    };
  }

  async function removeTemporaryFiles(paths) {
    await Promise.all(
      paths.map((filePath) => fsPromises.unlink(filePath).catch(() => {}))
    );
  }

  // 1. Detect installed Windows printers using webContents.getPrintersAsync()
  ipcMain.handle('printer:getPrinters', async (event) => {
    assertValidSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) {
      return [];
    }

    try {
      const printers = await win.webContents.getPrintersAsync();
      return printers.map((printer) => ({
        name: printer.name,
        displayName: printer.displayName || printer.name,
        description: printer.description || '',
        status: printer.status,
        isDefault: Boolean(printer.isDefault),
        options: printer.options || {},
      }));
    } catch (err) {
      console.error('Failed to get printers:', err);
      return [];
    }
  });

  // 2. Execute real printing using a dedicated hidden BrowserWindow.
  ipcMain.handle('printer:printImage', async (event, payload) => {
    assertValidSender(event);

    let normalized = null;
    let printWin = null;
    let lockAcquired = false;
    const tempFiles = [];

    try {
      const owner = BrowserWindow.fromWebContents(event.sender);
      if (!owner || owner.isDestroyed()) {
        return { success: false, error: 'The print request came from an unavailable window.' };
      }

      let printers = [];
      try {
        printers = await owner.webContents.getPrintersAsync();
      } catch (err) {
        return {
          success: false,
          error: `Could not read installed printers: ${err.message || err}`,
        };
      }

      try {
        normalized = validatePrintPayload(payload, printers);
      } catch (err) {
        return { success: false, error: err.message || 'Invalid print payload.' };
      }

      if (activePrintJobs.has(normalized.jobId)) {
        return {
          success: false,
          jobId: normalized.jobId,
          error: 'A print job with this ID is already in progress.',
        };
      }
      activePrintJobs.add(normalized.jobId);
      lockAcquired = true;

      const image = await resolveApprovedPngImage(normalized, tempFiles);

      printWin = new BrowserWindow({
        width: 800,
        height: 600,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          allowRunningInsecureContent: false,
        },
      });

      const htmlDir = path.join(getPhotosRootDir(), '.print-windows');
      await fsPromises.mkdir(htmlDir, { recursive: true });
      const htmlPath = path.join(
        htmlDir,
        `${safeJobToken(normalized.jobId)}-${cryptoLib
          .randomBytes(4)
          .toString('hex')}.html`
      );
      tempFiles.push(htmlPath);
      await fsPromises.writeFile(
        htmlPath,
        buildPrintDocument({
          imageUrl: image.fileUrl,
          paperSize: normalized.paperSize,
          orientation: normalized.orientation,
          borderless: normalized.borderless,
        }),
        'utf8'
      );

      // loadFile() encodes the local HTML path correctly on Windows. The image
      // itself is referenced by pathToFileURL(), never by a raw path or a huge
      // inline URL.
      await printWin.loadFile(htmlPath);

      const renderedImage = await printWin.webContents.executeJavaScript(
        `new Promise((resolve, reject) => {
          const img = document.querySelector('img[data-print-image]');
          if (!img) {
            reject(new Error('Print image element was not found.'));
            return;
          }
          const done = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
          if (img.complete && img.naturalWidth > 0) {
            done();
            return;
          }
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', () => reject(new Error('Print image failed to load.')), { once: true });
          setTimeout(() => reject(new Error('Timed out waiting for the print image to load.')), 15000);
        })`,
        true
      );

      if (
        renderedImage.width !== image.dimensions.width ||
        renderedImage.height !== image.dimensions.height
      ) {
        return {
          success: false,
          jobId: normalized.jobId,
          error: `Print image dimensions changed: expected ${image.dimensions.width}x${image.dimensions.height}, got ${renderedImage.width}x${renderedImage.height}.`,
        };
      }

      let printTimeout = null;
      const printResult = await Promise.race([
        new Promise((resolve) => {
          try {
            printWin.webContents.print(buildPrintOptions(normalized), (success, failureReason) => {
              resolve({
                success: Boolean(success),
                error: success ? null : failureReason || 'Printing failed or was cancelled.',
              });
            });
          } catch (err) {
            resolve({
              success: false,
              error: `Printer rejected the print request: ${err.message || err}`,
            });
          }
        }),
        new Promise((resolve) => {
          printTimeout = setTimeout(() => {
            resolve({ success: false, error: 'Printer did not respond within 60 seconds.' });
          }, 60000);
        }),
      ]).finally(() => {
        if (printTimeout) clearTimeout(printTimeout);
      });

      if (!printResult.success) {
        return {
          success: false,
          jobId: normalized.jobId,
          error: printResult.error || 'Printing failed.',
        };
      }

      recordPrintSuccess({
        jobId: normalized.jobId,
        imagePath: normalized.imagePath,
        printerName: normalized.printerName,
        copies: normalized.copies,
        paperSize: normalized.paperSize,
        orientation: normalized.orientation,
      });
      return {
        success: true,
        jobId: normalized.jobId,
        printerName: normalized.printerName,
        copies: normalized.copies,
        paperSize: normalized.paperSize,
        orientation: normalized.orientation,
        imagePath: image.storedPath || image.absolutePath,
        imageFormat: 'image/png',
        imageWidth: image.dimensions.width,
        imageHeight: image.dimensions.height,
        printedAt: new Date().toISOString(),
      };
    } catch (err) {
      console.error('Error during printing execution:', err);
      return {
        success: false,
        jobId: normalized?.jobId || jobIdFromPayload(payload),
        error: err.message || 'Printing error occurred.',
      };
    } finally {
      // Only release a lock this invocation actually acquired. A duplicate
      // submission must not clear the in-flight job's lock.
      if (lockAcquired) activePrintJobs.delete(normalized.jobId);
      if (printWin && !printWin.isDestroyed()) {
        printWin.destroy();
      }
      await removeTemporaryFiles(tempFiles);
    }
  });
}

function registerPrinterIpc(options) {
  return createPrinterIpc(options);
}

module.exports = { createPrinterIpc, registerPrinterIpc };
