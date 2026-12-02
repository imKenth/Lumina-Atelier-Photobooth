import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import {
  isActiveSessionInScope,
  mergeRecoveredTemplate,
  preserveActiveSessionTemplate,
} from '../src/services/sessionRecovery.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const {
  createVerifiedBackup,
  resolveBackupPhotoReferences,
  validateDatabaseFileCopy,
  validateRestorePhotoConflicts,
} = require('../electron/services/backupCoordinator.cjs');
const { hashFile, validateBackupFolder } = require('../electron/services/backupService.cjs');
const { validateDatabaseFile } = require('../electron/services/databaseService.cjs');
const {
  validateInterruptedSessionForResume,
} = require('../electron/services/sessionLifecycle.cjs');

const databaseIpcSource = readFileSync(
  new URL('../electron/ipc/databaseIpc.cjs', import.meta.url),
  'utf8'
);
const databaseServiceSource = readFileSync(
  new URL('../electron/services/databaseService.cjs', import.meta.url),
  'utf8'
);
const boothContextSource = readFileSync(
  new URL('../src/features/booth/BoothSessionContext.jsx', import.meta.url),
  'utf8'
);
const sessionsPageSource = readFileSync(
  new URL('../src/pages/admin/SessionsPage.jsx', import.meta.url),
  'utf8'
);

function withTempDirectory(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-phase8-backup-'));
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

function createFakePrisma(references) {
  return {
    photo: {
      findMany: async () => [
        {
          originalPath: references.original,
          editedPath: references.edited,
        },
      ],
      count: async () => 1,
    },
    event: {
      findMany: async () => [{ footerPhotoPath: references.footer }],
      count: async () => 1,
    },
    printJob: {
      findMany: async () => [{ compositionPath: references.print }],
      count: async () => 1,
    },
    user: { count: async () => 2 },
    customer: { count: async () => 0 },
    template: { count: async () => 7 },
    photoSession: { count: async () => 1 },
    transaction: { count: async () => 2 },
    businessSettings: { count: async () => 1 },
  };
}

function createSafeResolver(photosRoot) {
  const root = path.resolve(photosRoot);
  return (storedPath) => {
    const candidate = path.resolve(root, storedPath);
    if (!candidate.startsWith(root + path.sep)) {
      throw new Error('Unauthorized photo path outside storage root.');
    }
    return candidate;
  };
}

async function createTestBackup(directory) {
  const photosRoot = path.join(directory, 'source', 'photos');
  fs.mkdirSync(path.join(photosRoot, 'session', 'originals'), { recursive: true });
  fs.mkdirSync(path.join(photosRoot, 'session', 'edited'), { recursive: true });
  fs.mkdirSync(path.join(photosRoot, 'event-footers'), { recursive: true });

  const references = {
    original: 'session/originals/shot-1.jpg',
    edited: 'session/edited/composition.png',
    footer: 'event-footers/footer.png',
    print: 'session/edited/print.png',
  };
  for (const [key, relativePath] of Object.entries(references)) {
    fs.writeFileSync(path.join(photosRoot, relativePath), `content-${key}`);
  }

  const backupParent = path.join(directory, 'backups');
  fs.mkdirSync(backupParent);
  const result = await createVerifiedBackup({
    parentDirectory: backupParent,
    prisma: createFakePrisma(references),
    photosRoot,
    resolveSafePhotoPath: createSafeResolver(photosRoot),
    backupDatabaseToFile: async (targetPath) => {
      const header = Buffer.alloc(16);
      header.write('SQLite format 3\0', 0, 'ascii');
      fs.writeFileSync(targetPath, header);
      return { success: true, path: targetPath, size: fs.statSync(targetPath).size };
    },
    validateDatabaseFile: async (databasePath) => {
      fs.writeFileSync(`${databasePath}-wal`, 'temporary validation sidecar');
      return Object.values(references);
    },
  });
  return { result, references, photosRoot, backupParent };
}

function createValidationDatabase(filePath, { includeTransaction = true, includeEventFooter = true } = {}) {
  const database = new DatabaseSync(filePath);
  try {
    database.exec(`
      CREATE TABLE "User" ("id" INTEGER PRIMARY KEY);
      CREATE TABLE "Customer" ("id" INTEGER PRIMARY KEY);
      CREATE TABLE "Event" ("id" INTEGER PRIMARY KEY${includeEventFooter ? ', "footerPhotoPath" TEXT' : ''});
      CREATE TABLE "Template" ("id" INTEGER PRIMARY KEY);
      CREATE TABLE "PhotoSession" ("id" INTEGER PRIMARY KEY);
      CREATE TABLE "Photo" ("id" INTEGER PRIMARY KEY, "originalPath" TEXT, "editedPath" TEXT);
      CREATE TABLE "PrintJob" ("id" INTEGER PRIMARY KEY, "compositionPath" TEXT);
      CREATE TABLE "BusinessSettings" ("id" INTEGER PRIMARY KEY);
      ${includeTransaction ? 'CREATE TABLE "Transaction" ("id" INTEGER PRIMARY KEY);' : ''}
    `);
    database
      .prepare('INSERT INTO "Photo" ("id", "originalPath", "editedPath") VALUES (?, ?, ?);')
      .run(1, 'session/original.jpg', 'session/edited.png');
    if (includeEventFooter) {
      database
        .prepare('INSERT INTO "Event" ("id", "footerPhotoPath") VALUES (?, ?);')
        .run(1, 'event-footers/footer.png');
    }
    database
      .prepare('INSERT INTO "PrintJob" ("id", "compositionPath") VALUES (?, ?);')
      .run(1, 'session/edited.png');
  } finally {
    database.close();
  }
}

test('verified backup writes database and photo checksums and all references', async () => {
  await withTempDirectory(async (directory) => {
    const { result, references, photosRoot } = await createTestBackup(directory);
    assert.equal(result.success, true);
    assert.equal(fs.existsSync(result.path), true);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(result.path, 'manifest.json'), 'utf8')
    );
    assert.match(manifest.databaseSha256, /^[a-f0-9]{64}$/);
    assert.equal(manifest.databaseSha256, hashFile(path.join(result.path, 'photobooth.db')));
    assert.equal(manifest.photoFiles, 4);
    assert.equal(
      manifest.photoBytes,
      Object.keys(references).reduce(
        (sum, key) => sum + Buffer.byteLength(`content-${key}`),
        0
      )
    );
    assert.equal(manifest.counts.transactions, 2);
    assert.equal(manifest.counts.settings, 1);
    assert.deepEqual(
      Object.keys(manifest.photoFileChecksums).sort(),
      Object.values(references).sort()
    );
    assert.equal(fs.existsSync(path.join(result.path, 'photobooth.db-wal')), false);
    assert.equal(fs.existsSync(path.join(result.path, 'photobooth.db-shm')), false);
    assert.doesNotThrow(() => validateBackupFolder(result.path));

    for (const [key, relativePath] of Object.entries(references)) {
      assert.equal(
        fs.readFileSync(path.join(photosRoot, relativePath), 'utf8'),
        `content-${key}`
      );
    }

    fs.writeFileSync(path.join(result.path, 'photos', references.original), 'tampered');
    assert.throws(
      () => validateBackupFolder(result.path),
      /byte count does not match|checksum validation/
    );
  });
});

