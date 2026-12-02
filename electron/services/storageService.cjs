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

function sanitizeCode(code) {
  return String(code || 'SESSION')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
}

function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') {
    throw new Error('Image dataUrl must be a string.');
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid image data URL format.');
  }
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  return { mimeType, ext, buffer };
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
  fs.writeFileSync(absPath, buffer);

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
  fs.writeFileSync(absPath, buffer);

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
  const root = getPhotosRootDir();
  const dest = path.join(targetDir, `lumina-photos-backup-${Date.now()}`);
  fs.mkdirSync(dest, { recursive: true });
  if (fs.existsSync(root)) {
    fs.cpSync(root, dest, { recursive: true });
  }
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
  fs.writeFileSync(absolutePath, buffer, { flag: 'wx' });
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
};
