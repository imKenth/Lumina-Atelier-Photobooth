import { isRealCapturedPhotoSlot } from './photoValidation.js';

/**
 * Shared template slot geometry and validation.
 *
 * This module is intentionally dependency-free so it can be used by the booth
 * context, admin template editor, canvas renderer, previews and Node tests.
 */

export const MAX_TEMPLATE_SHOTS = 6;
const EPSILON = 0.000001;

const CANONICAL_SLOTS = {
  '2x2': [
    { x: 0.08, y: 0.12, width: 0.4, height: 0.36 },
    { x: 0.52, y: 0.12, width: 0.4, height: 0.36 },
    { x: 0.08, y: 0.51, width: 0.4, height: 0.36 },
    { x: 0.52, y: 0.51, width: 0.4, height: 0.36 },
  ],
  'strip-3-vertical': [
    { x: 0.1, y: 0.08, width: 0.8, height: 0.24 },
    { x: 0.1, y: 0.35, width: 0.8, height: 0.24 },
    { x: 0.1, y: 0.62, width: 0.8, height: 0.24 },
  ],
  'strip-4-vertical': [
    { x: 0.1, y: 0.06, width: 0.8, height: 0.19 },
    { x: 0.1, y: 0.27, width: 0.8, height: 0.19 },
    { x: 0.1, y: 0.48, width: 0.8, height: 0.19 },
    { x: 0.1, y: 0.69, width: 0.8, height: 0.19 },
  ],
  'strip-3-horizontal': [
    { x: 0.04, y: 0.1, width: 0.28, height: 0.8 },
    { x: 0.36, y: 0.1, width: 0.28, height: 0.8 },
    { x: 0.68, y: 0.1, width: 0.28, height: 0.8 },
  ],
  'portrait-editorial': [
    { x: 0.08, y: 0.09, width: 0.84, height: 0.48 },
    { x: 0.08, y: 0.6, width: 0.4, height: 0.27 },
    { x: 0.52, y: 0.6, width: 0.4, height: 0.27 },
  ],
  'landscape-postcard': [
    { x: 0.06, y: 0.08, width: 0.42, height: 0.38 },
    { x: 0.52, y: 0.08, width: 0.42, height: 0.38 },
    { x: 0.06, y: 0.5, width: 0.42, height: 0.38 },
    { x: 0.52, y: 0.5, width: 0.42, height: 0.38 },
  ],
  'single-photo': [{ x: 0.08, y: 0.08, width: 0.84, height: 0.78 }],
};

export const LAYOUT_DEFAULTS = {
  '2x2': { shots: 4, orientation: 'Portrait', width: 1200, height: 1800, aspectRatio: '2:3' },
  'strip-3-vertical': { shots: 3, orientation: 'Portrait', width: 600, height: 1800, aspectRatio: '1:3' },
  'strip-4-vertical': { shots: 4, orientation: 'Portrait', width: 600, height: 1800, aspectRatio: '1:3' },
  'strip-3-horizontal': { shots: 3, orientation: 'Landscape', width: 1800, height: 600, aspectRatio: '3:1' },
  'portrait-editorial': { shots: 3, orientation: 'Portrait', width: 1200, height: 1800, aspectRatio: '2:3' },
  'landscape-postcard': { shots: 4, orientation: 'Landscape', width: 1800, height: 1200, aspectRatio: '3:2' },
  'single-photo': { shots: 1, orientation: 'Portrait', width: 1200, height: 1800, aspectRatio: '2:3' },
};

export function getLayoutDefaults(layoutType) {
  return { ...(LAYOUT_DEFAULTS[layoutType] || LAYOUT_DEFAULTS['2x2']) };
}

export function normalizeShotCount(value, fallback = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(MAX_TEMPLATE_SHOTS, Math.max(1, Math.round(parsed)));
}

export function normalizeOrientation(value) {
  return value === 'Landscape' ? 'Landscape' : 'Portrait';
}

