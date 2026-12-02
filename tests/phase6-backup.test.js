import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { copyDirectoryMerge, validateBackupFolder, writeBackupManifest } = require('../electron/services/backupService.cjs');

function withTempDirectory(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-phase6-backup-'));
  try {
    run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('complete backups require a SQLite header, photo folder, and matching manifest', () => {
  withTempDirectory((directory) => {
    const photos = path.join(directory, 'photos');
    fs.mkdirSync(photos);
    const databaseHeader = Buffer.alloc(16);
    databaseHeader.write('SQLite format 3\0', 0, 'ascii');
    fs.writeFileSync(path.join(directory, 'photobooth.db'), databaseHeader);
    fs.writeFileSync(path.join(photos, 'original.jpg'), 'photo');
    writeBackupManifest(directory, { photoFiles: 1, photoBytes: 5 });

    assert.equal(validateBackupFolder(directory).manifest.photoFiles, 1);

    const manifestPath = path.join(directory, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.photoFiles = 2;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(() => validateBackupFolder(directory), /does not match its manifest/);
  });
});

test('restoring photos merges without overwriting existing files', () => {
  withTempDirectory((directory) => {
    const source = path.join(directory, 'backup-photos');
    const destination = path.join(directory, 'live-photos');
    fs.mkdirSync(source);
    fs.mkdirSync(destination);
    fs.writeFileSync(path.join(source, 'same.jpg'), 'backup version');
    fs.writeFileSync(path.join(source, 'new.jpg'), 'new photo');
    fs.writeFileSync(path.join(destination, 'same.jpg'), 'existing version');

    assert.deepEqual(copyDirectoryMerge(source, destination), {
      copied: 1,
      skipped: 1,
      bytes: Buffer.byteLength('new photo'),
    });
    assert.equal(fs.readFileSync(path.join(destination, 'same.jpg'), 'utf8'), 'existing version');
    assert.equal(fs.readFileSync(path.join(destination, 'new.jpg'), 'utf8'), 'new photo');
  });
});

test('complete backup includes and restores an event footer image reference', () => {
  withTempDirectory((directory) => {
    const backupFolder = path.join(directory, 'backup');
    const photosDir = path.join(backupFolder, 'photos');
    const footerPath = path.join('event-footers', 'a'.repeat(32) + '.png');
    fs.mkdirSync(path.join(photosDir, 'event-footers'), { recursive: true });
    const databasePath = path.join(backupFolder, 'photobooth.db');
    const database = new DatabaseSync(databasePath);
    try {
      database.exec('CREATE TABLE "Event" ("id" INTEGER PRIMARY KEY, "footerPhotoPath" TEXT);');
      database.prepare('INSERT INTO "Event" ("id", "footerPhotoPath") VALUES (?, ?);').run(1, footerPath);
    } finally {
      database.close();
    }

    fs.writeFileSync(path.join(photosDir, footerPath), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeBackupManifest(backupFolder, { photoFiles: 1, photoBytes: 4, photoRoot: 'original-photos' });
    const validated = validateBackupFolder(backupFolder);
    const restorePhotos = path.join(directory, 'restored-photos');
    copyDirectoryMerge(validated.photosDir, restorePhotos);

    const restoredDatabase = new DatabaseSync(databasePath, { readOnly: true });
    try {
      assert.equal(
        restoredDatabase.prepare('SELECT "footerPhotoPath" FROM "Event" WHERE "id" = 1;').get()
          .footerPhotoPath,
        footerPath
      );
    } finally {
      restoredDatabase.close();
    }
    assert.deepEqual(
      fs.readFileSync(path.join(restorePhotos, footerPath)),
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
  });
});
