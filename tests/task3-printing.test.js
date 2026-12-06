import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  buildPrintDocument,
  buildPrintOptions,
  isValidPrintJobId,
  localFileUrl,
  paperCssSize,
  printPageSizeMicrons,
  readPngDimensions,
  validatePrintPayload,
} = require('../electron/services/printService.cjs');
const { createAllowedOriginChecker } = require('../electron/services/originPolicy.cjs');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

function pngBuffer(width, height) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

const printers = [{ name: 'EPSON L3110 Series' }, { name: 'Microsoft Print to PDF' }];

const validPayload = {
  jobId: 'PRT-123456',
  imagePath: 'SES-1/edited/composition-123-abc.png',
  printerName: 'EPSON L3110 Series',
  copies: 2,
  paperSize: '4x6',
  orientation: 'Portrait',
  color: true,
  borderless: true,
};

test('print payload accepts a saved PNG path and validated printer settings', () => {
  const normalized = validatePrintPayload(validPayload, printers);
  assert.equal(normalized.imagePath, validPayload.imagePath);
  assert.equal(normalized.imageDataUrl, '');
  assert.equal(normalized.printerName, 'EPSON L3110 Series');
  assert.equal(normalized.copies, 2);
  assert.equal(normalized.paperSize, '4x6');
  assert.equal(normalized.orientation, 'Portrait');
  assert.equal(normalized.color, true);
  assert.equal(normalized.borderless, true);
});

test('admin TEST job IDs are accepted without weakening validation', () => {
  assert.equal(isValidPrintJobId('TEST-12345'), true);
  assert.equal(isValidPrintJobId('PRT-123456'), true);
  assert.equal(isValidPrintJobId('bad-id'), false);
  const normalized = validatePrintPayload(
    { ...validPayload, jobId: 'TEST-12345' },
    printers
  );
  assert.equal(normalized.jobId, 'TEST-12345');
});

test('print payload accepts an approved PNG data URL fallback', () => {
  const dataUrl = `data:image/png;base64,${pngBuffer(2400, 3600).toString('base64')}`;
  const normalized = validatePrintPayload(
    { ...validPayload, imagePath: '', imageDataUrl: dataUrl },
    printers
  );
  assert.equal(normalized.imageDataUrl, dataUrl);
});

test('print payload rejects invalid printers, paper, copies and image formats', () => {
  assert.throws(() => validatePrintPayload({ ...validPayload, printerName: 'Fake Printer' }, printers), /not available/);
  assert.throws(() => validatePrintPayload({ ...validPayload, printerName: '' }, printers), /Select an installed printer/);
  assert.throws(() => validatePrintPayload({ ...validPayload, copies: 11 }, printers), /between 1 and 10/);
  assert.throws(() => validatePrintPayload({ ...validPayload, paperSize: '8x10' }, printers), /Unsupported paper size/);
  assert.throws(() => validatePrintPayload({ ...validPayload, orientation: 'Sideways' }, printers), /Unsupported orientation/);
  assert.throws(() => validatePrintPayload({ ...validPayload, jobId: 'bad' }, printers), /job ID/);
  assert.throws(() => validatePrintPayload({ ...validPayload, imagePath: '', imageDataUrl: '' }, printers), /No approved print image/);
  assert.throws(
    () => validatePrintPayload(
      { ...validPayload, imagePath: '', imageDataUrl: 'data:image/jpeg;base64,AAAA' },
      printers
    ),
    /Only PNG data URLs/
  );
});