function generateVerticalSlots(count) {
  const top = 0.06;
  const usableHeight = 0.79;
  const gap = 0.018;
  const height = (usableHeight - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, id) => ({
    id,
    x: 0.1,
    y: top + id * (height + gap),
    width: 0.8,
    height,
  }));
}

function generateHorizontalSlots(count) {
  const left = 0.04;
  const usableWidth = 0.92;
  const gap = 0.018;
  const width = (usableWidth - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, id) => ({
    id,
    x: left + id * (width + gap),
    y: 0.12,
    width,
    height: 0.76,
  }));
}

function generateGridSlots(count, orientation) {
  const columns =
    count === 1
      ? 1
      : orientation === 'Landscape' && count <= 3
      ? count
      : Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const left = 0.08;
  const top = 0.1;
  const usableWidth = 0.84;
  const usableHeight = 0.76;
  const gap = 0.02;
  const width = (usableWidth - gap * (columns - 1)) / columns;
  const height = (usableHeight - gap * (rows - 1)) / rows;

  return Array.from({ length: count }, (_, id) => ({
    id,
    x: left + (id % columns) * (width + gap),
    y: top + Math.floor(id / columns) * (height + gap),
    width,
    height,
  }));
}

/**
 * Builds a deterministic, non-overlapping slot configuration for any template.
 */
export function generateSlotsForTemplate(template = {}) {
  const layoutType = String(template.layoutType || 'custom-grid');
  const orientation = normalizeOrientation(template.orientation);
  const shots = normalizeShotCount(template.shots);
  const canonical = CANONICAL_SLOTS[layoutType];

  if (canonical && canonical.length === shots) {
    return canonical.map((slot, id) => ({ ...slot, id }));
  }

  if (shots === 1 || layoutType.includes('single')) {
    return CANONICAL_SLOTS['single-photo'].map((slot) => ({ ...slot, id: 0 }));
  }

  if (layoutType.includes('strip-3-horizontal') || (orientation === 'Landscape' && layoutType.includes('strip'))) {
    return generateHorizontalSlots(shots);
  }

  if (layoutType.includes('strip')) {
    return generateVerticalSlots(shots);
  }

  return generateGridSlots(shots, orientation);
}

function isValidRect(rect) {
  if (!rect || typeof rect !== 'object') return false;
  const { x, y, width, height } = rect;
  return (
    [x, y, width, height].every(Number.isFinite) &&
    x >= -EPSILON &&
    y >= -EPSILON &&
    width > EPSILON &&
    height > EPSILON &&
    x + width <= 1 + EPSILON &&
    y + height <= 1 + EPSILON
  );
}

function rectsOverlap(a, b) {
  const overlapWidth = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapHeight = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return overlapWidth > EPSILON && overlapHeight > EPSILON;
}

/**
 * Validates shot count, slot count, bounds and overlap.
 */
export function validateTemplateDefinition(template = {}) {
  const errors = [];
  const shots = normalizeShotCount(template.shots);
  const slots = Array.isArray(template.slots) ? template.slots : [];

  if (!Number.isInteger(Number(template.shots)) || Number(template.shots) < 1 || Number(template.shots) > MAX_TEMPLATE_SHOTS) {
    errors.push(`Shot count must be an integer between 1 and ${MAX_TEMPLATE_SHOTS}.`);
  }
  if (slots.length !== shots) {
    errors.push(`Expected ${shots} photo slot(s), found ${slots.length}.`);
  }
  slots.forEach((slot, index) => {
    if (!isValidRect(slot)) {
      errors.push(`Slot #${index + 1} has invalid bounds.`);
    }
  });
  for (let i = 0; i < slots.length; i += 1) {
    if (!isValidRect(slots[i])) continue;
    for (let j = i + 1; j < slots.length; j += 1) {
      if (isValidRect(slots[j]) && rectsOverlap(slots[i], slots[j])) {
        errors.push(`Slot #${i + 1} overlaps slot #${j + 1}.`);
        break;
      }
    }
  }

  return { valid: errors.length === 0, errors, shots, slots };
}

