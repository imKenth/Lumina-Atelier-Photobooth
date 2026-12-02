import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createPrinterIpc } = require('../electron/ipc/printerIpc.cjs');

const PHOTOS_ROOT = path.resolve('C:/fake/photos');
const PNG = (() => {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(2400, 16);
  bytes.writeUInt32BE(3600, 20);
  return bytes;
})();

function createHarness({
  renderDimensions = { width: 2400, height: 3600 },
  autoPrintSuccess = true,
  autoPrintReason = '',
} = {}) {
  const handlers = new Map();
  const written = [];
  const deleted = [];
  const loaded = [];
  const destroyed = [];
  const printCalls = [];
  const pendingPrints = [];
  const printWaiters = [];
  const successfulPrints = [];

  const owner = {
    isDestroyed: () => false,
    webContents: {
      getPrintersAsync: async () => [{ name: 'EPSON L3110 Series' }],
    },
  };

  class FakeBrowserWindow {
    static fromWebContents() {
      return owner;
    }

    constructor(options) {
      this.options = options;
      this.webContents = {
        executeJavaScript: async () => renderDimensions,
        print: (printOptions, callback) => {
          printCalls.push(printOptions);
          pendingPrints.push({ callback });
          if (printWaiters.length) printWaiters.shift()();
          if (autoPrintSuccess !== null) {
            queueMicrotask(() => callback(autoPrintSuccess, autoPrintReason));
          }
        },
      };
      this.loadFile = async (filePath) => {
        loaded.push(filePath);
      };
      this.isDestroyed = () => destroyed.includes(this);
      this.destroy = () => {
        if (!destroyed.includes(this)) destroyed.push(this);
      };
    }
  }

  const fsPromises = {
    stat: async () => ({ isFile: () => true }),
    readFile: async () => PNG,
    mkdir: async () => {},
    writeFile: async (filePath, data) => {
      written.push({ filePath, data });
    },
    unlink: async (filePath) => {
      deleted.push(filePath);
    },
  };

  const storage = {
    getPhotosRootDir: () => PHOTOS_ROOT,
    resolveSafePhotoPath: (storedPath) =>
      path.isAbsolute(storedPath)
        ? path.resolve(storedPath)
        : path.resolve(PHOTOS_ROOT, storedPath),
  };

  createPrinterIpc({
    isAllowedOrigin: () => true,
    dependencies: {
      electron: {
        BrowserWindow: FakeBrowserWindow,
        ipcMain: {
          handle: (channel, handler) => handlers.set(channel, handler),
        },
      },
      fsPromises,
      crypto: { randomBytes: () => Buffer.from('12345678', 'hex') },
      storage,
      recordPrintSuccess: (details) => successfulPrints.push(details),
    },
  });

  const event = {
    senderFrame: { url: 'file:///C:/Apps/Lumina/index.html' },
    sender: {},
  };
  const payload = (overrides = {}) => ({
    jobId: 'PRT-200001',
    imagePath: 'SES-1/edited/composition.png',
    printerName: 'EPSON L3110 Series',
    copies: 2,
    paperSize: '4x6',
    orientation: 'Portrait',
    color: true,
    borderless: true,
    ...overrides,
  });

  return {
    event,
    payload,
    printHandler: handlers.get('printer:printImage'),
    getPrintersHandler: handlers.get('printer:getPrinters'),
    handlers,
    written,
    deleted,
    loaded,
    destroyed,
    printCalls,
    successfulPrints,
    waitForPrintCall: (index = 0) =>
      printCalls.length > index
        ? Promise.resolve()
        : new Promise((resolve) => printWaiters.push(resolve)),
    completeNextPrint: (success = true, reason = '') => {
      const next = pendingPrints.shift();
      if (!next) throw new Error('No pending print callback.');
      next.callback(success, reason);
    },
  };
}

