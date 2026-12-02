import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { INITIAL_TEMPLATES } from '../src/data/templatesData.js';
import {
  buildCompositionFingerprint,
  stableSerialize,
} from '../src/services/compositionState.js';
import {
  isCompositionDimensionValid,
  isCompositionPathInvalid,
  markInvalidComposition,
  readImageDimensionsFromDataUrl,
  repairInvalidCompositions,
} from '../src/services/compositionRepair.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const byId = (id) => INITIAL_TEMPLATES.find((template) => template.id === id);

function pngDataUrl(width, height) {
  const header = Buffer.alloc(24);
  header[0] = 0x89;
  header.write('PNG', 1, 'ascii');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return `data:image/png;base64,${header.toString('base64')}`;
}

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('image dimensions are read from PNG headers', () => {
  const dimensions = readImageDimensionsFromDataUrl(pngDataUrl(1200, 3600));
  assert.deepEqual(dimensions, { width: 1200, height: 3600 });
});

test('invalid saved composition dimensions are detected while valid sizes are preserved', () => {
  const single = byId('tpl-single');
  assert.equal(isCompositionDimensionValid(pngDataUrl(1200, 3600), single), false);
  assert.equal(isCompositionDimensionValid(pngDataUrl(1200, 1800), single), true);
  assert.equal(isCompositionDimensionValid(pngDataUrl(2400, 3600), single), true);
});

test('invalid composition paths are marked and can force regeneration', () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = fakeStorage();
  try {
    markInvalidComposition('SES-X/edited/bad.png', { reason: 'test' });
    assert.equal(isCompositionPathInvalid('SES-X/edited/bad.png'), true);
    assert.equal(isCompositionPathInvalid('SES-X/edited/good.png'), false);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});

test('repair regenerates invalid compositions from originals without deleting them', async () => {
  const invalidComposition = pngDataUrl(1200, 3600);
  const original = pngDataUrl(640, 480);
  const replacement = pngDataUrl(2400, 3600);

  const readPaths = [];
  let exportOptions = null;
  let savePayload = null;

  const session = {
    id: 7,
    sessionCode: 'SES-031622-559',
    template: { templateKey: 'tpl-single' },
    photos: [
      {
        photoOrder: 0,
        originalPath: 'SES-X/originals/shot-1.jpg',
        editedPath: 'SES-X/edited/bad.png',
      },
    ],
    printJobs: [],
  };

  const results = await repairInvalidCompositions({
    sessions: [session],
    templates: [byId('tpl-single')],
    editorConfig: { filterId: 'original' },
    readImage: async (storedPath) => {
      readPaths.push(storedPath);
      if (storedPath.includes('bad.png')) {
        return { exists: true, dataUrl: invalidComposition };
      }
      return { exists: true, dataUrl: original };
    },
    exportComposition: async (options) => {
      exportOptions = options;
      return { dataUrl: replacement, width: 2400, height: 3600 };
    },
    saveComposition: async (payload) => {
      savePayload = payload;
      return { editedPath: 'SES-X/edited/fixed.png' };
    },
    log: { info: () => {} },
  });

  assert.equal(results[0].status, 'repaired');
  assert.equal(readPaths.includes('SES-X/originals/shot-1.jpg'), true);
  assert.equal(exportOptions.format, 'image/png');
  assert.equal(exportOptions.scale, 2);
  assert.equal(exportOptions.capturedPhotos[0].dataUrl, original);
  assert.equal(savePayload.sessionId, 7);
  assert.doesNotMatch(
    source('src/services/compositionRepair.js'),
    /deleteStoredImage|unlink|deleteImage/
  );
});

test('valid saved compositions are left untouched', async () => {
  let exportCalls = 0;
  const results = await repairInvalidCompositions({
    sessions: [
      {
        id: 8,
        sessionCode: 'SES-VALID',
        template: { templateKey: 'tpl-single' },
        photos: [
          {
            photoOrder: 0,
            originalPath: 'SES-V/originals/shot-1.jpg',
            editedPath: 'SES-V/edited/good.png',
          },
        ],
        printJobs: [],
      },
    ],
    templates: [byId('tpl-single')],
    readImage: async () => ({ exists: true, dataUrl: pngDataUrl(1200, 1800) }),
    exportComposition: async () => {
      exportCalls += 1;
      return { dataUrl: pngDataUrl(2400, 3600) };
    },
    saveComposition: async () => ({ editedPath: 'should-not-be-used.png' }),
    log: { info: () => {} },
  });

  assert.equal(results[0].status, 'valid');
  assert.equal(exportCalls, 0);
});

test('composition fingerprints change for session, photo, template and edit changes', () => {
  const photo = { shotNumber: 1, dataUrl: pngDataUrl(10, 10) };
  const options = {
    template: byId('tpl-single'),
    capturedSlots: [photo],
    editorConfig: { filterId: 'original' },
    sessionId: 1,
  };

  const baseline = buildCompositionFingerprint(options);
  assert.equal(buildCompositionFingerprint(options), baseline);
  assert.notEqual(buildCompositionFingerprint({ ...options, sessionId: 2 }), baseline);
  assert.notEqual(
    buildCompositionFingerprint({ ...options, template: byId('tpl-2x2') }),
    baseline
  );
  assert.notEqual(
    buildCompositionFingerprint({ ...options, editorConfig: { filterId: 'bw' } }),
    baseline
  );
  assert.notEqual(
    buildCompositionFingerprint({
      ...options,
      editorConfig: { filterId: 'original', eventId: 'event-b' },
    }),
    baseline
  );
  assert.notEqual(
    buildCompositionFingerprint({
      ...options,
      capturedSlots: [{ ...photo, dataUrl: pngDataUrl(11, 11) }],
    }),
    baseline
  );
  assert.equal(
    stableSerialize({ b: 1, a: [{ d: 2, c: 3 }] }),
    stableSerialize({ a: [{ c: 3, d: 2 }], b: 1 })
  );
});

test('new sessions do not seed an automatic emoji sticker', () => {
  const context = source('src/features/booth/BoothSessionContext.jsx');
  assert.match(context, /stickers:\s*\[\]/);
  assert.doesNotMatch(context, /initial-crest|👑/);
});

test('print preview rejects stale exports and always prints a fresh PNG', () => {
  const printPage = source('src/pages/customer/PrintPreviewPage.jsx');
  const editorPage = source('src/pages/customer/PhotoEditorPage.jsx');

  assert.match(printPage, /finalExportIsCurrent/);
  assert.match(printPage, /format: 'image\/png'/);
  assert.match(printPage, /rendered = await exportCompositionImage/);
  assert.match(printPage, /isCompositionPathInvalid\(compositionPath\)/);
  assert.match(printPage, /fingerprint: compositionFingerprint/);
  assert.match(editorPage, /fingerprint: buildCompositionFingerprint/);
  assert.match(editorPage, /dbSession\?\.id \|\| activeDbSession\?\.id/);
  assert.doesNotMatch(printPage, /let dataUrlToPrint = finalExportedImage/);
});
