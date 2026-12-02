const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  buildPhotoFileChecksums,
  copyDirectoryMerge,
  createBackupFolderName,
  hashFile,
  validateBackupFolder,
  writeBackupManifest,
} = require('./backupService.cjs');

/**
 * Collect every database value that points at a file inside permanent photo
 * storage. Print-job compositions are included because they are also used by
 * the composition repair and print-history features.
 */
async function getDatabasePhotoReferences(prisma) {
  const [photoRecords, eventRecords, printJobRecords] = await Promise.all([
    prisma.photo.findMany({ select: { originalPath: true, editedPath: true } }),
    prisma.event.findMany({ select: { footerPhotoPath: true } }),
    prisma.printJob.findMany({ select: { compositionPath: true } }),
  ]);
  return [
    ...photoRecords.flatMap((photo) => [photo.originalPath, photo.editedPath]),
    ...eventRecords.map((event) => event.footerPhotoPath),
    ...printJobRecords.map((job) => job.compositionPath),
  ].filter(Boolean);
}

async function getDatabaseCounts(prisma) {
  return {
    users: await prisma.user.count(),
    customers: await prisma.customer.count(),
    events: await prisma.event.count(),
    templates: await prisma.template.count(),
    sessions: await prisma.photoSession.count(),
    photos: await prisma.photo.count(),
    transactions: await prisma.transaction.count(),
    printJobs: await prisma.printJob.count(),
    settings: await prisma.businessSettings.count(),
  };
}

/**
 * Convert stored database photo paths into paths relative to the backup photo
 * folder, rejecting missing files and any path that escapes that folder.
 */
/**
 * Validates a database through a temporary copy so an existing backup folder is
 * never opened in read-write mode or given new SQLite sidecar files.
 */
