import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { validateCanvasDimensions } from '../src/services/canvasSafety.js';
import { runSingleFlight } from '../src/services/singleFlight.js';
import { restoreCapturedPhotoSlots } from '../src/services/sessionRecovery.js';
import { INITIAL_TEMPLATES } from '../src/data/templatesData.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const databaseIpcSource = readFileSync(
  new URL('../electron/ipc/databaseIpc.cjs', import.meta.url),
  'utf8'
);
const { recordPrintSuccess, hasPrintSuccess, consumePrintSuccess } = require(
  '../electron/services/printProof.cjs'
);
const {
  swapDatabaseFileWithRollback,
  validateBackupFolder,
  writeBackupManifest,
  buildPhotoFileChecksums,
} = require('../electron/services/backupService.cjs');
const {
  assertSessionCanAcceptPhotos,
  assertSessionCanComplete,
  assertSessionHasCompletePhotos,
  isInterruptedSession,
  validateInterruptedSessionForResume,
} = require('../electron/services/sessionLifecycle.cjs');

function withTempDirectory(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-phase8-'));
  const cleanup = () => fs.rmSync(directory, { recursive: true, force: true });
  try {
    const result = run(directory);
    if (result && typeof result.then === 'function') {
      return result.finally(cleanup);
    }
    cleanup();
    return result;
  } catch (error) {
    cleanup();
    throw error;
  }
}

function createDatabase(filePath, value) {
  const database = new DatabaseSync(filePath);
  database.exec('CREATE TABLE state (value TEXT NOT NULL);');
  database.prepare('INSERT INTO state (value) VALUES (?);').run(value);
  database.close();
}

function readDatabaseValue(filePath) {
  const database = new DatabaseSync(filePath, { readOnly: true });
  try {
    return database.prepare('SELECT value FROM state;').get().value;
  } finally {
    database.close();
  }
}

async function verifySqliteDatabase(filePath) {
  const database = new DatabaseSync(filePath, { readOnly: true });
  try {
    assert.equal(database.prepare('PRAGMA quick_check;').get().quick_check, 'ok');
  } finally {
    database.close();
  }
}

test('canvas dimensions reject invalid, oversized, and unsafe export scales', () => {
  assert.deepEqual(validateCanvasDimensions(1200, 1800, 2), {
    width: 2400,
    height: 3600,
  });
  for (const [width, height, scale] of [
    [0, 1800, 1],
    [-1, 1800, 1],
    [Number.NaN, 1800, 1],
    [1200, Number.POSITIVE_INFINITY, 1],
    [1200, 1800, 4],
    [8192, 8192, 1],
  ]) {
    assert.throws(() => validateCanvasDimensions(width, height, scale));
  }
});

test('single-flight session creation coalesces duplicate actions by scope', async () => {
  const ref = { current: null };
  let createCount = 0;
  let release;
  const operation = () => {
    createCount += 1;
    return new Promise((resolve) => {
      release = resolve;
    });
  };

  const first = runSingleFlight(ref, 'template:event:customer', operation);
  const second = runSingleFlight(ref, 'template:event:customer', operation);
  await Promise.resolve();
  assert.equal(createCount, 1);
  release({ id: 8 });
  assert.deepEqual(await Promise.all([first, second]), [{ id: 8 }, { id: 8 }]);
  assert.equal(ref.current, null);
});

test('session lifecycle rejects incomplete completion and prevents reopening completed sessions', () => {
  const session = { id: 4, sessionStatus: 'Active' };
  const template = { shots: 3 };
  const photos = [
    { photoOrder: 0, originalPath: 'session/original-1.jpg' },
    { photoOrder: 1, originalPath: 'session/original-2.jpg' },
    { photoOrder: 2, originalPath: 'session/original-3.jpg' },
  ];

  assert.doesNotThrow(() => assertSessionCanAcceptPhotos(session));
  assert.throws(
    () => assertSessionHasCompletePhotos(photos.slice(0, 2), template),
    /slot 3 of 3 is missing/
  );
  assert.throws(
    () => assertSessionCanComplete({
      session,
      photos,
      template,
      hasCompletedPrintJob: false,
    }),
    /until a print job succeeds/
  );
  assert.deepEqual(
    assertSessionCanComplete({
      session,
      photos,
      template,
      hasCompletedPrintJob: true,
    }),
    { alreadyCompleted: false }
  );
  assert.deepEqual(
    assertSessionCanComplete({
      session: { ...session, sessionStatus: 'Completed' },
      photos: [],
      template,
      hasCompletedPrintJob: false,
    }),
    { alreadyCompleted: true }
  );
  assert.throws(
    () => assertSessionCanAcceptPhotos({ sessionStatus: 'Completed' }),
    /cannot be added/
  );
  assert.throws(
    () => assertSessionCanAcceptPhotos({ sessionStatus: 'Abandoned' }),
    /cannot be added/
  );
});

