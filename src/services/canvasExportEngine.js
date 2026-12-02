/**
 * High-Performance HTML5 Canvas Composition & Export Engine
 *
 * Handles:
 * 1. Background rendering (solid, gradient, borders)
 * 2. Slot-by-slot photo placement with crop, rotation, zoom, flip
 * 3. Pixel-level photo adjustments (brightness, contrast, saturation, warmth, exposure, blur)
 * 4. Decorative frames (Wedding lace, Birthday confetti, Christmas pine, Minimalist noir, Gold filigree)
 * 5. Stickers & embellishments
 * 6. Typography (event banner, date, custom user text, watermark, alignment, fonts, colors)
 * 7. High-res PNG & JPEG export (download or DataURL)
 */

import { EDITOR_BACKGROUNDS, PHOTO_FILTERS, THEME_FRAMES } from '../data/editorAssets.js';
import { validateCanvasDimensions } from './canvasSafety.js';
import { normalizeTemplate } from './templateLayout.js';

// Cache loaded images to prevent repeated asynchronous decoding
const imageCache = new Map();
const MAX_CACHED_IMAGE_PIXELS = 32_000_000;

function cacheLoadedImage(src, image) {
  imageCache.delete(src);
  imageCache.set(src, image);

  let cachedPixels = 0;
  for (const cachedImage of imageCache.values()) {
    cachedPixels += cachedImage.naturalWidth * cachedImage.naturalHeight;
  }
  while (cachedPixels > MAX_CACHED_IMAGE_PIXELS && imageCache.size > 1) {
    const [oldestKey, oldestImage] = imageCache.entries().next().value;
    imageCache.delete(oldestKey);
    cachedPixels -= oldestImage.naturalWidth * oldestImage.naturalHeight;
  }
}

function loadImage(src) {
  if (!src) return Promise.reject(new Error('No image source provided'));
  if (imageCache.has(src)) {
    const cached = imageCache.get(src);
    if (cached.complete && cached.naturalWidth > 0) {
      return Promise.resolve(cached);
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        validateCanvasDimensions(img.naturalWidth, img.naturalHeight);
        cacheLoadedImage(src, img);
      } catch (error) {
        reject(error);
        return;
      }
      resolve(img);
    };
    img.onerror = (err) => {
      reject(new Error('Image decoding failed in the canvas renderer.', { cause: err }));
    };
    img.src = src;
  });
}

/**
 * Builds CSS filter string from adjustment parameters
 */
export function buildCanvasFilterString(adjustments = {}, filterId = 'original') {
  const {
    brightness = 0, // -50 to 50
    contrast = 0,   // -50 to 50
    saturation = 0, // -100 to 100
    warmth = 0,     // -50 to 50
    exposure = 0,   // -50 to 50
    blur = 0,       // 0 to 10px
  } = adjustments;

  // Provide a subtle studio baseline lift (+6% brightness, +3% contrast)
  // so dim webcam captures are naturally illuminated without clipping highlights
  const bVal = 106 + brightness + (exposure * 1.6);
  const cVal = 103 + contrast;
  const sVal = 105 + saturation;
  const sepiaVal = warmth > 0 ? warmth * 0.8 : 0;
  const hueVal = warmth < 0 ? warmth * 1.5 : 0; // negative warmth shifts towards cool crisp blue

  const filters = [];
  const preset =
    PHOTO_FILTERS.find((filter) => filter.id === filterId) || PHOTO_FILTERS[0];
  if (preset?.canvasFilter) filters.push(preset.canvasFilter);
  filters.push(`brightness(${Math.max(10, bVal)}%)`);
  filters.push(`contrast(${Math.max(10, cVal)}%)`);
  filters.push(`saturate(${Math.max(0, sVal)}%)`);
  if (sepiaVal > 0) filters.push(`sepia(${sepiaVal}%)`);
  if (hueVal !== 0) filters.push(`hue-rotate(${hueVal}deg)`);
  if (blur > 0) filters.push(`blur(${blur}px)`);

  return filters.join(' ');
}

/**
 * Draw decorative frame motifs on photo slot
 */