/**
 * Returns a safe template object. Invalid or stale slot configurations are
 * regenerated instead of being rendered (which is what caused duplicate photos).
 */
export function normalizeTemplate(template = {}) {
  if (!template || typeof template !== 'object') return null;

  const layoutType = String(template.layoutType || 'custom-grid');
  const orientation = normalizeOrientation(template.orientation);
  const shots = normalizeShotCount(template.shots);
  const candidate = { ...template, shots, orientation, layoutType };
  const validation = validateTemplateDefinition(candidate);
  const width = Number(template.width) > 0 ? Math.round(Number(template.width)) : 1200;
  const height = Number(template.height) > 0 ? Math.round(Number(template.height)) : 1800;

  return {
    ...template,
    id: String(template.id || template.templateKey || `tpl-${Date.now()}`),
    templateKey: String(template.templateKey || template.id || `tpl-${Date.now()}`),
    layoutType,
    orientation,
    shots,
    width,
    height,
    active: Boolean(template.active ?? template.isActive),
    isActive: Boolean(template.isActive ?? template.active),
    aspectRatio: template.aspectRatio || `${width}:${height}`,
    dimensionsLabel: template.dimensionsLabel || `${width} × ${height} px`,
    accent: template.accent || '#064E3B',
    slots: validation.valid
      ? validation.slots.map((slot, id) => ({ ...slot, id }))
      : generateSlotsForTemplate(candidate),
    footerArea: template.footerArea || { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
  };
}

export function getValidatedSlots(template = {}) {
  return normalizeTemplate(template)?.slots || [];
}

export function templateFingerprint(template = {}) {
  const safe = normalizeTemplate(template);
  if (!safe) return '';
  return [
    safe.id,
    safe.layoutType,
    safe.shots,
    safe.orientation,
    safe.width,
    safe.height,
    ...safe.slots.flatMap((slot) => [slot.x, slot.y, slot.width, slot.height]),
  ]
    .map((part) => String(part))
    .join('|');
}

/**
 * Produces an exact-length photo array for the active template. Entries from a
 * previous template/session are dropped unless they are real captured images.
 */
export function isCapturedPhotoSlot(slot) {
  return isRealCapturedPhotoSlot(slot);
}

export function reconcileCapturedSlots(captured, template = {}) {
  const shots = normalizeShotCount(template.shots);
  const source = Array.isArray(captured) ? captured : [];

  return Array.from({ length: shots }, (_, index) => {
    const item = source[index];
    const hasMatchingOrder = Number(item?.shotNumber) === index + 1;
    if (!hasMatchingOrder || !isRealCapturedPhotoSlot(item)) return null;
    return { ...item, shotNumber: index + 1 };
  });
}

export function areRequiredPhotoSlotsComplete(captured, template = {}) {
  const shots = normalizeShotCount(template.shots);
  return Array.isArray(captured) &&
    captured.length >= shots &&
    Array.from({ length: shots }, (_, index) =>
      isRealCapturedPhotoSlot(captured[index]) &&
      Number(captured[index].shotNumber) === index + 1
    ).every(Boolean);
}

/**
 * Describes what a template switch would do to the current photos.
 * Only photos whose shot number matches the target slot are preserved.
 */
export function getTemplateSwitchImpact(captured, targetTemplate = {}) {
  const next = reconcileCapturedSlots(captured, targetTemplate);
  const beforeCount = (Array.isArray(captured) ? captured : []).filter(isCapturedPhotoSlot).length;
  const preservedCount = next.filter(isCapturedPhotoSlot).length;

  return {
    preservedCount,
    removedCount: Math.max(0, beforeCount - preservedCount),
    addedCount: Math.max(0, next.length - beforeCount),
    nextSlots: next,
  };
}
