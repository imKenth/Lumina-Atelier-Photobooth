import { isRealCapturedPhotoSlot } from './photoValidation.js';
import { validateTemplateDefinition } from './templateLayout.js';

export function mergeRecoveredTemplate(templates, recoveredTemplate) {
  const list = Array.isArray(templates) ? templates : [];
  if (!recoveredTemplate?.templateKey) return list;
  const index = list.findIndex(
    (template) =>
      template.templateKey === recoveredTemplate.templateKey ||
      template.id === recoveredTemplate.templateKey
  );
  if (index === -1) return [...list, recoveredTemplate];
  const next = [...list];
  next[index] = recoveredTemplate;
  return next;
}

export function preserveActiveSessionTemplate(templates, activeSession) {
  const list = Array.isArray(templates) ? templates : [];
  if (!activeSession || activeSession.sessionStatus !== 'Active' || !activeSession.template) {
    return list;
  }
  const activeKey =
    activeSession.templateKey ||
    activeSession.template.templateKey ||
    activeSession.template.id;
  if (!activeKey) return list;
  const index = list.findIndex(
    (template) => template.templateKey === activeKey || template.id === activeKey
  );
  if (index === -1) return [...list, activeSession.template];
  const next = [...list];
  next[index] = activeSession.template;
  return next;
}

export function isActiveSessionInScope(
  activeSession,
  { templateKey, customerId, eventId }
) {
  if (!activeSession?.id || activeSession.sessionStatus !== 'Active') return false;
  const activeKey =
    activeSession.templateKey ||
    activeSession.template?.templateKey ||
    activeSession.template?.id;
  return (
    activeKey === templateKey &&
    Number(activeSession.customerId || 0) === Number(customerId || 0) &&
    Number(activeSession.eventId || 0) === Number(eventId || 0)
  );
}

function decodeImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('The recovered photo could not be decoded in the renderer.'));
    image.src = dataUrl;
  });
}

export async function restoreCapturedPhotoSlots(
  template,
  photos,
  decode = decodeImage
) {
  const validation = validateTemplateDefinition(template);
  if (!validation.valid) {
    throw new Error(`The saved session template is incompatible: ${validation.errors.join(' ')}`);
  }

  const slots = Array.from({ length: Number(template.shots) }, () => null);
  for (const photo of Array.isArray(photos) ? photos : []) {
    const photoOrder = Number(photo?.photoOrder);
    if (
      !Number.isInteger(photoOrder) ||
      photoOrder < 0 ||
      photoOrder >= slots.length ||
      slots[photoOrder]
    ) {
      throw new Error('The saved session contains invalid or duplicate photo-slot assignments.');
    }
    if (!isRealCapturedPhotoSlot({ dataUrl: photo.dataUrl })) {
      throw new Error(`Recovered photo slot ${photoOrder + 1} is missing or is not a real image.`);
    }

    let dimensions;
    try {
      dimensions = await decode(photo.dataUrl);
    } catch (error) {
      throw new Error(`Recovered photo slot ${photoOrder + 1} is corrupted and cannot be resumed.`, {
        cause: error,
      });
    }
    if (
      !Number.isInteger(dimensions?.width) ||
      !Number.isInteger(dimensions?.height) ||
      dimensions.width < 1 ||
      dimensions.height < 1
    ) {
      throw new Error(`Recovered photo slot ${photoOrder + 1} has invalid image dimensions.`);
    }
    slots[photoOrder] = {
      shotNumber: photoOrder + 1,
      dataUrl: photo.dataUrl,
      width: dimensions.width,
      height: dimensions.height,
      timestamp: photo.timestamp || null,
    };
  }
  return slots;
}