function drawSlotDecorations(ctx, slotRect, frameTheme) {
  const { x, y, width, height } = slotRect;
  ctx.save();

  if (frameTheme.id === 'gold-filigree') {
    // Elegant double gold line with corner diamond accents
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, width, height);

    ctx.strokeStyle = '#064E3B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 5, y + 5, width - 10, height - 10);

    // Corner diamonds
    const corners = [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height],
    ];
    ctx.fillStyle = '#D4AF37';
    corners.forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (frameTheme.id === 'wedding-lace') {
    // Scalloped ivory lace inner border
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 2, y - 2, width + 4, height + 4);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(x + 4, y + 4, width - 8, height - 8);
    ctx.setLineDash([]);
  } else if (frameTheme.id === 'birthday-confetti') {
    // Colorful party border
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, width, height);

    // Confetti dots along perimeter
    const colors = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6'];
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = colors[i % colors.length];
      const dotX = x + (width / 16) * i + 4;
      ctx.beginPath();
      ctx.arc(dotX, y - 3, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(dotX, y + height + 3, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (frameTheme.id === 'christmas-pine') {
    // Deep emerald & crimson holiday border
    ctx.strokeStyle = '#064E3B';
    ctx.lineWidth = 6;
    ctx.strokeRect(x - 3, y - 3, width + 6, height + 6);

    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, width - 6, height - 6);
  } else if (frameTheme.id === 'floral-eucalyptus') {
    // Sage botanical hairline border
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, width, height);
  } else if (frameTheme.id === 'minimal-noir') {
    // Clean solid slate-black border
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 5;
    ctx.strokeRect(x, y, width, height);
  } else {
    // Minimal standard gold line
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, width, height);
  }

  ctx.restore();
}

/**
 * Main composition render routine: draws template, photos, frames, text and stickers onto target canvas
 */
const eventFooterImageCache = new Map();

async function loadEventFooterPhoto(storedPath) {
  if (!storedPath || typeof window === 'undefined' || !window.electronAPI?.storageReadImage) {
    return null;
  }
  if (!eventFooterImageCache.has(storedPath)) {
    const request = window.electronAPI
      .storageReadImage(storedPath)
      .then((result) => {
        if (!result?.exists || !result.dataUrl) {
          throw new Error('Stored event footer photo is missing.');
        }
        return loadImage(result.dataUrl);
      })
      .catch((error) => {
        eventFooterImageCache.delete(storedPath);
        console.warn('Could not load event footer photo:', error.message);
        return null;
      });
    eventFooterImageCache.set(storedPath, request);
  }
  return eventFooterImageCache.get(storedPath);
}