test('verified backup detects database tampering using databaseSha256', async () => {
  await withTempDirectory(async (directory) => {
    const { result } = await createTestBackup(directory);
    fs.appendFileSync(path.join(result.path, 'photobooth.db'), 'tampered');
    assert.throws(() => validateBackupFolder(result.path), /SHA-256 checksum/);
  });
});

test('backup validation rejects uncheckpointed WAL data', async () => {
  await withTempDirectory(async (directory) => {
    const { result } = await createTestBackup(directory);
    fs.writeFileSync(path.join(result.path, 'photobooth.db-wal'), 'uncheckpointed');
    assert.throws(() => validateBackupFolder(result.path), /uncheckpointed WAL data/);
  });
});

test('backup database validation uses a temporary copy and never mutates the source', async () => {
  await withTempDirectory(async (directory) => {
    const sourcePath = path.join(directory, 'source.db');
    fs.writeFileSync(sourcePath, 'source-database');
    let validatedCopy = null;

    const references = await validateDatabaseFileCopy(sourcePath, async (copyPath) => {
      validatedCopy = copyPath;
      assert.equal(fs.readFileSync(copyPath, 'utf8'), 'source-database');
      fs.writeFileSync(`${copyPath}-wal`, 'validation sidecar');
      fs.appendFileSync(copyPath, 'validation write');
      return ['session/original.jpg'];
    });

    assert.deepEqual(references, ['session/original.jpg']);
    assert.notEqual(validatedCopy, sourcePath);
    assert.equal(fs.existsSync(validatedCopy), false);
    assert.equal(fs.readFileSync(sourcePath, 'utf8'), 'source-database');
    assert.equal(fs.existsSync(`${sourcePath}-wal`), false);
  });
});

