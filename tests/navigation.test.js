import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

const layout = source('src/layouts/CustomerLayout.jsx');
const app = source('src/App.jsx');
const welcome = source('src/pages/customer/WelcomePage.jsx');
const templatePage = source('src/pages/customer/TemplateSelectPage.jsx');
const cameraPage = source('src/pages/customer/CameraBoothPage.jsx');
const editorPage = source('src/pages/customer/PhotoEditorPage.jsx');
const printPage = source('src/pages/customer/PrintPreviewPage.jsx');

test('top customer step navigation is completely removed', () => {
  assert.doesNotMatch(layout, /BOOTH_STEPS/);
  assert.doesNotMatch(layout, /aria-label="Photobooth steps"/);
  assert.doesNotMatch(layout, /navigate\(step\.path\)/);
  assert.doesNotMatch(layout, />\s*1\.\s*Welcome</);
  assert.doesNotMatch(layout, />\s*2\.\s*Template</);
  assert.doesNotMatch(layout, />\s*3\.\s*Capture</);
  assert.doesNotMatch(layout, />\s*4\.\s*Customize</);
  assert.doesNotMatch(layout, />\s*5\.\s*Print</);
});

test('customer header keeps brand, event, fullscreen and admin controls', () => {
  assert.match(layout, /STUDIO_BRAND\.name/);
  assert.match(layout, /editorConfig\.eventName \|\| 'No active event'/);
  assert.match(layout, /toggleAppFullscreen\(\)/);
  assert.match(layout, /navigate\('\/admin\/login'\)/);
  assert.match(layout, />\s*Admin\s*</);
  assert.match(source('src/services/electronBridge.js'), /toggleAppFullscreen/);
});

test('workflow uses only page-level navigation buttons', () => {
  assert.match(welcome, /navigate\('\/booth\/templates'\)/);
  assert.match(templatePage, /navigate\('\/booth\/camera'\)/);
  assert.match(cameraPage, /navigate\('\/booth\/editor'\)/);
  assert.match(editorPage, /navigate\('\/booth\/print'\)/);
  assert.match(templatePage, /navigate\('\/booth'\)/);
});

test('print page keeps the active session and final composition', () => {
  assert.match(printPage, /navigate\('\/booth\/editor'\)/);
  assert.match(printPage, /handleNewSession/);
  const printSubmit = printPage.slice(
    printPage.indexOf('const handlePrintSubmit'),
    printPage.indexOf('const handleDownloadCopy')
  );
  assert.doesNotMatch(printSubmit, /resetSession\(\)/);
  assert.doesNotMatch(printSubmit, /navigate\('\/booth'\)/);
});

test('admin routing, sidebar shell and authentication are preserved', () => {
  assert.match(app, /\/admin\/login/);
  assert.match(app, /path="\/admin"/);
  assert.match(app, /path="dashboard"/);
  assert.match(app, /ProtectedAdminRoute/);
  assert.match(app, /AdminLayout/);
  assert.match(source('src/layouts/AdminLayout.jsx'), /Admin/);
  assert.match(source('src/components/auth/ProtectedAdminRoute.jsx'), /dbBridge\.getSession/);
});

test('regression: camera, printing, database and export features remain wired', () => {
  assert.match(source('src/features/camera/CameraContext.jsx'), /getUserMedia/);
  assert.match(cameraPage, /captureFrameFromVideo/);
  assert.match(cameraPage, /photoOrder: slotIndex/);
  assert.match(source('electron/ipc/printerIpc.cjs'), /getPrintersAsync/);
  assert.match(printPage, /sendPrintImage/);
  assert.match(source('electron/ipc/databaseIpc.cjs'), /db:createSession/);
  assert.match(source('src/features/booth/BoothSessionContext.jsx'), /ensureDbSession/);
  assert.match(editorPage, /exportCompositionImage/);
  assert.match(printPage, /exportCompositionImage/);
});

test('new sessions clear all previous-session state', () => {
  const context = source('src/features/booth/BoothSessionContext.jsx');
  const reset = context.slice(
    context.indexOf('const resetSession'),
    context.indexOf('useEffect(() => {\n    if (!selectedTemplate) return;')
  );
  assert.match(reset, /clearSessionArtifacts\(\)/);
  const clear = context.slice(
    context.indexOf('const clearSessionArtifacts'),
    context.indexOf('const resetEditorHistory')
  );
  assert.match(clear, /setActiveDbSession\(null\)/);
  assert.match(clear, /setCapturedSlotsRaw\(\[\]\)/);
  assert.match(clear, /setCompositionPath\(null\)/);
  assert.match(clear, /invalidateExport\(\)/);
});