test('file URLs correctly represent the filesystem path on each platform', () => {
  // Construct a native filesystem path using OS temp directory
  const testFileName = 'kiosk photo.png';
  const nativePath = path.join(os.tmpdir(), testFileName);

  const fileUrl = localFileUrl(nativePath);
  // Verify the URL protocol is file: (works on Windows and Linux)
  assert.match(fileUrl, /^file:/, 'file URL must use file: protocol');
  // Verify fileURLToPath resolves round-trip to the exact original native path
  const resolvedPath = fileURLToPath(new URL(fileUrl));
  assert.equal(
    resolvedPath,
    nativePath,
    'fileURLToPath must resolve to the exact original native path on this platform'
  );
  // Verify URL encoding of spaces and special characters is preserved
  assert.match(fileUrl, /%20/, 'file URL must encode spaces as %20');
  // Verify no raw backslashes in the URL
  assert.doesNotMatch(fileUrl, /\\/, 'file URL must not contain raw backslashes');
});

test('hidden print document uses local file image, correct page size and no stretched image', () => {
  const html = buildPrintDocument({
    imageUrl: 'file:///C:/Users/Raii/photos/session%20one.png',
    paperSize: '4x6',
    orientation: 'Portrait',
    borderless: true,
  });

  assert.match(html, /@page \{ size: 101\.600mm 152\.400mm; margin: 0; \}/);
  assert.match(html, /src="file:\/\/\/C:\/Users\/Raii\/photos\/session%20one\.png"/);
  assert.match(html, /object-fit: contain/);
  assert.doesNotMatch(html, /data:image\/png;base64/);
  assert.doesNotMatch(html, /data:text\/html/);

  assert.equal(paperCssSize('4x6', 'Landscape'), '152.400mm 101.600mm');
  assert.equal(paperCssSize('5x7', 'Portrait'), '127.000mm 177.800mm');
});

test('print options preserve printer, custom paper microns, orientation and copies', () => {
  const landscape = validatePrintPayload(
    { ...validPayload, orientation: 'Landscape', copies: 3 },
    printers
  );
  const options = buildPrintOptions(landscape);

  assert.equal(options.silent, true);
  assert.equal(options.deviceName, 'EPSON L3110 Series');
  assert.equal(options.copies, 3);
  assert.equal(options.landscape, true);
  assert.deepEqual(options.pageSize, { width: 152400, height: 101600 });
  assert.deepEqual(options.margins, { marginType: 'none' });
  assert.deepEqual(printPageSizeMicrons('Letter', 'Portrait'), {
    width: 215900,
    height: 279400,
  });
});

test('PNG validation reads real dimensions and rejects non-PNG buffers', () => {
  assert.deepEqual(readPngDimensions(pngBuffer(2400, 3600)), {
    width: 2400,
    height: 3600,
  });
  assert.throws(() => readPngDimensions(Buffer.from('not a png')), /valid PNG/);
});