test('verified backup rejects missing referenced photos and removes staging', async () => {
  await withTempDirectory(async (directory) => {
    const photosRoot = path.join(directory, 'photos');
    fs.mkdirSync(photosRoot);
    const backupParent = path.join(directory, 'backups');
    fs.mkdirSync(backupParent);
    const references = {
      original: 'missing.jpg',
      edited: null,
      footer: null,
      print: null,
    };

    await assert.rejects(
      createVerifiedBackup({
        parentDirectory: backupParent,
        prisma: createFakePrisma(references),
        photosRoot,
        resolveSafePhotoPath: createSafeResolver(photosRoot),
        backupDatabaseToFile: async () => {
          throw new Error('database backup should not run for a missing photo');
        },
        validateDatabaseFile: async () => ['missing.jpg'],
      }),
      /referenced photo is missing/
    );
    assert.deepEqual(fs.readdirSync(backupParent), []);
  });
});

test('backup photo references reject missing, traversal, and unsafe absolute paths', () => {
  withTempDirectory((directory) => {
    const photosRoot = path.join(directory, 'photos');
    fs.mkdirSync(path.join(photosRoot, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(photosRoot, 'a.jpg'), 'a');
    fs.writeFileSync(path.join(photosRoot, 'nested', 'b.jpg'), 'b');

    assert.deepEqual(
      resolveBackupPhotoReferences(['a.jpg', 'nested/b.jpg'], photosRoot, null),
      ['a.jpg', 'nested/b.jpg']
    );
    assert.throws(
      () => resolveBackupPhotoReferences(['missing.jpg'], photosRoot, null),
      /required photo is missing/
    );
    assert.throws(
      () => resolveBackupPhotoReferences(['../outside.jpg'], photosRoot, null),
      /required photo is missing/
    );
    assert.throws(
      () =>
        resolveBackupPhotoReferences(
          [path.join(photosRoot, 'a.jpg')],
          photosRoot,
          null
        ),
      /missing the photo storage root/
    );
    assert.deepEqual(
      resolveBackupPhotoReferences(
        [path.join(photosRoot, 'a.jpg')],
        photosRoot,
        photosRoot
      ),
      ['a.jpg']
    );
    assert.throws(
      () => resolveBackupPhotoReferences([''], photosRoot, null),
      /invalid photo reference/
    );
  });
});

test('restore photo conflicts block different live files but allow identical or missing files', () => {
  withTempDirectory((directory) => {
    const backupPhotos = path.join(directory, 'backup-photos');
    const livePhotos = path.join(directory, 'live-photos');
    fs.mkdirSync(backupPhotos);
    fs.mkdirSync(livePhotos);
    fs.writeFileSync(path.join(backupPhotos, 'same.jpg'), 'same');
    fs.writeFileSync(path.join(livePhotos, 'same.jpg'), 'same');
    fs.writeFileSync(path.join(backupPhotos, 'missing.jpg'), 'missing');
    fs.writeFileSync(path.join(backupPhotos, 'conflict.jpg'), 'backup');
    fs.writeFileSync(path.join(livePhotos, 'conflict.jpg'), 'live');

    assert.doesNotThrow(() =>
      validateRestorePhotoConflicts(['same.jpg', 'missing.jpg'], backupPhotos, livePhotos)
    );
    assert.throws(
      () => validateRestorePhotoConflicts(['conflict.jpg'], backupPhotos, livePhotos),
      /conflicts with the selected backup/
    );
    assert.throws(
      () => validateRestorePhotoConflicts(['../outside.jpg'], backupPhotos, livePhotos),
      /unsafe photo path/
    );
  });
});

test('database validation requires legacy transactions and includes print compositions', async () => {
  await withTempDirectory(async (directory) => {
    const databasePath = path.join(directory, 'complete.db');
    createValidationDatabase(databasePath);
    const storedPaths = await validateDatabaseFile(databasePath);
    assert.deepEqual(storedPaths.sort(), [
      'event-footers/footer.png',
      'session/edited.png',
      'session/edited.png',
      'session/original.jpg',
    ].sort());

    const missingTransactionPath = path.join(directory, 'missing-transaction.db');
    createValidationDatabase(missingTransactionPath, { includeTransaction: false });
    await assert.rejects(
      validateDatabaseFile(missingTransactionPath),
      /missing required Lumina tables: Transaction/
    );

    const oldEventPath = path.join(directory, 'old-event.db');
    createValidationDatabase(oldEventPath, { includeEventFooter: false });
    const oldEventPaths = await validateDatabaseFile(oldEventPath);
    assert.deepEqual(oldEventPaths.sort(), [
      'session/edited.png',
      'session/edited.png',
      'session/original.jpg',
    ].sort());
  });
});

test('resume eligibility accepts previous-run and aged sessions but rejects fresh ones', () => {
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
      {
        photoOrder: 0,
        originalPath: 'session/shot-1.png',
        createdAt: new Date('2026-12-01T10:00:01Z'),
      },
    ],
  };
  const resolvePhoto = (storedPath) => ({
    absolutePath: storedPath,
    buffer: Buffer.from('validated-photo'),
    mimeType: 'image/png',
  });
  const decodePhoto = () => ({ width: 640, height: 480 });

  const previousRun = validateInterruptedSessionForResume({
    session,
    applicationStartedAt: Date.parse('2026-12-01T11:00:00Z'),
    now: Date.parse('2026-12-01T11:00:00Z'),
    resolvePhoto,
    decodePhoto,
  });
  assert.equal(previousRun.session.sessionStatus, 'Active');
  assert.equal(previousRun.session.completedAt, undefined);
  assert.equal(previousRun.photos[0].photoOrder, 0);

  const agedSession = validateInterruptedSessionForResume({
    session,
    applicationStartedAt: Date.parse('2026-12-01T09:00:00Z'),
    now: Date.parse('2026-12-02T11:00:00Z'),
    resolvePhoto,
    decodePhoto,
  });
  assert.equal(agedSession.photos.length, 1);

  assert.throws(
    () =>
      validateInterruptedSessionForResume({
        session,
        applicationStartedAt: Date.parse('2026-12-01T09:00:00Z'),
        now: Date.parse('2026-12-01T10:30:00Z'),
        resolvePhoto,
        decodePhoto,
      }),
    /not (?:been )?interrupted/
  );

  assert.throws(
    () =>
      validateInterruptedSessionForResume({
        session,
        applicationStartedAt: Date.parse('2026-12-01T11:00:00Z'),
        now: Date.parse('2026-12-01T11:00:00Z'),
        resolvePhoto: () => {
          throw new Error('ENOENT');
        },
        decodePhoto,
      }),
    /Photo slot 1 is missing, corrupted, or unreadable/
  );

  assert.throws(
    () =>
      validateInterruptedSessionForResume({
        session,
        applicationStartedAt: Date.parse('2026-12-01T11:00:00Z'),
        now: Date.parse('2026-12-01T11:00:00Z'),
        resolvePhoto,
        decodePhoto: () => {
          throw new Error('decode failure');
        },
      }),
    /decode failure/
  );
});

