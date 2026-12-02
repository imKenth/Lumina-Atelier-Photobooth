import { normalizeTemplate } from './templateLayout.js';

/**
 * Safe repair for legacy saved compositions whose pixel dimensions no longer
 * match their template. Pure helpers are testable in Node; the async repair
 * runner uses injected Electron/storage/canvas functions so it never touches
 * original captured photos directly.
 */

const INVALID_MARKER_KEY = 'lumina.invalidCompositions.v1';
const REPAIR_RUN_KEY = 'lumina.compositionRepair.v1';
const REPAIR_VERSION = 1;

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function getStorage() {
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

function readJson(key, fallback) {
  const storage = getStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is best-effort; repair itself must still work.
  }
}

function dataUrlToBytes(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/[a-z0-9.+-]+;base64,(.+)$/i);
  if (!match) return null;

  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function readJpegDimensions(bytes) {
  let offset = 2;
  while (offset < bytes.length - 9) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2) break;

    if (JPEG_SOF_MARKERS.has(marker)) {
      return {
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
      };
    }
    offset += 2 + length;
  }
  return null;
}

function readWebpDimensions(bytes) {
  if (bytes.length < 30) return null;
  const chunk = String.fromCharCode(...bytes.slice(12, 16));

  if (chunk === 'VP8X') {
    return {
      width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
      height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
    };
  }

  if (chunk === 'VP8 ') {
    return {
      width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
      height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
    };
  }

  if (chunk === 'VP8L') {
    const bits = bytes[21] + (bytes[22] << 8) + (bytes[23] << 16) + (bytes[24] << 24);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }

  return null;
}

export function readImageDimensionsFromDataUrl(dataUrl) {
  const bytes = dataUrlToBytes(dataUrl);
  if (!bytes || bytes.length < 24) return null;

  // PNG IHDR
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return {
      width: (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19],
      height: (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23],
    };
  }

  // JPEG SOF marker
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return readJpegDimensions(bytes);

  // WebP RIFF container
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return readWebpDimensions(bytes);
  }

  return null;
}

export function acceptedCompositionDimensions(template) {
  const safe = normalizeTemplate(template);
  if (!safe) return [];
  return [`${safe.width}x${safe.height}`, `${safe.width * 2}x${safe.height * 2}`];
}

export function isCompositionDimensionValid(dataUrl, template) {
  const dimensions = readImageDimensionsFromDataUrl(dataUrl);
  if (!dimensions || !Number.isFinite(dimensions.width) || !Number.isFinite(dimensions.height)) {
    return false;
  }
  return acceptedCompositionDimensions(template).includes(
    `${dimensions.width}x${dimensions.height}`
  );
}

export function getInvalidCompositionMarkers() {
  const markers = readJson(INVALID_MARKER_KEY, {});
  return markers && typeof markers === 'object' && !Array.isArray(markers) ? markers : {};
}

export function isCompositionPathInvalid(storedPath) {
  if (!storedPath) return false;
  return Boolean(getInvalidCompositionMarkers()[storedPath]);
}

export function markInvalidComposition(storedPath, details = {}) {
  if (!storedPath) return;
  const markers = getInvalidCompositionMarkers();
  markers[storedPath] = {
    ...details,
    markedAt: new Date().toISOString(),
  };
  writeJson(INVALID_MARKER_KEY, markers);
}

export function clearInvalidComposition(storedPath) {
  if (!storedPath) return;
  const markers = getInvalidCompositionMarkers();
  if (!markers[storedPath]) return;
  delete markers[storedPath];
  writeJson(INVALID_MARKER_KEY, markers);
}

export function shouldRunCompositionRepair() {
  const state = readJson(REPAIR_RUN_KEY, null);
  return !state || state.version !== REPAIR_VERSION;
}

export function markRepairRun(results = []) {
  writeJson(REPAIR_RUN_KEY, {
    version: REPAIR_VERSION,
    ranAt: new Date().toISOString(),
    repaired: results.filter((result) => result.status === 'repaired').length,
    invalid: results.filter((result) => result.status === 'invalid').length,
  });
}

function mapTemplates(templates = []) {
  const map = new Map();
  for (const rawTemplate of templates) {
    const template = normalizeTemplate(rawTemplate);
    if (!template) continue;
    map.set(template.templateKey, template);
    map.set(String(template.id), template);
    map.set(String(rawTemplate?.id), template);
  }
  return map;
}

function collectCompositionPaths(session) {
  const paths = new Set();
  for (const photo of session?.photos || []) {
    if (photo?.editedPath) paths.add(photo.editedPath);
  }
  for (const job of session?.printJobs || []) {
    if (job?.compositionPath) paths.add(job.compositionPath);
  }
  return [...paths];
}