export function calculateEventFooterLayout(template, hasPhoto = false) {
  const width = Math.max(1, Number(template?.width) || 1);
  const height = Math.max(1, Number(template?.height) || 1);
  const area = template?.footerArea || { x: 0.08, y: 0.89, width: 0.84, height: 0.08 };
  const slots = Array.isArray(template?.slots) ? template.slots : [];
  const lastPhotoBottom = slots.reduce(
    (bottom, slot) => {
      const slotBottom = Number(slot?.y) + Number(slot?.height);
      return Number.isFinite(slotBottom) ? Math.max(bottom, slotBottom) : bottom;
    },
    0
  );
  const margin = Math.min(16, width / 2, height / 2);
  const gap = Math.max(1, Math.min(12, Math.min(width, height) * 0.008));
  const areaX = Number(area.x) || 0;
  const areaY = Number(area.y) || 0;
  const areaWidth = Math.max(0, Number(area.width) || 0);
  const areaHeight = Math.max(0, Number(area.height) || 0);
  const left = Math.max(areaX * width, margin);
  const right = Math.min((areaX + areaWidth) * width, width - margin);
  const top = Math.max(areaY * height, lastPhotoBottom * height + gap);
  const bottom = Math.min(
    (areaY + areaHeight) * height,
    height - margin
  );
  const x = left;
  const y = top;
  const footerWidth = Math.max(0, right - left);
  const footerHeight = Math.max(0, bottom - top);
  const padding = Math.min(footerWidth * 0.025, footerHeight * 0.12);
  const innerWidth = Math.max(0, footerWidth - padding * 2);
  const photoWidth = hasPhoto
    ? Math.min(innerWidth * 0.24, footerHeight * 1.8)
    : 0;
  const photoHeight = footerHeight * 0.82;
  const imageGap = Math.min(innerWidth * 0.04, footerHeight * 0.16);
  const horizontalTextWidth = Math.max(0, innerWidth - photoWidth - imageGap);
  const minimumTextWidth = Math.min(96, innerWidth * 0.35);
  const isStacked =
    hasPhoto &&
    (horizontalTextWidth < minimumTextWidth || footerWidth < footerHeight * 1.4);
  let photoBox = null;
  let textY = y;
  let textHeight = footerHeight;
  let textStart = x + padding;
  let textWidth = Math.max(0, footerWidth - padding * 2);

  if (hasPhoto && !isStacked) {
    photoBox = {
      x: x + padding,
      y: y + (footerHeight - photoHeight) / 2,
      width: photoWidth,
      height: photoHeight,
    };
    textStart = photoBox.x + photoBox.width + imageGap;
    textWidth = horizontalTextWidth;
  } else if (hasPhoto) {
    const stackedPhotoHeight = footerHeight * 0.34;
    const stackedGap = Math.min(footerHeight * 0.08, innerWidth * 0.04);
    photoBox = {
      x: x + (footerWidth - Math.min(innerWidth, stackedPhotoHeight * 1.8)) / 2,
      y: y + padding,
      width: Math.min(innerWidth, stackedPhotoHeight * 1.8),
      height: stackedPhotoHeight,
    };
    textY = photoBox.y + photoBox.height + stackedGap;
    textHeight = Math.max(0, y + footerHeight - padding - textY);
  }
  const textAlign = hasPhoto ? 'left' : 'center';

  return {
    x,
    y,
    width: footerWidth,
    height: footerHeight,
    photoBox,
    textX: hasPhoto ? textStart : x + footerWidth / 2,
    textY,
    textWidth,
    textHeight,
    textAlign,
    fontSize: Math.min(28, textHeight * 0.68, textWidth * 0.09),
    detailFontSize: Math.min(18, textHeight * 0.28, textWidth * 0.055),
    stacked: isStacked,
  };
}

export function drawContainedFooterPhoto(ctx, image, photoBox) {
  if (!photoBox?.width || !photoBox?.height) return;
  const { x, y, width, height } = photoBox;
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const drawW = Math.min(width, image.naturalWidth * scale);
  const drawH = Math.min(height, image.naturalHeight * scale);
  const drawX = Math.max(x, x + (width - drawW) / 2);
  const drawY = Math.max(y, y + (height - drawH) / 2);

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(drawX, drawY, drawW, drawH);
  ctx.drawImage(image, drawX, drawY, drawW, drawH);
  ctx.strokeStyle = '#C9A227';
  ctx.lineWidth = Math.max(1, width * 0.006);
  ctx.strokeRect(drawX, drawY, drawW, drawH);
  ctx.restore();
}

function wrapFooterText(ctx, text, maxWidth) {
  if (!text || maxWidth <= 0) return [];
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => {
      if (ctx.measureText(word).width <= maxWidth) return [word];
      const fragments = [];
      let fragment = '';
      for (const character of word) {
        const candidate = fragment + character;
        if (fragment && ctx.measureText(candidate).width > maxWidth) {
          fragments.push(fragment);
          fragment = character;
        } else {
          fragment = candidate;
        }
      }
      if (fragment) fragments.push(fragment);
      return fragments;
    });
  const lines = [];
  let line = '';
  let remaining = [...words];

  while (remaining.length) {
    const word = remaining.shift();
    const candidate = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }

    lines.push(line);
    line = word;
  }

  if (line) lines.push(line);
  return lines;
}