test('active-session scope reuse prevents duplicate session creation', () => {
  const scope = { templateKey: 'tpl-2x2', customerId: 7, eventId: 8 };
  assert.equal(
    isActiveSessionInScope(
      {
        id: 19,
        sessionStatus: 'Active',
        templateKey: 'tpl-2x2',
        customerId: 7,
        eventId: 8,
      },
      scope
    ),
    true
  );
  assert.equal(
    isActiveSessionInScope(
      {
        id: 19,
        sessionStatus: 'Active',
        template: { templateKey: 'tpl-2x2' },
        customerId: 7,
        eventId: 8,
      },
      scope
    ),
    true
  );
  assert.equal(
    isActiveSessionInScope(
      {
        id: 19,
        sessionStatus: 'Completed',
        templateKey: 'tpl-2x2',
        customerId: 7,
        eventId: 8,
      },
      scope
    ),
    false
  );
  assert.equal(
    isActiveSessionInScope(
      {
        id: 19,
        sessionStatus: 'Active',
        templateKey: 'tpl-strip-4',
        customerId: 7,
        eventId: 8,
      },
      scope
    ),
    false
  );
  assert.equal(
    isActiveSessionInScope(
      {
        id: 19,
        sessionStatus: 'Active',
        templateKey: 'tpl-2x2',
        customerId: 9,
        eventId: 8,
      },
      scope
    ),
    false
  );
  assert.equal(isActiveSessionInScope(null, scope), false);
});