async function loadOriginalPhotos(session, template, readImage) {
  const photos = (session?.photos || [])
    .slice()
    .sort((a, b) => Number(a?.photoOrder || 0) - Number(b?.photoOrder || 0));

  const capturedPhotos = Array.from({ length: template.shots }, () => null);
  let available = 0;

  for (const photo of photos) {
    const order = Number(photo?.photoOrder || 0);
    if (order < 0 || order >= template.shots) continue;

    let original;
    try {
      original = await readImage(photo.originalPath);
    } catch (err) {
      original = { exists: false, error: err };
    }
    if (!original?.exists || !original.dataUrl) continue;

    capturedPhotos[order] = {
      shotNumber: order + 1,
      dataUrl: original.dataUrl,
    };
    available += 1;
  }

  return { capturedPhotos, available };
}

/**
 * Detects invalid saved compositions and regenerates them from originals when
 * possible. Valid images are left untouched; impossible repairs are marked so
 * Print Preview forces a fresh export before printing.
 */
export async function repairInvalidCompositions({
  sessions = [],
  templates = [],
  editorConfig = {},
  readImage,
  saveComposition,
  exportComposition,
  log = console,
}) {
  const templateMap = mapTemplates(templates);
  const results = [];

  for (const session of sessions) {
    const template =
      templateMap.get(session?.template?.templateKey) ||
      templateMap.get(session?.templateKey) ||
      templateMap.get(String(session?.templateId));

    if (!template) {
      results.push({
        status: 'skipped',
        sessionCode: session?.sessionCode,
        reason: 'template-not-found',
      });
      continue;
    }

    for (const storedPath of collectCompositionPaths(session)) {
      let savedImage = { exists: false, dataUrl: null };
      try {
        savedImage = await readImage(storedPath);
      } catch (err) {
        results.push({
          status: 'skipped',
          sessionCode: session?.sessionCode,
          path: storedPath,
          reason: `read-failed: ${err.message || err}`,
        });
        continue;
      }

      if (!savedImage?.exists || !savedImage.dataUrl) {
        results.push({
          status: 'skipped',
          sessionCode: session?.sessionCode,
          path: storedPath,
          reason: 'composition-file-missing',
        });
        continue;
      }

      const detectedDimensions = readImageDimensionsFromDataUrl(savedImage.dataUrl);
      if (isCompositionDimensionValid(savedImage.dataUrl, template)) {
        clearInvalidComposition(storedPath);
        results.push({
          status: 'valid',
          sessionCode: session?.sessionCode,
          path: storedPath,
          dimensions: detectedDimensions,
        });
        continue;
      }

      const { capturedPhotos, available } = await loadOriginalPhotos(session, template, readImage);
      if (available === 0) {
        markInvalidComposition(storedPath, {
          sessionCode: session?.sessionCode,
          reason: 'originals-unavailable',
          detectedDimensions,
        });
        results.push({
          status: 'invalid',
          sessionCode: session?.sessionCode,
          path: storedPath,
          reason: 'originals-unavailable',
          detectedDimensions,
        });
        continue;
      }

      try {
        const rendered = await exportComposition({
          template,
          capturedPhotos,
          editorConfig,
          format: 'image/png',
          scale: 2,
        });
        const saved = await saveComposition({
          sessionId: session.id,
          dataUrl: rendered.dataUrl,
        });

        if (saved?.editedPath) clearInvalidComposition(saved.editedPath);
        markInvalidComposition(storedPath, {
          sessionCode: session?.sessionCode,
          reason: 'regenerated',
          replacement: saved?.editedPath || null,
          detectedDimensions,
        });

        results.push({
          status: 'repaired',
          sessionCode: session?.sessionCode,
          path: storedPath,
          replacement: saved?.editedPath || null,
          detectedDimensions,
        });
      } catch (err) {
        markInvalidComposition(storedPath, {
          sessionCode: session?.sessionCode,
          reason: `regenerate-failed: ${err.message || err}`,
          detectedDimensions,
        });
        results.push({
          status: 'invalid',
          sessionCode: session?.sessionCode,
          path: storedPath,
          reason: `regenerate-failed: ${err.message || err}`,
          detectedDimensions,
        });
      }
    }
  }

  const summary = {
    repaired: results.filter((result) => result.status === 'repaired').length,
    invalid: results.filter((result) => result.status === 'invalid').length,
    valid: results.filter((result) => result.status === 'valid').length,
    skipped: results.filter((result) => result.status === 'skipped').length,
  };
  if (typeof log?.info === 'function') log.info('[CompositionRepair] completed', summary, results);

  return results;
}
