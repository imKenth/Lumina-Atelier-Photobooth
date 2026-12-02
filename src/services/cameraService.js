import { isValidCapturedImageDataUrl } from './photoValidation.js';
import { validateCanvasDimensions } from './canvasSafety.js';

/**
 * Camera classification and device helper utilities.
 * Leverages MediaDevices API to inspect, label, and classify devices.
 */

export function classifyCameraDevice(device, index, totalDevices) {
  const label = (device.label || '').toLowerCase();
  
  // Heuristics for built-in vs external USB webcams
  const isBuiltIn =
    label.includes('integrated') ||
    label.includes('internal') ||
    label.includes('built-in') ||
    label.includes('builtin') ||
    label.includes('facetime') ||
    label.includes('front') ||
    label.includes('ir camera') ||
    (totalDevices === 1 && !label.includes('usb') && !label.includes('external'));

  const isUsb =
    label.includes('usb') ||
    label.includes('external') ||
    label.includes('logitech') ||
    label.includes('c920') ||
    label.includes('c922') ||
    label.includes('brio') ||
    label.includes('razer') ||
    label.includes('insta360') ||
    label.includes('obsbot') ||
    label.includes('elgato') ||
    label.includes('streamcam') ||
    label.includes('avermedia') ||
    label.includes('cam link');

  let type = 'other';
  let typeLabel = 'Detected Camera';
  let badgeColor = 'slate';

  if (isBuiltIn && !isUsb) {
    type = 'builtin';
    typeLabel = 'Built-in Webcam';
    badgeColor = 'emerald';
  } else if (isUsb) {
    type = 'usb';
    typeLabel = 'USB External Camera';
    badgeColor = 'gold';
  } else if (index === 0 && totalDevices > 1) {
    // If undetermined, first camera on a laptop is frequently internal, but we mark clearly as potential built-in
    type = 'builtin';
    typeLabel = 'Primary / Built-in Camera';
    badgeColor = 'emerald';
  } else {
    type = 'usb';
    typeLabel = 'External / Secondary Camera';
    badgeColor = 'gold';
  }

  const displayName = device.label || `Camera ${index + 1} (${typeLabel})`;

  return {
    deviceId: device.deviceId,
    groupId: device.groupId,
    rawLabel: device.label || '',
    displayName,
    type,
    typeLabel,
    badgeColor,
  };
}

/**
 * Capture high-resolution still frame from an HTML5 Video element via Canvas API.
 */
export function captureFrameFromVideo(videoEl, options = {}) {
  const { stream, mirror = false, mimeType = 'image/jpeg', quality = 0.95 } = options;
  if (!stream || videoEl?.srcObject !== stream) {
    throw new Error('The active camera stream is not connected to the preview.');
  }

  const videoTrack = stream.getVideoTracks?.()[0];
  if (!videoTrack || videoTrack.readyState !== 'live') {
    throw new Error('The camera stream is no longer active.');
  }

  if (!videoEl || !Number.isFinite(videoEl.readyState) || videoEl.readyState < 2) {
    throw new Error('Video stream is not ready for capture.');
  }

  if (!Number.isFinite(videoEl.videoWidth) || !Number.isFinite(videoEl.videoHeight) ||
      videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
    throw new Error('Video stream is not ready for capture.');
  }

  const dimensions = validateCanvasDimensions(videoEl.videoWidth, videoEl.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }

  try {
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL(mimeType, quality);
    if (!isValidCapturedImageDataUrl(dataUrl)) {
      throw new Error('The camera returned an empty or invalid image.');
    }

    return {
      dataUrl,
      width: dimensions.width,
      height: dimensions.height,
      timestamp: Date.now(),
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'The camera returned an empty or invalid image.') {
      throw error;
    }
    throw new Error('Could not capture a frame from the camera.', { cause: error });
  }
}
