const { app } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function getPhotosRootDir() {
  const dir = path.join(app.getPath('userData'), 'photos');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function cleanupStaleTemporaryPhotoFiles({ now = Date.now(), ageLimitMs = 24 * 60 * 60 * 1000 } = {}) {
  const root = getPhotosRootDir();
  let removed = 0;

  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && /^\.lumina-[a-f0-9]{32}\.tmp$/.test(entry.name)) {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs >= ageLimitMs) {
          fs.unlinkSync(fullPath);
          removed += 1;
        }
      }
    }
  }

  walk(root);
  return { removed };
}

function cleanupStalePrintTemporaryFiles({ now = Date.now(), ageLimitMs = 24 * 60 * 60 * 1000 } = {}) {
  const root = getPhotosRootDir();
  let removed = 0;
  const knownTemporaryFiles = [
    {
      directory: path.join(root, '.print-cache'),
      pattern: /^(?:PRT|TEST)-[A-Za-z0-9_-]{1,64}-[a-f0-9]{8}\.png$/,
    },
    {
      directory: path.join(root, '.print-windows'),
      pattern: /^(?:PRT|TEST)-[A-Za-z0-9_-]{1,64}-[a-f0-9]{8}\.html$/,
    },
  ];

  for (const { directory, pattern } of knownTemporaryFiles) {
    if (!fs.existsSync(directory)) continue;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isFile() || !pattern.test(entry.name)) continue;
      const fullPath = path.join(directory, entry.name);
      if (now - fs.statSync(fullPath).mtimeMs >= ageLimitMs) {
        fs.unlinkSync(fullPath);
        removed += 1;
      }
    }
  }
  return { removed };
}

function sanitizeCode(code) {
  return String(code || 'SESSION')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
}

function parseDataUrl(dataUrl) {
  const maxBytes = 64 * 1024 * 1024;
  if (typeof dataUrl !== 'string') {
    throw new Error('Image dataUrl must be a string.');
  }
  if (dataUrl.length > Math.ceil((maxBytes * 4) / 3) + 128) {
    throw new Error('Image data exceeds the 64 MB storage limit.');
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) {
    throw new Error('Invalid image data URL format.');
  }
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error('Image data exceeds the 64 MB storage limit or is empty.');
  }
  const isPng =
    mimeType === 'image/png' &&
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg =
    mimeType === 'image/jpeg' &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isWebp =
    mimeType === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!isPng && !isJpeg && !isWebp) {
    throw new Error('Image content does not match its declared format.');
  }
  return { mimeType, ext, buffer };
}

function writeFileAtomically(filePath, buffer) {
  const tempPath = path.join(
    path.dirname(filePath),
    `.lumina-${crypto.randomBytes(16).toString('hex')}.tmp`
  );
  let descriptor;
  try {
    descriptor = fs.openSync(tempPath, 'wx');
    fs.writeFileSync(descriptor, buffer);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw error;
  }
}

/**
 * Resolves a relative photo path safely inside userData/photos (prevents path traversal).
 */
function resolveSafePhotoPath(relativeOrAbsPath) {
  const root = path.resolve(getPhotosRootDir());
  const candidate = path.isAbsolute(relativeOrAbsPath)
    ? path.resolve(relativeOrAbsPath)
    : path.resolve(root, relativeOrAbsPath);

  if (!candidate.startsWith(root + path.sep) && candidate !== root) {
    throw new Error('Unauthorized photo path outside storage root.');
  }
  return candidate;
}

/**
 * Saves an original captured photo into userData/photos/<sessionCode>/originals/
 */
function saveOriginalPhoto({ sessionCode, photoOrder = 0, dataUrl }) {
  const { ext, mimeType, buffer } = parseDataUrl(dataUrl);
  const safeSession = sanitizeCode(sessionCode);
  const root = getPhotosRootDir();
  const originalsDir = path.join(root, safeSession, 'originals');
  fs.mkdirSync(originalsDir, { recursive: true });

  const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const filename = `shot-${Number(photoOrder) + 1}-${uniqueSuffix}.${ext}`;
  const absPath = path.join(originalsDir, filename);
  writeFileAtomically(absPath, buffer);

  const relativePath = path.relative(root, absPath).replace(/\\/g, '/');
  return { relativePath, absolutePath: absPath, size: buffer.length, mimeType };
}

/**
 * Saves a final edited composition into userData/photos/<sessionCode>/edited/
 */