test('old active sessions are identified as interrupted without changing their status', () => {
  const oldSession = {
    sessionStatus: 'Active',
    startedAt: new Date('2026-12-01T00:00:00Z'),
  };
  assert.equal(isInterruptedSession(oldSession, Date.parse('2026-12-02T00:00:00Z')), true);
  assert.equal(isInterruptedSession({ ...oldSession, sessionStatus: 'Completed' }), false);
  assert.equal(oldSession.sessionStatus, 'Active');
});

test('interrupted-session recovery preserves identity and exact captured slot assignments', () => {
  const session = {
    id: 19,
    sessionCode: 'SES-RECOVER',
    sessionStatus: 'Active',
    startedAt: new Date('2026-12-01T10:00:00Z'),
    customerId: 7,
    eventId: 8,
    template: {
      shots: 4,
      configuration: JSON.stringify({ slots: [{}, {}, {}, {}] }),
    },
    photos: [
      { photoOrder: 3, originalPath: 'session/shot-4.png' },
      { photoOrder: 1, originalPath: 'session/shot-2.png' },
    ],
  };
  const recovery = validateInterruptedSessionForResume({
    session,
    applicationStartedAt: Date.parse('2026-12-02T10:00:00Z'),
    resolvePhoto: (storedPath) => ({
      absolutePath: storedPath,
      buffer: Buffer.from('validated-photo'),
      mimeType: 'image/png',
    }),
    decodePhoto: () => ({ width: 640, height: 480 }),
  });

  assert.equal(recovery.session.id, 19);
  assert.equal(recovery.session.customerId, 7);
  assert.equal(recovery.session.eventId, 8);
  assert.deepEqual(recovery.photos.map((photo) => photo.photoOrder), [1, 3]);
  assert.equal(recovery.photos[0].dataUrl, `data:image/png;base64,${Buffer.from('validated-photo').toString('base64')}`);
  assert.throws(
    () => validateInterruptedSessionForResume({
      session: { ...session, sessionStatus: 'Completed' },
      applicationStartedAt: Date.parse('2026-12-02T10:00:00Z'),
      resolvePhoto: () => {},
      decodePhoto: () => {},
    }),
    /Only active sessions/
  );
  assert.throws(
    () => validateInterruptedSessionForResume({
      session: { ...session, photos: [session.photos[0], { ...session.photos[1], photoOrder: 3 }] },
      applicationStartedAt: Date.parse('2026-12-02T10:00:00Z'),
      resolvePhoto: () => ({
        absolutePath: 'session/shot.png',
        buffer: Buffer.from('validated-photo'),
        mimeType: 'image/png',
      }),
      decodePhoto: () => ({ width: 640, height: 480 }),
    }),
    /duplicate photo-slot/
  );
  assert.throws(
    () => validateInterruptedSessionForResume({
      session,
      applicationStartedAt: Date.parse('2026-12-01T09:00:00Z'),
      now: Date.parse('2026-12-01T10:30:00Z'),
      resolvePhoto: () => {},
      decodePhoto: () => {},
    }),
    /not (?:been )?interrupted/
  );
});

test('renderer recovery puts original images into exact slots and rejects placeholders or corruption', async () => {
  const template = INITIAL_TEMPLATES.find((item) => item.id === 'tpl-2x2');
  const dataUrl = `data:image/png;base64,${Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
  ]).toString('base64')}`;
  const slots = await restoreCapturedPhotoSlots(
    template,
    [{ photoOrder: 2, dataUrl, timestamp: '2026-12-01T10:00:00Z' }],
    async () => ({ width: 640, height: 480 })
  );
  assert.equal(slots.length, 4);
  assert.equal(slots[0], null);
  assert.equal(slots[2].shotNumber, 3);
  assert.equal(slots[2].dataUrl, dataUrl);
  assert.equal(slots[3], null);

  await assert.rejects(
    restoreCapturedPhotoSlots(template, [{ photoOrder: 0, dataUrl: 'placeholder' }]),
    /not a real image/
  );
  await assert.rejects(
    restoreCapturedPhotoSlots(template, [{ photoOrder: 0, dataUrl }], async () => {
      throw new Error('decode failure');
    }),
    /corrupted/
  );
  await assert.rejects(
    restoreCapturedPhotoSlots(template, [
      { photoOrder: 0, dataUrl },
      { photoOrder: 0, dataUrl },
    ], async () => ({ width: 1, height: 1 })),
    /duplicate/
  );
});

test('administrator credentials and sensitive IPC operations stay protected', () => {
  assert.match(databaseIpcSource, /bcrypt\.hash\((?:password|newPassword), 10\)/);
  assert.match(databaseIpcSource, /bcrypt\.compare\(password, user\.passwordHash\)/);
  for (const channel of ['db:listSessions', 'db:backupAll', 'db:restoreAll']) {
    const handler = databaseIpcSource.match(
      new RegExp(`ipcMain\\.handle\\('${channel}'[\\s\\S]{0,700}?assertAdminAuth\\(\\);`)
    );
    assert.ok(handler, `${channel} must require administrator authentication`);
  }
  assert.match(databaseIpcSource, /maintenanceInProgress = operation/);
  assert.match(databaseIpcSource, /await waitForActiveRequests\(\)/);
  assert.match(databaseIpcSource, /hasPrintSuccess\(existing\.jobCode, existing\)/);
  assert.match(databaseIpcSource, /status !== 'Queued' && status !== 'Printing'/);
});

