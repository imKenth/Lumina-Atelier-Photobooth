const { pathToFileURL } = require('node:url');

/**
 * Dependency-free print validation and document helpers.
 *
 * The hidden print window must never receive a multi-megabyte data URL through
 * `loadURL()`. React passes the already-saved PNG path from secure storage; a
 * PNG data URL is accepted only as a fallback and is converted to a temporary
 * local file by the IPC handler before printing.
 */

const PAPER_SIZE_MICRONS = Object.freeze({
  '4x6': { width: 101600, height: 152400 },
  '5x7': { width: 127000, height: 177800 },
  A4: { width: 210000, height: 297000 },
  Letter: { width: 215900, height: 279400 },
});

const SUPPORTED_PAPER_SIZES = Object.freeze(Object.keys(PAPER_SIZE_MICRONS));
const SUPPORTED_ORIENTATIONS = Object.freeze(['Portrait', 'Landscape']);
const JOB_ID_PATTERN = /^(?:PRT|TEST)-[A-Za-z0-9_-]{1,64}$/;
const PNG_DATA_URL_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

function asTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidPrintJobId(value) {
  return JOB_ID_PATTERN.test(asTrimmedString(value));
}

function optionalBoolean(value, fallback, fieldName) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') {
    throw new Error(`${fieldName} must be a boolean.`);
  }
  return value;
}

function normalizePrinterNames(availablePrinters) {
  if (!Array.isArray(availablePrinters)) return [];
  return availablePrinters
    .map((printer) => (typeof printer === 'string' ? printer : printer?.name))
    .map(asTrimmedString)
    .filter(Boolean);
}

/**
 * Validates the renderer payload before any filesystem or printer operation.
 * Throws a human-readable Error so IPC can return a meaningful failure result.
 */
function validatePrintPayload(payload, availablePrinters = []) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid print payload.');
  }

  const jobId = asTrimmedString(payload.jobId);
  if (!JOB_ID_PATTERN.test(jobId)) {
    throw new Error('Missing or invalid print job ID.');
  }

  const imagePath = asTrimmedString(payload.imagePath);
  const imageDataUrl = asTrimmedString(payload.imageDataUrl);
  if (!imagePath && !imageDataUrl) {
    throw new Error('No approved print image was supplied.');
  }
  if (imageDataUrl && !PNG_DATA_URL_PATTERN.test(imageDataUrl)) {
    throw new Error('Only PNG data URLs are supported for printing.');
  }

  const printerName = asTrimmedString(payload.printerName);
  const printerNames = normalizePrinterNames(availablePrinters);
  if (printerNames.length === 0) {
    throw new Error('No Windows printers are available.');
  }
  if (!printerName) {
    throw new Error('Select an installed printer before printing.');
  }
  if (!printerNames.includes(printerName)) {
    throw new Error(`Printer "${printerName}" is not available.`);
  }

  const copies = Number(payload.copies ?? 1);
  if (!Number.isInteger(copies) || copies < 1 || copies > 10) {
    throw new Error('Copies must be a whole number between 1 and 10.');
  }

  const paperSize = asTrimmedString(payload.paperSize) || '4x6';
  if (!SUPPORTED_PAPER_SIZES.includes(paperSize)) {
    throw new Error(`Unsupported paper size: ${paperSize}.`);
  }

  const orientation = asTrimmedString(payload.orientation) || 'Portrait';
  if (!SUPPORTED_ORIENTATIONS.includes(orientation)) {
    throw new Error(`Unsupported orientation: ${orientation}.`);
  }

  return {
    jobId,
    imagePath,
    imageDataUrl,
    printerName,
    copies,
    paperSize,
    orientation,
    color: optionalBoolean(payload.color, true, 'Color mode'),
    borderless: optionalBoolean(payload.borderless, true, 'Borderless mode'),
  };
}

/** CSS @page length must be real units, not Electron's micron integers. */
function paperCssSize(paperSize, orientation = 'Portrait') {
  const microns = PAPER_SIZE_MICRONS[paperSize];
  if (!microns) return null;
  const width = `${(microns.width / 1000).toFixed(3)}mm`;
  const height = `${(microns.height / 1000).toFixed(3)}mm`;
  return orientation === 'Landscape' ? `${height} ${width}` : `${width} ${height}`;
}

/** Electron's webContents.print() uses micron integers for custom page sizes. */
function printPageSizeMicrons(paperSize, orientation = 'Portrait') {
  const microns = PAPER_SIZE_MICRONS[paperSize];
  if (!microns) return paperSize;
  return orientation === 'Landscape'
    ? { width: microns.height, height: microns.width }
    : { width: microns.width, height: microns.height };
}

function buildPrintOptions(payload) {
  const isLandscape = payload.orientation === 'Landscape';
  return {
    silent: true,
    printBackground: true,
    deviceName: payload.printerName,
    color: Boolean(payload.color),
    copies: payload.copies,
    landscape: isLandscape,
    pageSize: printPageSizeMicrons(payload.paperSize, payload.orientation),
    margins: payload.borderless
      ? { marginType: 'none' }
      : { marginType: 'printableArea' },
  };
}

function escapeHtmlAttribute(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Builds a small local HTML document that references the PNG by file URL. */
function buildPrintDocument({ imageUrl, paperSize, orientation, borderless }) {
  const cssSize = paperCssSize(paperSize, orientation) || `${paperSize} portrait`;
  const margin = borderless ? '0' : '4mm';
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: ${cssSize}; margin: ${margin}; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  img {
    max-width: 100%;
    max-height: 100%;
    width: 100%;
    height: 100%;
    object-fit: contain;
    image-rendering: high-quality;
  }
</style>
</head>
<body>
<img data-print-image src="${escapeHtmlAttribute(imageUrl)}" alt="Photobooth Print">
</body>
</html>`;
}

function readPngDimensions(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature)) {
    throw new Error('Print image must be a valid PNG file.');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Print image has invalid PNG dimensions.');
  }
  return { width, height };
}

function localFileUrl(absolutePath) {
  return pathToFileURL(absolutePath).href;
}

module.exports = {
  PAPER_SIZE_MICRONS,
  SUPPORTED_PAPER_SIZES,
  SUPPORTED_ORIENTATIONS,
  buildPrintDocument,
  buildPrintOptions,
  escapeHtmlAttribute,
  isValidPrintJobId,
  localFileUrl,
  paperCssSize,
  printPageSizeMicrons,
  readPngDimensions,
  validatePrintPayload,
};
