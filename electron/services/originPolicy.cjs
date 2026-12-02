const path = require('node:path');
const { pathToFileURL } = require('node:url');

/**
 * Builds a strict IPC navigation/sender origin checker.
 * Production only trusts URLs under the installed app directory, not arbitrary
 * file:// pages. Development trusts only the configured Vite dev server.
 */
function createAllowedOriginChecker({ isDev, devServerUrl, appPath }) {
  const devPrefix = String(devServerUrl || '').replace(/\/+$/, '');
  const normalizedAppPath = String(appPath || '').replace(/[\\/]+$/, '');
  const appPrefix = normalizedAppPath
    ? pathToFileURL(`${normalizedAppPath}${path.sep}`).href
    : '';

  return function isAllowedOrigin(targetUrl) {
    if (typeof targetUrl !== 'string' || !targetUrl) return false;

    if (isDev) {
      if (!devPrefix) return false;
      return (
        targetUrl === devPrefix ||
        targetUrl.startsWith(`${devPrefix}/`) ||
        targetUrl.startsWith(`${devPrefix}?`) ||
        targetUrl.startsWith(`${devPrefix}#`)
      );
    }

    return Boolean(appPrefix) && targetUrl.startsWith(appPrefix);
  };
}

module.exports = { createAllowedOriginChecker };