test('full print handler returns success, applies options and cleans up', async () => {
  const h = createHarness();
  const result = await h.printHandler(
    h.event,
    h.payload({ jobId: 'PRT-200101', copies: 3, orientation: 'Landscape' })
  );

  assert.equal(result.success, true);
  assert.equal(result.jobId, 'PRT-200101');
  assert.equal(result.imageFormat, 'image/png');
  assert.equal(result.imageWidth, 2400);
  assert.equal(result.imageHeight, 3600);
  assert.equal(h.successfulPrints[0].jobId, 'PRT-200101');
  assert.equal(h.successfulPrints[0].imagePath, 'SES-1/edited/composition.png');

  assert.equal(h.loaded.length, 1);
  assert.match(h.loaded[0], /\.print-windows/);
  assert.equal(h.printCalls.length, 1);
  assert.equal(h.printCalls[0].copies, 3);
  assert.equal(h.printCalls[0].deviceName, 'EPSON L3110 Series');
  assert.equal(h.printCalls[0].landscape, true);
  assert.deepEqual(h.printCalls[0].pageSize, { width: 152400, height: 101600 });
  assert.equal('scale' in h.printCalls[0], false);

  assert.equal(h.destroyed.length, 1);
  assert.ok(h.deleted.includes(h.loaded[0]));
});

test('full print handler reports printer failure without success and still cleans up', async () => {
  const h = createHarness({
    autoPrintSuccess: false,
    autoPrintReason: 'Printer offline',
  });
  const result = await h.printHandler(h.event, h.payload({ jobId: 'PRT-200102' }));

  assert.equal(result.success, false);
  assert.deepEqual(h.successfulPrints, []);
  assert.match(result.error, /Printer offline/);
  assert.equal(h.destroyed.length, 1);
  assert.ok(h.deleted.includes(h.loaded[0]));
});

test('dimension mismatch prevents printing and cleans up', async () => {
  const h = createHarness({ renderDimensions: { width: 1200, height: 1800 } });
  const result = await h.printHandler(h.event, h.payload({ jobId: 'PRT-200103' }));

  assert.equal(result.success, false);
  assert.match(result.error, /dimensions changed/);
  assert.equal(h.printCalls.length, 0);
  assert.equal(h.destroyed.length, 1);
  assert.ok(h.deleted.includes(h.loaded[0]));
});

test('duplicate submission does not release the in-flight job lock', async () => {
  const h = createHarness({ autoPrintSuccess: null });
  const firstJob = h.payload({ jobId: 'PRT-200104' });

  const first = h.printHandler(h.event, firstJob);
  await h.waitForPrintCall(0);

  const duplicate = await h.printHandler(h.event, firstJob);
  assert.equal(duplicate.success, false);
  assert.match(duplicate.error, /already in progress/);
  assert.equal(h.printCalls.length, 1);

  h.completeNextPrint(true);
  assert.equal((await first).success, true);

  const third = h.printHandler(h.event, firstJob);
  await h.waitForPrintCall(1);
  assert.equal(h.printCalls.length, 2);
  h.completeNextPrint(true);
  assert.equal((await third).success, true);
});

test('PNG data URL fallback is written to a temporary local file and removed', async () => {
  const h = createHarness();
  const dataUrl = `data:image/png;base64,${PNG.toString('base64')}`;
  const result = await h.printHandler(
    h.event,
    h.payload({
      jobId: 'PRT-200105',
      imagePath: null,
      imageDataUrl: dataUrl,
    })
  );

  assert.equal(result.success, true);
  const tempPng = h.written.find((entry) => entry.filePath.endsWith('.png'));
  assert.ok(tempPng, 'expected a temporary PNG file');
  assert.ok(h.deleted.includes(tempPng.filePath));
  assert.ok(h.deleted.includes(h.loaded[0]));
});

test('invalid printer is rejected before any hidden window or print is created', async () => {
  const h = createHarness();
  const result = await h.printHandler(
    h.event,
    h.payload({ jobId: 'PRT-200106', printerName: 'Fake Printer' })
  );

  assert.equal(result.success, false);
  assert.match(result.error, /not available/);
  assert.equal(h.loaded.length, 0);
  assert.equal(h.printCalls.length, 0);
  assert.equal(h.destroyed.length, 0);
});

test('getPrinters handler returns sanitized installed printers', async () => {
  const h = createHarness();
  const printers = await h.getPrintersHandler(h.event);
  assert.equal(printers.length, 1);
  assert.equal(printers[0].name, 'EPSON L3110 Series');
  assert.equal(printers[0].isDefault, false);
});
