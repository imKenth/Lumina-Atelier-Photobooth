import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildCanvasFilterString } from '../src/services/canvasExportEngine.js';
import { PHOTO_FILTERS } from '../src/data/editorAssets.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('filter ids map to the same CSS filter vocabulary in canvas exports', () => {
  const get = (id) => {
    const filter = PHOTO_FILTERS.find((item) => item.id === id);
    return buildCanvasFilterString(filter.adjustments, filter.id);
  };

  assert.match(get('bw'), /grayscale\(100%\)/);
  assert.match(get('vintage'), /sepia\(35%\)/);
  assert.match(get('cool'), /hue-rotate\(185deg\)/);
  assert.match(get('warm'), /sepia\(20%\)/);

  const original = get('original');
  assert.match(original, /brightness\(/);
  assert.match(original, /contrast\(/);
  assert.match(original, /saturate\(/);
  assert.doesNotMatch(original, /grayscale|sepia|hue-rotate/);
});

test('DOM preview uses the shared canvas renderer instead of its own config keys', () => {
  const preview = source('src/components/customer/PhotoStripPreview.jsx');
  assert.match(preview, /renderTemplateCompositionToCanvas/);
  assert.match(preview, /capturedPhotos: capturedSlots/);
  assert.match(preview, /editorConfig,/);
  assert.doesNotMatch(preview, /BOOTH_BORDERS/);
  assert.doesNotMatch(preview, /BOOTH_FILTERS/);
  assert.doesNotMatch(preview, /editorConfig\.borderId/);
  assert.doesNotMatch(preview, /editorConfig\.stickerId/);
});

test('canvas clearing no longer punches transparent holes into photo slots', () => {
  const engine = source('src/services/canvasExportEngine.js');
  assert.doesNotMatch(engine, /clearRect\(slotX/);
  assert.match(engine, /normalizeTemplate\(template\)/);
  assert.match(engine, /buildCanvasFilterString\(\s*editorConfig\.adjustments/);
});

test('print uses the freshly exported composition image', () => {
  const printPage = source('src/pages/customer/PrintPreviewPage.jsx');
  assert.match(printPage, /rendered = await exportCompositionImage/);
  assert.match(printPage, /const dataUrlToPrint = rendered\.dataUrl/);
  assert.match(printPage, /imagePath: savedCompPath \|\| null/);
  assert.match(printPage, /imageDataUrl: savedCompPath \? null : dataUrlToPrint/);
  assert.doesNotMatch(printPage, /let dataUrlToPrint = finalExportedImage/);
});

test('every composition input invalidates the previous export', () => {
  const context = source('src/features/booth/BoothSessionContext.jsx');
  assert.match(context, /const invalidateExport[\s\S]*setFinalExportedImage\(null\)/);
  assert.match(context, /const invalidateExport[\s\S]*setCompositionPath\(null\)/);
  assert.match(context, /const updateCapturedSlots[\s\S]*invalidateExport\(\)/);
  assert.match(context, /const setEditorConfig[\s\S]*invalidateExport\(\)/);
  assert.match(context, /const undo[\s\S]*invalidateExport\(\)/);
  assert.match(context, /const redo[\s\S]*invalidateExport\(\)/);
  assert.match(context, /const resetEdits[\s\S]*invalidateExport\(\)/);
  assert.match(context, /const resetSession[\s\S]*clearSessionArtifacts\(\)/);
  assert.match(context, /const applyTemplateChange[\s\S]*reconcileCapturedSlots\(capturedSlotsRef\.current, template\)/);
  assert.match(context, /const selectTemplate[\s\S]*applyTemplateChange\(nextTemplate\)/);
});

test('template and session changes clear stale sessions and photo slots', () => {
  const context = source('src/features/booth/BoothSessionContext.jsx');
  assert.match(context, /reconcileCapturedSlots\(next, template\)/);
  assert.match(context, /templateFingerprint\(selectedTemplate\)/);
  assert.match(context, /clearSessionArtifacts\(\)/);
  assert.match(context, /sessionCreationRef\.current/);
});