test('only main-process print success can authorize a job completion', () => {
  const jobId = `PHASE8-${Date.now()}`;
  const job = {
    compositionPath: 'session/composition.png',
    printerName: 'Printer',
    copies: 1,
    paperSize: '4x6',
    orientation: 'Portrait',
  };
  assert.equal(hasPrintSuccess(jobId, job), false);
  recordPrintSuccess({ jobId, imagePath: job.compositionPath, ...job });
  assert.equal(hasPrintSuccess(jobId, job), true);
  assert.equal(hasPrintSuccess(jobId, { ...job, compositionPath: 'other.png' }), false);
  assert.equal(consumePrintSuccess(jobId, job), true);
  assert.equal(hasPrintSuccess(jobId, job), false);
});

test('backup validation detects tampered photo assets using their checksums', () => {
  withTempDirectory((directory) => {
    const photos = path.join(directory, 'photos');
    fs.mkdirSync(photos);
    const header = Buffer.alloc(16);
    header.write('SQLite format 3\0', 0, 'ascii');
    fs.writeFileSync(path.join(directory, 'photobooth.db'), header);
    fs.writeFileSync(path.join(photos, 'original.jpg'), 'original-photo-bytes');
    writeBackupManifest(directory, {
      photoFiles: 1,
      photoBytes: Buffer.byteLength('original-photo-bytes'),
      photoFileChecksums: buildPhotoFileChecksums(photos),
    });

    assert.equal(validateBackupFolder(directory).manifest.photoFiles, 1);
    fs.writeFileSync(path.join(photos, 'original.jpg'), 'tampered-photo-bytes');
    assert.throws(() => validateBackupFolder(directory), /checksum validation/);
  });
});

test('restore swaps an isolated database atomically and preserves the source backup', async () => {
  await withTempDirectory(async (directory) => {
    const databasePath = path.join(directory, 'live.db');
    const stagedPath = path.join(directory, 'staged.db');
    const sourcePath = path.join(directory, 'source-backup.db');
    const safetyPath = path.join(directory, 'pre-restore.db');
    createDatabase(databasePath, 'before');
    createDatabase(stagedPath, 'restored');
    fs.copyFileSync(stagedPath, sourcePath);
    fs.copyFileSync(databasePath, safetyPath);

    await swapDatabaseFileWithRollback({
      databasePath,
      stagedDatabasePath: stagedPath,
      safetyBackupPath: safetyPath,
      disconnect: async () => {},
      initialize: async () => {},
      verifyDatabase: verifySqliteDatabase,
    });

    assert.equal(readDatabaseValue(databasePath), 'restored');
    assert.equal(readDatabaseValue(sourcePath), 'restored');
    assert.equal(readDatabaseValue(safetyPath), 'before');
  });
});

test('failed restore restores and verifies the previous isolated database', async () => {
  await withTempDirectory(async (directory) => {
    const databasePath = path.join(directory, 'live.db');
    const stagedPath = path.join(directory, 'staged.db');
    const sourcePath = path.join(directory, 'source-backup.db');
    const safetyPath = path.join(directory, 'pre-restore.db');
    createDatabase(databasePath, 'before');
    createDatabase(stagedPath, 'invalid-for-runtime');
    fs.copyFileSync(stagedPath, sourcePath);
    fs.copyFileSync(databasePath, safetyPath);
    let initializationCalls = 0;

    await assert.rejects(
      swapDatabaseFileWithRollback({
        databasePath,
        stagedDatabasePath: stagedPath,
        safetyBackupPath: safetyPath,
        disconnect: async () => {},
        initialize: async () => {
          initializationCalls += 1;
          if (initializationCalls === 1) throw new Error('injected initialization failure');
        },
        verifyDatabase: verifySqliteDatabase,
      }),
      /previous database was restored/
    );

    assert.equal(initializationCalls, 2);
    assert.equal(readDatabaseValue(databasePath), 'before');
    assert.equal(readDatabaseValue(safetyPath), 'before');
    assert.equal(readDatabaseValue(sourcePath), 'invalid-for-runtime');
  });
});

test('restore failure before database displacement leaves the active database untouched', async () => {
  await withTempDirectory(async (directory) => {
    const databasePath = path.join(directory, 'live.db');
    const stagedPath = path.join(directory, 'staged.db');
    const safetyPath = path.join(directory, 'pre-restore.db');
    createDatabase(databasePath, 'before');
    createDatabase(stagedPath, 'restored');
    fs.copyFileSync(databasePath, safetyPath);

    await assert.rejects(
      swapDatabaseFileWithRollback({
        databasePath,
        stagedDatabasePath: stagedPath,
        safetyBackupPath: safetyPath,
        disconnect: async () => {
          throw new Error('injected disconnect failure');
        },
        initialize: async () => {},
        verifyDatabase: verifySqliteDatabase,
      }),
      /before replacing the active database/
    );

    assert.equal(readDatabaseValue(databasePath), 'before');
    assert.equal(readDatabaseValue(safetyPath), 'before');
  });
});