test('recovered template replaces a same-key database template and keeps its slot layout', () => {
  const databaseTemplate = {
    id: 'tpl-2x2',
    templateKey: 'tpl-2x2',
    name: 'Current template',
    slots: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }],
  };
  const recoveredTemplate = {
    id: 'tpl-2x2',
    templateKey: 'tpl-2x2',
    name: 'Recovered template',
    slots: [
      { x: 0.05, y: 0.05, width: 0.4, height: 0.4 },
      { x: 0.55, y: 0.05, width: 0.4, height: 0.4 },
    ],
  };

  assert.deepEqual(
    mergeRecoveredTemplate([databaseTemplate], recoveredTemplate),
    [recoveredTemplate]
  );
  assert.deepEqual(
    mergeRecoveredTemplate([], recoveredTemplate),
    [recoveredTemplate]
  );
  assert.deepEqual(
    mergeRecoveredTemplate([databaseTemplate], {
      ...recoveredTemplate,
      templateKey: 'tpl-new',
      id: 'tpl-new',
    }),
    [databaseTemplate, { ...recoveredTemplate, templateKey: 'tpl-new', id: 'tpl-new' }]
  );
});

test('template refresh preserves the active or recovered session template', () => {
  const recoveredTemplate = {
    id: 'tpl-recovered',
    templateKey: 'tpl-recovered',
    name: 'Recovered template',
  };
  const activeSession = {
    sessionStatus: 'Active',
    templateKey: 'tpl-recovered',
    template: recoveredTemplate,
  };
  const databaseTemplates = [{ id: 'tpl-other', templateKey: 'tpl-other' }];

  assert.deepEqual(
    preserveActiveSessionTemplate(databaseTemplates, activeSession),
    [...databaseTemplates, recoveredTemplate]
  );
  assert.deepEqual(
    preserveActiveSessionTemplate(
      [...databaseTemplates, recoveredTemplate],
      activeSession
    ),
    [...databaseTemplates, recoveredTemplate]
  );
  const editedDatabaseTemplate = {
    id: 'tpl-recovered',
    templateKey: 'tpl-recovered',
    name: 'Edited after capture',
    slots: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }],
  };
  assert.deepEqual(
    preserveActiveSessionTemplate([editedDatabaseTemplate], activeSession),
    [recoveredTemplate]
  );
  assert.deepEqual(
    preserveActiveSessionTemplate(databaseTemplates, {
      ...activeSession,
      sessionStatus: 'Completed',
    }),
    databaseTemplates
  );
  assert.deepEqual(preserveActiveSessionTemplate(null, activeSession), [
    recoveredTemplate,
  ]);
  assert.deepEqual(preserveActiveSessionTemplate(databaseTemplates, null), databaseTemplates);
});

test('backup handlers use the shared coordinator and resume never completes a session', () => {
  assert.match(databaseIpcSource, /require\('\.\.\/services\/backupCoordinator\.cjs'\)/);
  assert.match(databaseIpcSource, /createVerifiedBackup\(\{/);
  assert.doesNotMatch(databaseIpcSource, /async function createVerifiedBackup/);
  assert.doesNotMatch(
    databaseIpcSource,
    /async function refreshAdminSessionAfterRestore[\s\S]{0,2000}createVerifiedBackup/
  );

  const resumeHandler = databaseIpcSource.match(
    /ipcMain\.handle\('db:resumeSession'[\s\S]*?\n  \}\);/
  );
  assert.ok(resumeHandler, 'resumeSession handler must exist');
  assert.match(resumeHandler[0], /assertAdminAuth\(\)/);
  assert.doesNotMatch(
    resumeHandler[0],
    /completeSession|photoSession\.create|sessionStatus:\s*'Completed'/
  );

  assert.match(boothContextSource, /recoveryPendingRef/);
  assert.match(boothContextSource, /!recoveryPendingRef\.current/);
  assert.match(boothContextSource, /mergeRecoveredTemplate/);
  assert.match(databaseIpcSource, /validateDatabaseFileCopy\(/);
  assert.doesNotMatch(
    databaseServiceSource,
    /async function restoreDatabaseFromFile[\s\S]{0,300}validateDatabaseFile\(sourcePath\)/
  );
  assert.match(sessionsPageSource, /previous app run/);
});
