const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BACKUP_FORMAT_VERSION = 1;
const SQLITE_HEADER = 'SQLite format 3';

function timestampSlug(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function createBackupFolderName(date = new Date()) {
  return `lumina-backup-${timestampSlug(date)}`;
}

function isSqliteFile(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    return header.toString('utf8', 0, 15) === SQLITE_HEADER;
  } finally {
    fs.closeSync(fd);
  }
}

function validateBackupFolder(folder) {
  const resolved = path.resolve(folder);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error('Selected backup folder does not exist.');
  }

  const dbPath = path.join(resolved, 'photobooth.db');
  if (!fs.existsSync(dbPath)) {
    throw new Error('Backup folder is missing photobooth.db.');
  }
  if (!isSqliteFile(dbPath)) {
    throw new Error('Backup photobooth.db is not a valid SQLite database.');
  }
  const walPath = `${dbPath}-wal`;
  if (fs.existsSync(walPath) && fs.statSync(walPath).size > 0) {
    throw new Error(
      'Backup database has uncheckpointed WAL data and cannot be restored as a single file.'
    );
  }
  const manifestPath = path.join(resolved, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('Complete backup is missing manifest.json.');
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    throw new Error('Backup manifest is invalid.');
  }
  if (manifest?.databaseSha256 !== undefined) {
    const expected = manifest.databaseSha256;
    if (
      typeof expected !== 'string' ||
      !/^[a-f0-9]{64}$/.test(expected) ||
      hashFile(dbPath) !== expected
    ) {
      throw new Error('Backup database failed its SHA-256 checksum validation.');
    }
  }

  const photosDir = path.join(resolved, 'photos');
  const hasPhotos = fs.existsSync(photosDir) && fs.statSync(photosDir).isDirectory();
  if (!hasPhotos) {
    throw new Error('Complete backup is missing its photos folder.');
  }
  if (
    manifest?.formatVersion !== BACKUP_FORMAT_VERSION ||
    manifest?.database !== 'photobooth.db' ||
    manifest?.photos !== 'photos'
  ) {
    throw new Error('Backup manifest is not a supported Lumina backup.');
  }
  const photoStats = countFiles(photosDir);
  if (Number.isInteger(manifest.photoFiles) && photoStats.files !== manifest.photoFiles) {
    throw new Error('Backup photo folder does not match its manifest.');
  }
  if (Number.isFinite(manifest.photoBytes) && photoStats.bytes !== manifest.photoBytes) {
    throw new Error('Backup photo folder byte count does not match its manifest.');
  }
  if (manifest.photoFileChecksums !== undefined) {
    validatePhotoChecksums(photosDir, manifest.photoFileChecksums, photoStats.files);
  }

  return { folder: resolved, dbPath, photosDir, manifest };
}

function countFiles(directory) {
  if (!directory || !fs.existsSync(directory)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = countFiles(full);
      files += nested.files;
      bytes += nested.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += fs.statSync(full).size;
    }
  }
  return { files, bytes };
}

function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function buildPhotoFileChecksums(directory) {
  const checksums = {};
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const relativePath = path.relative(directory, fullPath).split(path.sep).join('/');
        checksums[relativePath] = crypto
          .createHash('sha256')
          .update(fs.readFileSync(fullPath))
          .digest('hex');
      }
    }
  }
  walk(directory);
  return checksums;
}

function validatePhotoChecksums(directory, checksums, fileCount) {
  if (!checksums || typeof checksums !== 'object' || Array.isArray(checksums)) {
    throw new Error('Backup photo checksum manifest is invalid.');
  }
  const actualChecksums = buildPhotoFileChecksums(directory);
  const expectedPaths = Object.keys(checksums).sort();
  const actualPaths = Object.keys(actualChecksums).sort();
  if (expectedPaths.length !== fileCount || expectedPaths.join('\n') !== actualPaths.join('\n')) {
    throw new Error('Backup photo files do not match the checksum manifest.');
  }
  for (const relativePath of expectedPaths) {
    if (
      typeof checksums[relativePath] !== 'string' ||
      !/^[a-f0-9]{64}$/.test(checksums[relativePath]) ||
      checksums[relativePath] !== actualChecksums[relativePath]
    ) {
      throw new Error(`Backup photo file failed checksum validation (${relativePath}).`);
    }
  }
}

/**
 * Merge-copies a photo backup into live storage. Existing files are never
 * overwritten or deleted, so restoring an older database cannot destroy photos
 * captured after that backup was made.
 */
function copyDirectoryMerge(sourceDir, destinationDir) {
  if (!sourceDir || !fs.existsSync(sourceDir)) {
    return { copied: 0, skipped: 0, bytes: 0 };
  }
  fs.mkdirSync(destinationDir, { recursive: true });
  const result = { copied: 0, skipped: 0, bytes: 0 };

  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDir, entry.name);
    const destinationPath = path.join(destinationDir, entry.name);

    if (entry.isDirectory()) {
      const nested = copyDirectoryMerge(sourcePath, destinationPath);
      result.copied += nested.copied;
      result.skipped += nested.skipped;
      result.bytes += nested.bytes;
      continue;
    }

    if (!entry.isFile()) continue;
    if (fs.existsSync(destinationPath)) {
      result.skipped += 1;
      continue;
    }

    fs.copyFileSync(sourcePath, destinationPath);
    result.copied += 1;
    result.bytes += fs.statSync(sourcePath).size;
  }

  return result;
}

