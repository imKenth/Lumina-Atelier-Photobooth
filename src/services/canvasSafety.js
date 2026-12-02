export const MAX_CANVAS_DIMENSION = 8192;
export const MAX_CANVAS_PIXELS = 32_000_000;
export const MAX_EXPORT_SCALE = 3;

export function validateCanvasDimensions(width, height, scale = 1) {
  const parsedWidth = Number(width);
  const parsedHeight = Number(height);
  const parsedScale = Number(scale);

  if (
    !Number.isFinite(parsedWidth) ||
    !Number.isFinite(parsedHeight) ||
    !Number.isInteger(parsedWidth) ||
    !Number.isInteger(parsedHeight) ||
    parsedWidth <= 0 ||
    parsedHeight <= 0
  ) {
    throw new Error('Image dimensions must be positive finite integers.');
  }
  if (!Number.isFinite(parsedScale) || parsedScale <= 0 || parsedScale > MAX_EXPORT_SCALE) {
    throw new Error(`Export scale must be greater than zero and at most ${MAX_EXPORT_SCALE}.`);
  }

  const outputWidth = Math.round(parsedWidth * parsedScale);
  const outputHeight = Math.round(parsedHeight * parsedScale);
  if (
    !Number.isSafeInteger(outputWidth) ||
    !Number.isSafeInteger(outputHeight) ||
    outputWidth <= 0 ||
    outputHeight <= 0 ||
    outputWidth > MAX_CANVAS_DIMENSION ||
    outputHeight > MAX_CANVAS_DIMENSION ||
    outputWidth * outputHeight > MAX_CANVAS_PIXELS
  ) {
    throw new Error(
      `Image dimensions exceed the safe canvas limit (${MAX_CANVAS_DIMENSION}px per side and ${MAX_CANVAS_PIXELS.toLocaleString()} pixels).`
    );
  }

  return { width: outputWidth, height: outputHeight };
}
