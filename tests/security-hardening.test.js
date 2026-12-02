import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { createAllowedOriginChecker } = require('../electron/services/originPolicy.cjs');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

const appPath = path.join(os.tmpdir(), 'lumina-origin-test', 'app');
const appFileUrl = (relativePath) => pathToFileURL(path.join(appPath, relativePath)).href;
const outsideFileUrl = pathToFileURL(
  path.join(os.tmpdir(), 'lumina-origin-test', 'evil', 'index.html')
).href;

test('production file origins are constrained to the installed app directory', () => {
  const check = createAllowedOriginChecker({ isDev: false, appPath });

  assert.equal(check(appFileUrl('dist/index.html')), true);
  assert.equal(check(`${appFileUrl('dist/index.html')}#/booth`), true);
  assert.equal(check(`${appFileUrl('dist/index.html')}?v=1`), true);
  assert.equal(check(appFileUrl('dist/assets/app.js')), true);

  assert.equal(check(outsideFileUrl), false);
  assert.equal(check(appFileUrl('../evil/index.html')), false);
  assert.equal(check(pathToFileURL(appPath).href), false);
  assert.equal(check('file:///C:/Windows/System32/notepad.exe'), false);
  assert.equal(check('file://server/share/lumina/dist/index.html'), false);
  assert.equal(check('http://127.0.0.1:5173/'), false);
  assert.equal(check('javascript:alert(1)'), false);
  assert.equal(check('not a url'), false);
  assert.equal(check(''), false);
  assert.equal(check(null), false);
  assert.equal(check(undefined), false);
  assert.equal(check(123), false);
  assert.equal(check(`${appFileUrl('dist/index.html')}%00.png`), false);
});

test('production file origins tolerate a trailing app-path separator', () => {
  const check = createAllowedOriginChecker({
    isDev: false,
    appPath: `${appPath}${path.sep}`,
  });
  assert.equal(check(appFileUrl('dist/index.html')), true);
  assert.equal(check(outsideFileUrl), false);
});

test('production file origins are case-insensitive on Windows', { skip: process.platform !== 'win32' }, () => {
  const check = createAllowedOriginChecker({ isDev: false, appPath });
  const upperCaseUrl = pathToFileURL(
    path.join(appPath.toUpperCase(), 'dist', 'index.html')
  ).href;
  assert.equal(check(upperCaseUrl), true);
});

test('development origins are limited to the exact Vite origin', () => {
  const check = createAllowedOriginChecker({
    isDev: true,
    devServerUrl: 'http://127.0.0.1:5173',
    appPath,
  });

  assert.equal(check('http://127.0.0.1:5173/#/booth'), true);
  assert.equal(check('http://127.0.0.1:5173/assets/app.js'), true);
  assert.equal(check('http://127.0.0.1:5173?x=1'), true);

  assert.equal(check('http://127.0.0.1:5173.evil.example/'), false);
  assert.equal(check('http://127.0.0.1:51730/'), false);
  assert.equal(check('https://127.0.0.1:5173/'), false);
  assert.equal(check('http://127.0.0.1:5173@evil.example/'), false);
  assert.equal(check('http://user:pass@127.0.0.1:5173/'), false);
  assert.equal(check(appFileUrl('dist/index.html')), false);
  assert.equal(check('file:///C:/Windows/System32/notepad.exe'), false);
});

test('invalid development configuration fails closed', () => {
  const invalid = createAllowedOriginChecker({
    isDev: true,
    devServerUrl: 'not-a-url',
    appPath,
  });
  assert.equal(invalid('http://127.0.0.1:5173/'), false);

  const missing = createAllowedOriginChecker({ isDev: true, appPath });
  assert.equal(missing('http://127.0.0.1:5173/'), false);
});

test('origin policy uses normalized file-path containment, not string prefixes', () => {
  const policy = source('electron/services/originPolicy.cjs');
  assert.match(policy, /fileURLToPath/);
  assert.match(policy, /path\.relative/);
  assert.doesNotMatch(policy, /targetUrl\.startsWith/);
});

test('browser preview never grants administrator access', () => {
  const guard = source('src/components/auth/ProtectedAdminRoute.jsx');
  assert.match(guard, /desktop-required/);
  assert.match(guard, /Desktop application required/);

  const unavailableBranch = guard.slice(
    guard.indexOf('if (!dbBridge.isAvailable())'),
    guard.indexOf('try {')
  );
  assert.doesNotMatch(unavailableBranch, /setStatus\('authed'\)/);
});

test('main process pins the legacy user-data folder before the single-instance lock', () => {
  const main = source('electron/main.cjs');
  assert.match(main, /app\.setPath\('userData'/);
  assert.match(main, /photobooth-system/);
  assert.ok(
    main.indexOf("app.setPath('userData'") < main.indexOf('app.requestSingleInstanceLock')
  );
});

test('admin recovery pins the same legacy user-data folder', () => {
  const recovery = source('electron/recoverAdmin.cjs');
  assert.match(recovery, /app\.setPath\('userData'/);
  assert.match(recovery, /photobooth-system|packageName/);
});
