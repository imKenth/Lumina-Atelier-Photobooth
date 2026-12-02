const IMAGE_DATA_URL_PATTERN =
  /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/i;

const IMAGE_SIGNATURES = {
  png: 'iVBORw0KGgo',
  jpeg: '/9j/',
  webp: 'UklGR',
};

export function isValidCapturedImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return false;
  const match = IMAGE_DATA_URL_PATTERN.exec(dataUrl);
  if (!match) return false;
  const [, mimeType, payload] = match;
  return payload.length >= 16 && payload.startsWith(IMAGE_SIGNATURES[mimeType.toLowerCase()]);
}

export function isRealCapturedPhotoSlot(slot) {
  return Boolean(
    slot &&
      slot.mode !== 'simulated' &&
      isValidCapturedImageDataUrl(slot.dataUrl)
  );
}
