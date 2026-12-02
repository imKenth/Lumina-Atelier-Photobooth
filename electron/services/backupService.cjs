const fs = require('node:fs');
const path = require('node:path');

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

  const photosDir = path.join(resolved, 'photos');
  const hasPhotos = fs.existsSync(photosDir) && fs.statSync(photosDir).isDirectory();
  if (!hasPhotos) {
    throw new Error('Complete backup is missing its photos folder.');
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

module.exports = {
  BACKUP_FORMAT_VERSION,
  createBackupFolderName,
  isSqliteFile,
  validateBackupFolder,
  countFiles,
  copyDirectoryMerge,
  writeBackupManifest,
};