function writeBackupManifest(folder, manifest) {
  const target = path.join(folder, 'manifest.json');
  fs.writeFileSync(
    target,
    `${JSON.stringify(
      {
        formatVersion: BACKUP_FORMAT_VERSION,
        app: 'Lumina Atelier Photobooth',
        createdAt: new Date().toISOString(),
        database: 'photobooth.db',
        photos: 'photos',
        ...manifest,
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  return target;
}

function moveIfPresent(source, destination) {
  if (fs.existsSync(source)) fs.renameSync(source, destination);
}

function removeGeneratedFile(filePath) {
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

async function swapDatabaseFileWithRollback({
  databasePath,
  stagedDatabasePath,
  safetyBackupPath,
  disconnect,
  initialize,
  verifyDatabase,
}) {
  if (!isSqliteFile(stagedDatabasePath)) {
    throw new Error('Staged restore database is missing or invalid.');
  }
  if (!isSqliteFile(safetyBackupPath)) {
    throw new Error('Verified pre-restore safety database is missing or invalid.');
  }
  await verifyDatabase(stagedDatabasePath);
  await verifyDatabase(safetyBackupPath);

  const suffix = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  const displacedPath = `${databasePath}.restore-previous-${suffix}`;
  const failedPath = `${databasePath}.restore-failed-${suffix}`;
  const rollbackStagePath = `${databasePath}.restore-rollback-${suffix}.tmp`;
  const originalExistedBeforeRestore = fs.existsSync(databasePath);
  let originalMoved = false;
  let replacementInstalled = false;

  try {
    await disconnect();
    moveIfPresent(databasePath, displacedPath);
    originalMoved = fs.existsSync(displacedPath);
    moveIfPresent(`${databasePath}-wal`, `${displacedPath}-wal`);
    moveIfPresent(`${databasePath}-shm`, `${displacedPath}-shm`);
    fs.renameSync(stagedDatabasePath, databasePath);
    replacementInstalled = true;

    await initialize();
    await verifyDatabase(databasePath);

    for (const filePath of [
      displacedPath,
      `${displacedPath}-wal`,
      `${displacedPath}-shm`,
    ]) {
      try {
        removeGeneratedFile(filePath);
      } catch {
        // The verified safety backup remains available if cleanup is blocked.
      }
    }
    return { success: true, safetyBackupPath };
  } catch (restoreError) {
    if (
      !originalMoved &&
      !replacementInstalled &&
      originalExistedBeforeRestore &&
      fs.existsSync(databasePath)
    ) {
      throw new Error(
        `Restore failed before replacing the active database. The original database remains in place. Safety backup: ${safetyBackupPath}.`,
        { cause: restoreError }
      );
    }

    let rollbackError = null;
    try {
      await disconnect().catch(() => {});
      if (replacementInstalled && fs.existsSync(databasePath)) {
        moveIfPresent(databasePath, failedPath);
      }
      moveIfPresent(`${databasePath}-wal`, `${failedPath}-wal`);
      moveIfPresent(`${databasePath}-shm`, `${failedPath}-shm`);

      fs.copyFileSync(safetyBackupPath, rollbackStagePath, fs.constants.COPYFILE_EXCL);
      fs.renameSync(rollbackStagePath, databasePath);
      await initialize();
      await verifyDatabase(databasePath);

      if (originalMoved) {
        for (const filePath of [
          displacedPath,
          `${displacedPath}-wal`,
          `${displacedPath}-shm`,
        ]) {
          try {
            removeGeneratedFile(filePath);
          } catch {
            // Keep the preserved file if the operating system refuses cleanup.
          }
        }
      }
    } catch (error) {
      rollbackError = error;
    }

    if (rollbackError) {
      throw new Error(
        `Restore failed (${restoreError.message || restoreError}) and rollback could not be verified (${rollbackError.message || rollbackError}). The pre-restore backup remains at ${safetyBackupPath}.`,
        { cause: rollbackError }
      );
    }
    throw new Error(
      `Restore failed and the previous database was restored. Safety backup: ${safetyBackupPath}.`,
      { cause: restoreError }
    );
  } finally {
    try {
      removeGeneratedFile(stagedDatabasePath);
    } catch {
      // The selected backup itself is never removed; this only targets staging.
    }
    try {
      removeGeneratedFile(rollbackStagePath);
    } catch {
      // Keep recoverable source files if cleanup is blocked.
    }
  }
}

module.exports = {
  BACKUP_FORMAT_VERSION,
  createBackupFolderName,
  isSqliteFile,
  validateBackupFolder,
  countFiles,
  copyDirectoryMerge,
  writeBackupManifest,
  buildPhotoFileChecksums,
  hashFile,
  validatePhotoChecksums,
  swapDatabaseFileWithRollback,
};