export async function renderTemplateCompositionToCanvas(canvas, options) {
  const {
    template,
    capturedPhotos = [],
    editorConfig = {},
    exportScale = 1, // 1 for preview canvas, 2 or 3 for high-res 300DPI export
    signal = null,
  } = options;

  if (!canvas || !template) {
    throw new Error('A target canvas and template are required to render the composition.');
  }
  const rawWidth = Number(template.width);
  const rawHeight = Number(template.height);
  validateCanvasDimensions(rawWidth, rawHeight, exportScale);
  // Always render from a validated template. A stale saved configuration with
  // too many (or overlapping) slots must never produce duplicate photos.
  const safeTemplate = normalizeTemplate(template);
  const baseW = safeTemplate.width;
  const baseH = safeTemplate.height;
  const dimensions = validateCanvasDimensions(baseW, baseH, exportScale);
  const footerPhoto = await loadEventFooterPhoto(editorConfig.eventFooterPhotoPath);
  if (signal?.cancelled) {
    offscreen.width = 0;
    offscreen.height = 0;
    return;
  }

  // Render atomically into an offscreen canvas to prevent concurrent async draws
  // (e.g. React StrictMode double-mount or rapid slider changes) from overlapping
  const offscreen = document.createElement('canvas');
  offscreen.width = dimensions.width;
  offscreen.height = dimensions.height;

  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    offscreen.width = 0;
    offscreen.height = 0;
    throw new Error('Could not allocate a 2D canvas for the composition.');
  }

  ctx.save();
  ctx.scale(exportScale, exportScale);

  // 1. Render Background
  const bg = EDITOR_BACKGROUNDS.find((b) => b.id === editorConfig.backgroundId) || EDITOR_BACKGROUNDS[0];
  if (bg.type === 'gradient' && bg.value.startsWith('linear-gradient')) {
    const grad = ctx.createLinearGradient(0, 0, baseW, baseH);
    if (bg.id === 'grad-emerald-gold') {
      grad.addColorStop(0, '#064E3B');
      grad.addColorStop(0.7, '#043629');
      grad.addColorStop(1, '#022C22');
    } else {
      grad.addColorStop(0, '#FFF1F2');
      grad.addColorStop(1, '#FEF9E7');
    }
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = bg.value;
  }
  ctx.fillRect(0, 0, baseW, baseH);

  // Outer Decorative Studio Border
  const frameTheme = THEME_FRAMES.find((f) => f.id === editorConfig.frameId) || THEME_FRAMES[0];
  ctx.strokeStyle = frameTheme.borderColor || '#D4AF37';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, baseW - 32, baseH - 32);

  // 2. Render Header Brand if enabled
  ctx.save();
  ctx.fillStyle = bg.text || '#064E3B';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 22px Inter, sans-serif';
  ctx.letterSpacing = '3px';
  ctx.fillText('LUMINA ATELIER PHOTOBOOTH', baseW / 2, 42);
  ctx.restore();

  // 3. Render Each Photo Slot
  // Strictly enforce template.shots count to prevent extra slots or duplicate images
  const slots = safeTemplate.slots;
  const filterString = buildCanvasFilterString(
    editorConfig.adjustments,
    editorConfig.filterId
  );

  for (let i = 0; i < slots.length; i++) {
    const slotDef = slots[i];
    const slotX = Math.round(slotDef.x * baseW);
    const slotY = Math.round(slotDef.y * baseH);
    const slotW = Math.round(slotDef.width * baseW);
    const slotH = Math.round(slotDef.height * baseH);

    const photoObj = capturedPhotos[i];

    // Background placeholder for slot
    ctx.save();
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(slotX, slotY, slotW, slotH);
    ctx.restore();

    if (photoObj && photoObj.dataUrl) {
      try {
        const img = await loadImage(photoObj.dataUrl);

        ctx.save();
        // Strict clip to slot rectangle so photo NEVER bleeds or overlaps other slots
        ctx.beginPath();
        ctx.rect(slotX, slotY, slotW, slotH);
        ctx.clip();
        // Do not clearRect here: with zoom/rotation it punches transparent
        // holes through the placeholder and shows up as black in exports.

        // Apply photo transformations (crop, zoom, rotate, flip)
        const photoTransform = (editorConfig.photoTransforms && editorConfig.photoTransforms[i]) || {
          zoom: 1,
          rotate: 0,
          flipH: false,
          panX: 0,
          panY: 0,
        };

        const globalRotate = editorConfig.globalRotate || 0;
        const globalFlipH = editorConfig.globalFlipH || false;

        const effectiveRotate = (photoTransform.rotate + globalRotate) % 360;
        const effectiveFlipH = photoTransform.flipH ^ globalFlipH;
        const effectiveZoom = (photoTransform.zoom || 1) * (editorConfig.globalZoom || 1);

        // Center point for rotation and scaling
        const centerX = slotX + slotW / 2 + (photoTransform.panX || 0);
        const centerY = slotY + slotH / 2 + (photoTransform.panY || 0);

        ctx.translate(centerX, centerY);

        if (effectiveRotate !== 0) {
          ctx.rotate((effectiveRotate * Math.PI) / 180);
        }
        if (effectiveFlipH) {
          ctx.scale(-1, 1);
        }
        if (effectiveZoom !== 1) {
          ctx.scale(effectiveZoom, effectiveZoom);
        }

        // Apply Image Filters (brightness, contrast, saturation, etc.)
        if (filterString && filterString !== 'none') {
          ctx.filter = filterString;
        }

        // Calculate aspect-fill image drawing bounds
        const imgAspect = img.naturalWidth / img.naturalHeight;
        const slotAspect = slotW / slotH;
        let drawW, drawH;

        if (imgAspect > slotAspect) {
          drawH = slotH;
          drawW = slotH * imgAspect;
        } else {
          drawW = slotW;
          drawH = slotW / imgAspect;
        }

        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

        ctx.restore();
      } catch (err) {
        console.warn('Could not draw photo for slot', i, err);
      }
    } else {
      // Empty slot placeholder with camera icon & label
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.4)';
      ctx.font = 'bold 18px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Frame #${i + 1}`, slotX + slotW / 2, slotY + slotH / 2);
      ctx.restore();
    }

    // Draw slot frames & borders on top of the photo
    drawSlotDecorations(ctx, { x: slotX, y: slotY, width: slotW, height: slotH }, frameTheme);
  }

  // 4. Render Footer Text & Custom Event Branding
  const footerLayout = calculateEventFooterLayout(safeTemplate, Boolean(footerPhoto));
  const footerRendered = footerLayout.height > 0 && footerLayout.width > 0;
  if (footerRendered) {
    if (footerPhoto) drawContainedFooterPhoto(ctx, footerPhoto, footerLayout.photoBox);
    ctx.save();
    ctx.fillStyle = editorConfig.textColor || bg.text || '#064E3B';
    ctx.textAlign = footerLayout.textAlign;
    ctx.textBaseline = 'middle';

    const fontFam = editorConfig.fontFamily || 'Inter, sans-serif';
    const eventName = String(editorConfig.eventName || '').trim() || 'Untitled event';
    const eventDetails = String(
      editorConfig.eventDescription ||
        [
          editorConfig.eventType,
          editorConfig.eventDate,
          editorConfig.eventLocation,
        ]
          .filter(Boolean)
          .join('  •  ')
    ).trim();
    const textHeight = footerLayout.textHeight;
    let nameSize = Math.max(
      1,
      Math.min(footerLayout.fontSize, Number(editorConfig.fontSize) || 28)
    );
    let detailSize = Math.max(
      1,
      Math.min(footerLayout.detailFontSize, nameSize * 0.66)
    );
    let nameLines = [];
    let detailLines = [];
    let textBlockHeight = 0;
    const fitText = () => {
      ctx.font = `bold ${nameSize}px ${fontFam}`;
      nameLines = wrapFooterText(ctx, eventName, footerLayout.textWidth);
      ctx.font = `italic ${detailSize}px Inter, sans-serif`;
      detailLines = eventDetails
        ? wrapFooterText(ctx, eventDetails, footerLayout.textWidth)
        : [];
      textBlockHeight =
        nameLines.length * nameSize * 1.12 +
        detailLines.length * detailSize * 1.12;
    };

    fitText();
    for (let attempt = 0; attempt < 80 && textBlockHeight > textHeight; attempt += 1) {
      nameSize *= 0.9;
      detailSize = Math.min(detailSize * 0.9, nameSize * 0.66);
      fitText();
    }

    if (textBlockHeight > textHeight && nameLines.length) {
      nameSize = Math.max(0.5, textHeight / (nameLines.length * 1.12));
      detailSize = 0;
      fitText();
      detailLines = [];
      textBlockHeight = nameLines.length * nameSize * 1.12;
    }
    if (detailLines.length && textBlockHeight > textHeight) {
      detailLines = [];
      textBlockHeight = nameLines.length * nameSize * 1.12;
    }

    const nameLineHeight = nameSize * 1.12;
    const detailLineHeight = detailSize * 1.12;
    const fittedTextHeight =
      nameLines.length * nameLineHeight + detailLines.length * detailLineHeight;
    let textY =
      footerLayout.textY +
      (footerLayout.textHeight - fittedTextHeight) / 2 +
      nameLineHeight / 2;

    ctx.font = `bold ${nameSize}px ${fontFam}`;
    for (const line of nameLines) {
      ctx.fillText(line, footerLayout.textX, textY);
      textY += nameLineHeight;
    }
    if (detailLines.length) {
      ctx.font = `italic ${detailSize}px Inter, sans-serif`;
      for (const line of detailLines) {
        ctx.fillText(line, footerLayout.textX, textY);
        textY += detailLineHeight;
      }
    }
    ctx.restore();
  }

  // 5. Render Optional Watermark
  if (editorConfig.showWatermark && !footerRendered) {
    ctx.save();
    ctx.fillStyle = bg.text || '#064E3B';
    ctx.globalAlpha = 0.45;
    ctx.font = '12px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Powered by Lumina Atelier', baseW - 28, baseH - 24);
    ctx.restore();
  }

  // 6. Render Placed Stickers
  if (Array.isArray(editorConfig.stickers)) {
    for (const stk of editorConfig.stickers) {
      ctx.save();
      const stkX = Math.round(stk.x * baseW);
      const stkY = Math.round(stk.y * baseH);
      const size = stk.size || 48;

      ctx.translate(stkX, stkY);
      if (stk.rotation) ctx.rotate((stk.rotation * Math.PI) / 180);

      ctx.font = `${size}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stk.unicode || '✨', 0, 0);
      ctx.restore();
    }
  }

  ctx.restore();

  if (signal?.cancelled) return;

  canvas.width = offscreen.width;
  canvas.height = offscreen.height;
  const targetCtx = canvas.getContext('2d');
  if (!targetCtx) {
    offscreen.width = 0;
    offscreen.height = 0;
    throw new Error('Could not allocate the output canvas for the composition.');
  }
  targetCtx.clearRect(0, 0, canvas.width, canvas.height);
  targetCtx.drawImage(offscreen, 0, 0);
  offscreen.width = 0;
  offscreen.height = 0;
}

/**
 * Exports final composition to high quality PNG or JPEG blob / dataURL / download
 */
export async function exportCompositionImage(options) {
  const {
    template,
    capturedPhotos = [],
    editorConfig = {},
    format = 'image/png', // 'image/png' or 'image/jpeg'
    quality = 0.96,
    scale = 2, // 2x gives 2400x3600 print-ready resolution
  } = options;

  if (!['image/png', 'image/jpeg'].includes(format)) {
    throw new Error('Composition exports support PNG or JPEG only.');
  }
  if (!Number.isFinite(quality) || quality < 0 || quality > 1) {
    throw new Error('Image export quality must be between zero and one.');
  }
  const exportCanvas = document.createElement('canvas');
  const dimensions = validateCanvasDimensions(template?.width, template?.height, scale);
  let dataUrl;
  try {
    await renderTemplateCompositionToCanvas(exportCanvas, {
      template,
      capturedPhotos,
      editorConfig,
      exportScale: scale,
    });

    dataUrl = exportCanvas.toDataURL(format, quality);
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith(`data:${format};base64,`)) {
      throw new Error('Canvas export returned an empty or invalid image.');
    }
  } catch (error) {
    exportCanvas.width = 0;
    exportCanvas.height = 0;
    throw new Error(`Could not export the composition: ${error.message || 'image processing failed.'}`, {
      cause: error,
    });
  }
  const extension = format === 'image/jpeg' ? 'jpg' : 'png';
  const filename = `lumina-photobooth-${template.id}-${Date.now()}.${extension}`;

  return {
    dataUrl,
    filename,
    format,
    width: dimensions.width,
    height: dimensions.height,
    download: () => {
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    },
  };
}
