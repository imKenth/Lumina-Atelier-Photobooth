/**
 * Dependency-free helpers for customer-facing confirmation warnings.
 * Kept separate from React so the wording used by every destructive action
 * can be tested directly.
 */

export function countCapturedPhotos(slots) {
  if (!Array.isArray(slots)) return 0;
  return slots.filter(
    (slot) =>
      slot &&
      ((typeof slot.dataUrl === 'string' && slot.dataUrl.length > 0) ||
        slot.mode === 'simulated')
  ).length;
}

export function photoLossMessage(count, action) {
  const photoText = count === 1 ? '1 captured photo' : `${count} captured photos`;
  return `${photoText} will be permanently removed from this session when you ${action}. This cannot be undone.`;
}

export function sessionResetMessage(count) {
  if (count <= 0) {
    return 'The current booth session, edits and print-ready image will be cleared.';
  }
  return photoLossMessage(count, 'start a new session');
}

export function leaveBoothMessage(count) {
  if (count <= 0) {
    return 'The current booth session will close. Any edits that were not printed will be lost.';
  }
  return `${photoLossMessage(count, 'leave the photobooth')} Any edits that were not printed will also be lost.`;
}

export function backToCameraMessage(count) {
  if (count <= 0) {
    return 'Returning to Capture will discard the current print-ready image.';
  }
  return `Your ${count === 1 ? 'photo' : 'photos'} will stay in this session, but the current print-ready image will be discarded. Retaking a photo will permanently replace the one being retaken.`;
}

export function backToEditorMessage(count) {
  if (count <= 0) {
    return 'Returning to Customize will regenerate the current print preview.';
  }
  return `Your ${count === 1 ? 'photo' : 'photos'} and edits will stay in this session, but the current print preview will be regenerated.`;
}

export function templateChangeNoticeMessage() {
  return 'Photos in slots that still exist will stay in this session. Photos in slots removed by the new template will be cleared.';
}

export function templateSwitchMessage({
  preservedCount = 0,
  removedCount = 0,
  templateName = 'this template',
}) {
  const preservedText =
    preservedCount === 1 ? '1 matching photo will stay' : `${preservedCount} matching photos will stay`;

  if (preservedCount > 0 && removedCount > 0) {
    const removedText = removedCount === 1 ? '1 photo will be removed' : `${removedCount} photos will be removed`;
    return `${preservedText} in the same numbered slots when you switch to "${templateName}", but ${removedText}. This cannot be undone.`;
  }

  if (preservedCount > 0 && removedCount === 0) {
    return `${preservedText} in the same numbered slots when you switch to "${templateName}". Empty slots will be added where needed.`;
  }

  return photoLossMessage(removedCount, `switch to "${templateName}"`);
}