async function validateDatabaseFileCopy(sourcePath, validateDatabaseFile) {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-backup-validation-'));
  const tempDatabasePath = path.join(tempDirectory, 'photobooth.db');
  try {
    fs.copyFileSync(sourcePath, tempDatabasePath);
    return await validateDatabaseFile(tempDatabasePath);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

function removeSqliteSidecars(databasePath) {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${databasePath}${suffix}`;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }
}

function resolveBackupPhotoReferences(storedPaths, photosDir, originalPhotoRoot) {
  const photosRoot = path.resolve(photosDir);
  const relativeReferences = [];
  for (const storedPath of storedPaths) {
    if (typeof storedPath !== 'string' || !storedPath.trim()) {
      throw new Error('Selected backup contains an invalid photo reference.');
    }
    if (path.isAbsolute(storedPath) && !originalPhotoRoot) {
      throw new Error('Backup manifest is missing the photo storage root for an absolute photo path.');
    }
    const relativePath = path.isAbsolute(storedPath)
      ? path.relative(originalPhotoRoot, path.resolve(storedPath))
      : storedPath;
    const backupPath = path.resolve(photosRoot, relativePath);
    if (
      !relativePath ||
      relativePath === '..' ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath) ||
      !backupPath.startsWith(photosRoot + path.sep) ||
      !fs.existsSync(backupPath) ||
      !fs.statSync(backupPath).isFile()
    ) {
      throw new Error(`Selected backup is incomplete: required photo is missing (${storedPath}).`);
    }
    relativeReferences.push(relativePath);
  }
  return relativeReferences;
}

/**
 * A restore must never overwrite a different live photo file. Identical files
 * are allowed because copyDirectoryMerge will skip them.
 */
function validateRestorePhotoConflicts(relativeReferences, backupPhotosDir, livePhotosRoot) {
  const resolvedLiveRoot = fs.realpathSync(livePhotosRoot);
  const backupPhotosRoot = path.resolve(backupPhotosDir);
  for (const relativePath of relativeReferences) {
    const livePath = path.resolve(resolvedLiveRoot, relativePath);
    if (!livePath.startsWith(resolvedLiveRoot + path.sep)) {
      throw new Error(`Selected backup contains an unsafe photo path (${relativePath}).`);
    }
    if (!fs.existsSync(livePath)) continue;
    const backupPath = path.resolve(backupPhotosRoot, relativePath);
    if (!backupPath.startsWith(backupPhotosRoot + path.sep)) {
      throw new Error(`Selected backup contains an unsafe photo path (${relativePath}).`);
    }
    const liveHash = crypto.createHash('sha256').update(fs.readFileSync(livePath)).digest('hex');
    const backupHash = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');
    if (liveHash !== backupHash) {
      throw new Error(
        `Restore stopped because an existing photo conflicts with the selected backup (${relativePath}). The current file was preserved.`
      );
    }
  }
}

/**
 * Create a complete, checksummed backup of the database and permanent photo
 * storage. The backup is written to a hidden staging folder first and only
 * renamed into place after every reference and checksum has been validated.
 */
async function createVerifiedBackup({
  parentDirectory,
  prefix = '',
  prisma,
  photosRoot,
  resolveSafePhotoPath,
  backupDatabaseToFile,
  validateDatabaseFile,
}) {
  if (!prisma) throw new Error('A database client is required to create a backup.');
  if (!photosRoot) throw new Error('The photo storage root is required to create a backup.');

  fs.mkdirSync(parentDirectory, { recursive: true });
  const resolvedPhotosRoot = fs.realpathSync(photosRoot);
  const destination = fs.realpathSync(parentDirectory);
  const relativeDestination = path.relative(resolvedPhotosRoot, destination);
  if (
    relativeDestination === '' ||
    (!relativeDestination.startsWith(`..${path.sep}`) &&
      relativeDestination !== '..' &&
      !path.isAbsolute(relativeDestination))
  ) {
    throw new Error('Choose a backup destination outside the live photo storage folder.');
  }

  const suffix = crypto.randomBytes(4).toString('hex');
  const folderName = `${prefix}${createBackupFolderName()}-${suffix}`;
  const finalFolder = path.join(parentDirectory, folderName);
  const stagingFolder = path.join(parentDirectory, `.${folderName}.partial`);
  if (fs.existsSync(finalFolder) || fs.existsSync(stagingFolder)) {
    throw new Error('A backup with the generated name already exists. Retry the operation.');
  }

  fs.mkdirSync(stagingFolder, { recursive: false });
  try {
    const storedPaths = await getDatabasePhotoReferences(prisma);
    for (const storedPath of storedPaths) {
      const absolutePath = resolveSafePhotoPath(storedPath);
      if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
        throw new Error(`Cannot complete backup: referenced photo is missing (${storedPath}).`);
      }
    }

    const databasePath = path.join(stagingFolder, 'photobooth.db');
    const database = await backupDatabaseToFile(databasePath);
    removeSqliteSidecars(databasePath);
    const backupReferences = await validateDatabaseFile(databasePath);
    removeSqliteSidecars(databasePath);
    const backupPhotosDir = path.join(stagingFolder, 'photos');
    const photos = copyDirectoryMerge(resolvedPhotosRoot, backupPhotosDir);
    resolveBackupPhotoReferences(backupReferences, backupPhotosDir, resolvedPhotosRoot);

    const counts = await getDatabaseCounts(prisma);
    const photoFileChecksums = buildPhotoFileChecksums(backupPhotosDir);
    writeBackupManifest(stagingFolder, {
      counts,
      databaseSize: fs.statSync(databasePath).size,
      databaseSha256: hashFile(databasePath),
      photoFiles: photos.copied,
      photoBytes: photos.bytes,
      photoFileChecksums,
      photoRoot: resolvedPhotosRoot,
    });

    const validated = validateBackupFolder(stagingFolder);
    if (validated.manifest.databaseSha256 !== hashFile(validated.dbPath)) {
      throw new Error('Backup database changed after its checksum was recorded.');
    }
    resolveBackupPhotoReferences(backupReferences, validated.photosDir, validated.manifest.photoRoot);
    removeSqliteSidecars(validated.dbPath);
    fs.renameSync(stagingFolder, finalFolder);

    return {
      success: true,
      path: finalFolder,
      database: { ...database, path: path.join(finalFolder, 'photobooth.db') },
      photos,
      manifest: path.join(finalFolder, 'manifest.json'),
      counts,
    };
  } catch (error) {
    if (fs.existsSync(stagingFolder)) {
      fs.rmSync(stagingFolder, { recursive: true, force: true });
    }
    throw error;
  }
}

module.exports = {
  createVerifiedBackup,
  getDatabaseCounts,
  getDatabasePhotoReferences,
  resolveBackupPhotoReferences,
  removeSqliteSidecars,
  validateDatabaseFileCopy,
  validateRestorePhotoConflicts,
};