function saveEditedComposition({ sessionCode, dataUrl }) {
  const { ext, buffer } = parseDataUrl(dataUrl);
  const safeSession = sanitizeCode(sessionCode);
  const root = getPhotosRootDir();
  const editedDir = path.join(root, safeSession, 'edited');
  fs.mkdirSync(editedDir, { recursive: true });

  const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const filename = `composition-${uniqueSuffix}.${ext}`;
  const absPath = path.join(editedDir, filename);
  writeFileAtomically(absPath, buffer);

  const relativePath = path.relative(root, absPath).replace(/\\/g, '/');
  return { relativePath, absolutePath: absPath, size: buffer.length };
}

/**
 * Reads an image from storage and returns a data URL, handling missing files gracefully.
 */
function readStoredImageAsDataUrl(storedPath) {
  if (!storedPath) {
    return { exists: false, dataUrl: null };
  }
  try {
    const absPath = resolveSafePhotoPath(storedPath);
    if (!fs.existsSync(absPath)) {
      return { exists: false, dataUrl: null };
    }
    const ext = path.extname(absPath).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/jpeg';
    const base64 = fs.readFileSync(absPath).toString('base64');
    return { exists: true, dataUrl: `data:${mime};base64,${base64}` };
  } catch (err) {
    console.warn('Could not read stored image:', storedPath, err.message);
    return { exists: false, dataUrl: null };
  }
}

/**
 * Deletes a stored image file if it exists.
 */
function deleteStoredImage(storedPath) {
  if (!storedPath) return false;
  try {
    const absPath = resolveSafePhotoPath(storedPath);
    if (fs.existsSync(absPath)) {
      fs.unlinkSync(absPath);
      return true;
    }
  } catch (err) {
    console.warn('Could not delete stored image:', storedPath, err.message);
  }
  return false;
}

/**
 * Copies the entire photos directory to a target backup folder.
 */
function backupPhotosToDirectory(targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  const root = fs.realpathSync(getPhotosRootDir());
  const destination = fs.realpathSync(targetDir);
  const relativeDestination = path.relative(root, destination);
  if (
    relativeDestination === '' ||
    (!relativeDestination.startsWith(`..${path.sep}`) &&
      relativeDestination !== '..' &&
      !path.isAbsolute(relativeDestination))
  ) {
    throw new Error('Choose a backup destination outside the live photo storage folder.');
  }
  const dest = path.join(destination, `lumina-photos-backup-${Date.now()}`);
  fs.mkdirSync(dest, { recursive: false });
  fs.cpSync(root, dest, { recursive: true, errorOnExist: true, force: false });
  return { success: true, path: dest };
}

/**
 * Computes storage statistics (total files & bytes) for Settings / Backup page.
 */
function getStorageStats() {
  const root = getPhotosRootDir();
  let totalFiles = 0;
  let totalBytes = 0;

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        totalFiles += 1;
        totalBytes += fs.statSync(full).size;
      }
    }
  }

  walk(root);
  return { photosDir: root, totalFiles, totalBytes };
}

function saveEventFooterPhotoInRoot(dataUrl, photosRoot) {
  const maxBytes = 10 * 1024 * 1024;
  if (typeof dataUrl !== 'string' || dataUrl.length > Math.ceil((maxBytes * 4) / 3) + 128) {
    throw new Error('Event footer photo must be smaller than 10 MB.');
  }
  const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
  if (Buffer.from(encoded, 'base64').length > maxBytes) {
    throw new Error('Event footer photo must be smaller than 10 MB.');
  }

  const { mimeType, ext, buffer } = parseDataUrl(dataUrl);
  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error('Event footer photo must be smaller than 10 MB.');
  }

  const isPng =
    mimeType === 'image/png' &&
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg =
    mimeType === 'image/jpeg' &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isWebp =
    mimeType === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!isPng && !isJpeg && !isWebp) {
    throw new Error('Event footer photo content does not match its image format.');
  }

  const directory = path.join(photosRoot, 'event-footers');
  fs.mkdirSync(directory, { recursive: true });
  const fileName = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  const absolutePath = path.join(directory, fileName);
  writeFileAtomically(absolutePath, buffer);
  return {
    relativePath: path.relative(photosRoot, absolutePath).replace(/\\/g, '/'),
    size: buffer.length,
    mimeType,
  };
}

function saveEventFooterPhoto(dataUrl) {
  return saveEventFooterPhotoInRoot(dataUrl, getPhotosRootDir());
}

module.exports = {
  getPhotosRootDir,
  saveOriginalPhoto,
  saveEditedComposition,
  saveEventFooterPhoto,
  saveEventFooterPhotoInRoot,
  readStoredImageAsDataUrl,
  resolveSafePhotoPath,
  deleteStoredImage,
  backupPhotosToDirectory,
  getStorageStats,
  cleanupStaleTemporaryPhotoFiles,
  cleanupStalePrintTemporaryFiles,
};