test('main process loads a small local print page instead of an oversized data URL', () => {
  const handler = source('electron/ipc/printerIpc.cjs');
  assert.match(handler, /loadFile\(htmlPath\)/);
  assert.match(handler, /getPrintersAsync\(\)/);
  assert.match(handler, /validatePrintPayload/);
  assert.match(handler, /readPngDimensions/);
  assert.match(handler, /activePrintJobs/);
  assert.match(handler, /executeJavaScript/);
  assert.match(handler, /printWin\.destroy\(\)/);
  assert.match(handler, /removeTemporaryFiles\(tempFiles\)/);
  assert.doesNotMatch(handler, /data:text\/html/);
  assert.doesNotMatch(handler, /<img[^>]+src="\$\{imageDataUrl\}/);
});

test('preload and main window keep strict Electron security boundaries', () => {
  const preload = source('electron/preload.cjs');
  const main = source('electron/main.cjs');
  assert.match(preload, /contextBridge\.exposeInMainWorld/);
  assert.match(preload, /\(\?:PRT\|TEST\)/);
  assert.doesNotMatch(preload, /isValidPrintJobId/);
  assert.doesNotMatch(preload, /require\(['"]\.\/services\/printService\.cjs['"]\)/);
  assert.match(preload, /data:image\/png;base64/);
  assert.match(preload, /Copies must be between 1 and 10/);
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /nodeIntegration: false/);
});

test('React print flow sends the saved PNG path and never invents success', () => {
  const page = source('src/pages/customer/PrintPreviewPage.jsx');
  assert.match(page, /imagePath: savedCompPath \|\| null/);
  assert.match(page, /imageDataUrl: savedCompPath \? null : dataUrlToPrint/);
  assert.match(page, /imageFormat: 'image\/png'/);
  assert.match(page, /response\?\.success === true/);
  assert.match(page, /errorMessage: printSucceeded \? null/);
  assert.doesNotMatch(page, /setTimeout[\s\S]{0,120}sendPrintImage/);
});

test('print jobs persist image format and existing databases gain the column', () => {
  assert.match(source('prisma/schema.prisma'), /imageFormat\s+String\?/);
  assert.match(source('electron/ipc/databaseIpc.cjs'), /imageFormat: payload\?\.imageFormat \|\| null/);
  assert.match(source('electron/services/databaseService.cjs'), /ALTER TABLE "PrintJob" ADD COLUMN "imageFormat" TEXT/);
});

test('color and borderless settings must be real booleans', () => {
  assert.throws(
    () => validatePrintPayload({ ...validPayload, color: 'yes' }, printers),
    /Color mode must be a boolean/
  );
  assert.throws(
    () => validatePrintPayload({ ...validPayload, borderless: 1 }, printers),
    /Borderless mode must be a boolean/
  );
});

test('browser preview never invents a completed print job', async () => {
  const { sendPrintImage } = await import('../src/services/electronBridge.js');
  const response = await sendPrintImage({ jobId: 'PRT-123456' });
  assert.equal(response.success, false);
  assert.equal(response.simulated, true);
  assert.match(response.error, /browser preview/);
});

test('IPC origin security — development and production origins', () => {
  // --- Development origins (preserved from existing test) ---
  const dev = createAllowedOriginChecker({
    isDev: true,
    devServerUrl: 'http://127.0.0.1:5173',
    appPath: '/home/appuser/.config/electron/Lumina Atelier Photobooth',
  });
  // Allowed: localhost development server
  assert.equal(
    dev('http://127.0.0.1:5173/#/booth'),
    true,
    'localhost dev server must be allowed'
  );
  // Rejected: lookalike hostname
  assert.equal(
    dev('http://127.0.0.1:5173.evil.example/'),
    false,
    'lookalike hostname must be rejected'
  );
  // Rejected: empty URL
  assert.equal(dev(''), false, 'empty URL must be rejected');
  // Rejected: file: protocol in dev mode
  assert.equal(dev('file:///etc/passwd'), false, 'file: protocol must be rejected in dev mode');

  // --- Production origins (Linux-native paths) ---
  const production = createAllowedOriginChecker({
    isDev: false,
    appPath: '/home/appuser/.config/electron/Lumina Atelier Photobooth',
  });
  // Accepted: file URL within app directory
  assert.equal(
    production('file:///home/appuser/.config/electron/Lumina Atelier Photobooth/dist/index.html#/booth'),
    true,
    'file URL within app directory must be accepted'
  );
  // Rejected: outside directories
  assert.equal(
    production('file:///home/user/.config/other-app/dist/index.html'),
    false,
    'outside directory must be rejected'
  );
  // Rejected: sibling directories
  assert.equal(
    production('file:///home/appuser/.config/other-app/settings.html'),
    false,
    'sibling directory must be rejected'
  );
  // Rejected: path traversal
  assert.equal(
    production('file:///home/appuser/.config/electron/Lumina Atelier Photobooth/../other/settings.html'),
    false,
    'path traversal must be rejected'
  );
  // Rejected: empty URL
  assert.equal(production(''), false, 'empty URL must be rejected');
  // Rejected: non-file protocol
  assert.equal(production('http://example.com'), false, 'http: protocol must be rejected');
  // Rejected: file URL with actual non-empty hostname (tests host rejection, not empty host)
  assert.equal(
    production('file://evil-host/index.html'),
    false,
    'file URL with non-empty hostname must be rejected'
  );
});
