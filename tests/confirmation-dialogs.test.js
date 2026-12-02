import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  backToCameraMessage,
  backToEditorMessage,
  countCapturedPhotos,
  leaveBoothMessage,
  photoLossMessage,
  sessionResetMessage,
} from '../src/services/confirmationMessages.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

function between(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

const photo = (id) => ({
  dataUrl: `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB${id}`,
});

test('captured photo count excludes simulated and invalid slots', () => {
  assert.equal(
    countCapturedPhotos([photo(1), null, { mode: 'simulated' }, {}, { dataUrl: 'data:image/png;base64,' }]),
    1
  );
  assert.equal(countCapturedPhotos(null), 0);
});

test('destructive warnings name the photo count and action', () => {
  assert.match(photoLossMessage(1, 'change the template'), /^1 captured photo/);
  assert.match(photoLossMessage(4, 'retake all photos'), /^4 captured photos/);
  assert.match(photoLossMessage(4, 'change the template'), /when you change the template/);
  assert.match(photoLossMessage(1, 'change the template'), /cannot be undone/);
});

test('session and navigation warnings mention what will be lost', () => {
  assert.match(sessionResetMessage(3), /3 captured photos/);
  assert.match(sessionResetMessage(0), /session, edits and print-ready image/);
  assert.match(leaveBoothMessage(2), /2 captured photos/);
  assert.match(leaveBoothMessage(0), /edits that were not printed/);
  assert.match(backToCameraMessage(2), /print-ready image/);
  assert.match(backToEditorMessage(2), /print preview/);
});

test('shared confirmation dialog exposes cancel, confirm and alert semantics', () => {
  const dialog = source('src/components/ui/ConfirmDialog.jsx');
  assert.match(dialog, /role="alertdialog"/);
  assert.match(source('src/components/ui/UiComponents.jsx'), /aria-modal="true"/);
  assert.match(dialog, /onCancel/);
  assert.match(dialog, /onConfirm/);
  assert.match(dialog, /cancelLabel/);
  assert.match(dialog, /confirmLabel/);

  const hook = source('src/hooks/useConfirmDialog.js');
  assert.match(hook, /return new Promise/);
  assert.match(hook, /current\.resolve\(result\)/);
});

test('template switching and back navigation ask before discarding photos', () => {
  const page = source('src/pages/customer/TemplateSelectPage.jsx');
  const select = between(page, 'const handleSelect', 'const handleBackToWelcome');
  const back = between(page, 'const handleBackToWelcome', '\n  return (');

  assert.match(select, /await confirm\(/);
  assert.match(select, /getTemplateSwitchImpact\(capturedSlots, template\)/);
  assert.match(select, /templateSwitchMessage\(/);
  assert.match(select, /if \(!confirmed\) return/);
  assert.match(back, /await confirm\(/);
  assert.match(back, /photoLossMessage\(photoCount/);
});

test('capture retakes and template change ask before removing pictures', () => {
  const page = source('src/pages/customer/CameraBoothPage.jsx');
  const single = between(page, 'const handleRetakeSingle', 'const handleRetakeAll');
  const all = between(page, 'const handleRetakeAll', 'const handleChangeTemplate');
  const change = between(page, 'const handleChangeTemplate', '\n  return (');

  assert.match(single, /await confirm\(/);
  assert.match(single, /photoLossMessage\(1/);
  assert.match(all, /await confirm\(/);
  assert.match(all, /photoLossMessage\(photoCount/);
  assert.match(change, /await confirm\(/);
  assert.match(change, /templateChangeNoticeMessage\(\)/);
});

test('editor resets and back navigation ask before discarding work', () => {
  const page = source('src/pages/customer/PhotoEditorPage.jsx');
  const stickers = between(page, 'const handleRemoveStickers', 'const handleResetEdits');
  const reset = between(page, 'const handleResetEdits', 'const handleBackToCamera');
  const back = between(page, 'const handleBackToCamera', '\n  return (');

  assert.match(stickers, /await confirm\(/);
  assert.match(reset, /await confirm\(/);
  assert.match(reset, /resetEdits\(\)/);
  assert.match(back, /backToCameraMessage\(photoCount\)/);
});

test('print actions, new session and back navigation are confirmed', () => {
  const page = source('src/pages/customer/PrintPreviewPage.jsx');
  const print = between(page, 'const handlePrintSubmit', 'const handleDownloadCopy');
  const back = between(page, 'const handleBackToEditor', 'const handleNewSession');
  const reset = between(page, 'const handleNewSession', '\n  return (');

  assert.match(print, /await confirm\(/);
  assert.match(print, /Send this print job/);
  assert.match(back, /backToEditorMessage\(photoCount\)/);
  assert.match(reset, /sessionResetMessage\(photoCount\)/);
  assert.match(reset, /resetSession\(\)/);
});

test('leaving the booth through the Admin button is confirmed', () => {
  const layout = source('src/layouts/CustomerLayout.jsx');
  assert.match(layout, /useConfirmDialog/);
  assert.match(layout, /leaveBoothMessage\(photoCount\)/);
  assert.match(layout, /onClick={handleAdminNavigation}/);
  assert.doesNotMatch(layout, /onClick=\{\(\) => navigate\('\/admin\/login'\)\}/);
});

test('start from Welcome asks before resetting an existing session', () => {
  const page = source('src/pages/customer/WelcomePage.jsx');
  assert.match(page, /sessionResetMessage\(photoCount\)/);
  assert.match(page, /await confirm\(/);
});

test('expensive admin actions are confirmed', () => {
  const settings = source('src/pages/admin/SettingsPage.jsx');
  assert.match(settings, /Run a hardware test print/);
  assert.match(settings, /Restore database backup/);
  assert.equal((settings.match(/await confirm\(/g) || []).length >= 2, true);

  const templates = source('src/pages/admin/TemplatesPage.jsx');
  assert.match(templates, /Deactivate this template/);
  assert.match(templates, /await confirm\(/);
});

test('existing admin delete confirmations are preserved', () => {
  assert.match(source('src/pages/admin/EventsPage.jsx'), /Delete Event/);
  assert.match(source('src/pages/admin/GalleryPage.jsx'), /Delete Photo/);
  assert.match(source('src/pages/admin/TemplatesPage.jsx'), /Delete Template/);
});

test('no destructive action uses the blocking browser confirm', () => {
  const files = [
    'src/pages/customer/WelcomePage.jsx',
    'src/pages/customer/TemplateSelectPage.jsx',
    'src/pages/customer/CameraBoothPage.jsx',
    'src/pages/customer/PhotoEditorPage.jsx',
    'src/pages/customer/PrintPreviewPage.jsx',
    'src/layouts/CustomerLayout.jsx',
    'src/pages/admin/SettingsPage.jsx',
    'src/pages/admin/TemplatesPage.jsx',
  ];

  for (const file of files) {
    assert.doesNotMatch(source(file), /window\.confirm/);
  }
});
