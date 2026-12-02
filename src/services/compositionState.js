import { templateFingerprint } from './templateLayout.js';

/**
 * Stable, dependency-free fingerprints used to decide whether a displayed or
 * saved export still belongs to the current session.
 */

function hashString(value) {
  const text = String(value ?? '');
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function stableSerialize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`)
    .join(',')}}`;
}

export function buildCompositionFingerprint({
  template,
  capturedSlots = [],
  editorConfig = {},
  sessionId = null,
}) {
  const photos = (Array.isArray(capturedSlots) ? capturedSlots : [])
    .map((slot, index) => {
      if (!slot || typeof slot.dataUrl !== 'string' || slot.dataUrl.length === 0) {
        return `${index}:empty`;
      }
      const shotNumber = Number(slot.shotNumber) || index + 1;
      return `${shotNumber}:${slot.dataUrl.length}:${hashString(slot.dataUrl)}`;
    })
    .join('|');

  return [
    sessionId || 'no-session',
    templateFingerprint(template),
    photos,
    hashString(stableSerialize(editorConfig)),
  ].join('##');
}

export function isLosslessPngComposition(format) {
  return !format || format === 'image/png';
}
