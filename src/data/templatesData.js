/**
 * Comprehensive Photobooth Template Catalog & Definitions
 * Supports:
 * 1. 2x2 photo grid (4 photos)
 * 2. 3-photo vertical strip (3 photos)
 * 3. 4-photo vertical strip (4 photos)
 * 4. 3-photo horizontal strip (3 photos)
 * 5. Portrait layout (hero + 2 insets)
 * 6. Landscape layout (4 horizontal cards)
 * 7. Single-photo layout (1 high-res hero photo)
 *
 * Each template specifies dimensions in canvas pixels (scalable to 300DPI print standard)
 * and slots defined with relative coordinates (x, y, width, height: 0 to 1) for precise placement.
 */

import { normalizeTemplate } from '../services/templateLayout.js';

export const INITIAL_TEMPLATES = [
  {
    id: 'tpl-2x2',
    name: '2×2 Emerald Grid',
    layoutType: '2x2',
    shots: 4,
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    aspectRatio: '2:3',
    dimensionsLabel: '1200 × 1800 px (4×6")',
    active: true,
    accent: '#064E3B',
    description: 'Four balanced symmetrical frames with gold crest and custom event header.',
    // Slots in normalized coordinate percentages [0..1]
    slots: [
      { id: 0, x: 0.08, y: 0.12, width: 0.40, height: 0.36 },
      { id: 1, x: 0.52, y: 0.12, width: 0.40, height: 0.36 },
      { id: 2, x: 0.08, y: 0.51, width: 0.40, height: 0.36 },
      { id: 3, x: 0.52, y: 0.51, width: 0.40, height: 0.36 },
    ],
    footerArea: { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
  },
  {
    id: 'tpl-strip-3',
    name: '3-Photo Vertical Strip',
    layoutType: 'strip-3-vertical',
    shots: 3,
    orientation: 'Portrait',
    width: 600,
    height: 1800,
    aspectRatio: '1:3',
    dimensionsLabel: '600 × 1800 px (2×6")',
    active: true,
    accent: '#059669',
    description: 'Classic 2×6 photobooth vertical strip with 3 stacked frames.',
    slots: [
      { id: 0, x: 0.10, y: 0.08, width: 0.80, height: 0.24 },
      { id: 1, x: 0.10, y: 0.35, width: 0.80, height: 0.24 },
      { id: 2, x: 0.10, y: 0.62, width: 0.80, height: 0.24 },
    ],
    footerArea: { x: 0.10, y: 0.88, width: 0.80, height: 0.09 },
  },
  {
    id: 'tpl-strip-4',
    name: '4-Photo Vertical Strip',
    layoutType: 'strip-4-vertical',
    shots: 4,
    orientation: 'Portrait',
    width: 600,
    height: 1800,
    aspectRatio: '1:3',
    dimensionsLabel: '600 × 1800 px (2×6")',
    active: true,
    accent: '#C9A227',
    description: 'Signature 4-pose vertical strip for energetic wedding & party sessions.',
    slots: [
      { id: 0, x: 0.10, y: 0.06, width: 0.80, height: 0.19 },
      { id: 1, x: 0.10, y: 0.27, width: 0.80, height: 0.19 },
      { id: 2, x: 0.10, y: 0.48, width: 0.80, height: 0.19 },
      { id: 3, x: 0.10, y: 0.69, width: 0.80, height: 0.19 },
    ],
    footerArea: { x: 0.10, y: 0.90, width: 0.80, height: 0.07 },
  },
  {
    id: 'tpl-strip-3-horizontal',
    name: '3-Photo Horizontal Strip',
    layoutType: 'strip-3-horizontal',
    shots: 3,
    orientation: 'Landscape',
    width: 1800,
    height: 600,
    aspectRatio: '3:1',
    dimensionsLabel: '1800 × 600 px (6×2")',
    active: true,
    accent: '#047857',
    description: 'Horizontal panorama strip layout with 3 consecutive landscape poses.',
    slots: [
      { id: 0, x: 0.04, y: 0.10, width: 0.28, height: 0.80 },
      { id: 1, x: 0.36, y: 0.10, width: 0.28, height: 0.80 },
      { id: 2, x: 0.68, y: 0.10, width: 0.28, height: 0.80 },
    ],
    footerArea: { x: 0.04, y: 0.92, width: 0.92, height: 0.06 },
  },
  {
    id: 'tpl-portrait',
    name: 'Portrait Editorial',
    layoutType: 'portrait-editorial',
    shots: 3,
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    aspectRatio: '2:3',
    dimensionsLabel: '1200 × 1800 px (4×6")',
    active: true,
    accent: '#065F46',
    description: 'Prominent hero top frame with two complementary bottom candid shots.',
    slots: [
      { id: 0, x: 0.08, y: 0.09, width: 0.84, height: 0.48 },
      { id: 1, x: 0.08, y: 0.60, width: 0.40, height: 0.27 },
      { id: 2, x: 0.52, y: 0.60, width: 0.40, height: 0.27 },
    ],
    footerArea: { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
  },
  {
    id: 'tpl-landscape',
    name: 'Landscape Postcard',
    layoutType: 'landscape-postcard',
    shots: 4,
    orientation: 'Landscape',
    width: 1800,
    height: 1200,
    aspectRatio: '3:2',
    dimensionsLabel: '1800 × 1200 px (6×4")',
    active: true,
    accent: '#064E3B',
    description: 'Wide postcard layout featuring 4 widescreen photos with central gold monogram.',
    slots: [
      { id: 0, x: 0.06, y: 0.08, width: 0.42, height: 0.38 },
      { id: 1, x: 0.52, y: 0.08, width: 0.42, height: 0.38 },
      { id: 2, x: 0.06, y: 0.50, width: 0.42, height: 0.38 },
      { id: 3, x: 0.52, y: 0.50, width: 0.42, height: 0.38 },
    ],
    footerArea: { x: 0.06, y: 0.90, width: 0.88, height: 0.07 },
  },
  {
    id: 'tpl-single',
    name: 'Single Hero Portrait',
    layoutType: 'single-photo',
    shots: 1,
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    aspectRatio: '2:3',
    dimensionsLabel: '1200 × 1800 px (4×6")',
    active: true,
    accent: '#D4AF37',
    description: 'High-impact full-bleed single portrait keepsake with gold border.',
    slots: [
      { id: 0, x: 0.08, y: 0.08, width: 0.84, height: 0.78 },
    ],
    footerArea: { x: 0.08, y: 0.88, width: 0.84, height: 0.09 },
  },
];

// Local storage persistent repository
const TEMPLATES_STORAGE_KEY = 'photobooth_templates_catalog_v1';

export function getStoredTemplates() {
  try {
    const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeTemplate).filter(Boolean);
      }
    }
  } catch (err) {
    console.warn('Failed to load templates from localStorage, using defaults:', err);
  }
  return INITIAL_TEMPLATES;
}

export function saveStoredTemplates(templates) {
  try {
    const normalized = (Array.isArray(templates) ? templates : [])
      .map(normalizeTemplate)
      .filter(Boolean);
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(normalized));
  } catch (err) {
    console.error('Failed to save templates to localStorage:', err);
  }
}
