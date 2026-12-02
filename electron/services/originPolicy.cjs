const path = require('node:path');
const { fileURLToPath } = require('node:url');

/**
 * Resolve a path for comparison. Windows paths are case-insensitive, so both
 * sides are normalized to lower case before the containment check.
 */
function normalizePathForComparison(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Returns true only when candidatePath is a file inside parentPath. The parent
 * directory itself is not an acceptable application origin.
 */
function isContainedFile(parentPath, candidatePath) {
  const parent = normalizePathForComparison(parentPath);
  const candidate = normalizePathForComparison(candidatePath);
  const relative = path.relative(parent, candidate);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Builds a strict IPC navigation/sender origin checker.
 * Production only trusts file URLs that resolve to a file inside the installed
 * application directory. Development trusts only the configured Vite origin.
 */
function createAllowedOriginChecker({ isDev, devServerUrl, appPath }) {
  let devOrigin = null;
  if (isDev) {
    try {
      const parsedDevUrl = new URL(devServerUrl);
      if (parsedDevUrl.protocol === 'http:' || parsedDevUrl.protocol === 'https:') {
        devOrigin = parsedDevUrl.origin;
      }
    } catch {
      devOrigin = null;
    }
  }

  const normalizedAppPath = String(appPath || '').trim();

  return function isAllowedOrigin(targetUrl) {
    if (typeof targetUrl !== 'string' || !targetUrl || targetUrl.includes('\0')) {
      return false;
    }

    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return false;
    }

    if (isDev) {
      if (!devOrigin) return false;
      if (parsed.origin !== devOrigin) return false;
      if (parsed.username || parsed.password) return false;
      return true;
    }

    if (parsed.protocol !== 'file:') return false;
    // Reject UNC/network file URLs. Local file URLs have an empty host or the
    // explicit localhost host.
    if (parsed.host && parsed.host !== 'localhost') return false;
    if (!normalizedAppPath) return false;

    let candidatePath;
    try {
      candidatePath = fileURLToPath(parsed);
    } catch {
      return false;
    }

    if (!candidatePath || candidatePath.includes('\0')) return false;

    try {
      return isContainedFile(normalizedAppPath, candidatePath);
    } catch {
      return false;
    }
  };
}

module.exports = { createAllowedOriginChecker };
