function assertSessionCanAcceptPhotos(session) {
  if (!session) throw new Error('Photo session not found.');
  if (session.sessionStatus !== 'Active') {
    throw new Error(`Photos cannot be added to a ${String(session.sessionStatus || 'unknown')} session.`);
  }
}

function assertSessionHasCompletePhotos(photos, template) {
  const requiredShots = Number(template?.shots);
  if (!Number.isInteger(requiredShots) || requiredShots < 1 || requiredShots > 6) {
    throw new Error('The session template has an invalid required photo count.');
  }

  const photoOrders = new Set(
    (Array.isArray(photos) ? photos : [])
      .filter((photo) => typeof photo?.originalPath === 'string' && photo.originalPath.length > 0)
      .map((photo) => Number(photo.photoOrder))
  );
  for (let photoOrder = 0; photoOrder < requiredShots; photoOrder += 1) {
    if (!photoOrders.has(photoOrder)) {
      throw new Error(`Session is incomplete: photo slot ${photoOrder + 1} of ${requiredShots} is missing.`);
    }
  }
  return requiredShots;
}

function assertSessionCanComplete({
  session,
  photos,
  template,
  hasCompletedPrintJob,
}) {
  if (!session) throw new Error('Photo session not found.');
  if (session.sessionStatus === 'Completed') return { alreadyCompleted: true };
  if (session.sessionStatus !== 'Active') {
    throw new Error(`A ${String(session.sessionStatus || 'unknown')} session cannot be completed.`);
  }

  assertSessionHasCompletePhotos(photos, template);
  if (!hasCompletedPrintJob) {
    throw new Error('Session cannot be completed until a print job succeeds.');
  }

  return { alreadyCompleted: false };
}

function isInterruptedSession(session, now = Date.now(), ageLimitMs = 24 * 60 * 60 * 1000) {
  if (session?.sessionStatus !== 'Active') return false;
  const startedAt = new Date(session.startedAt).getTime();
  return Number.isFinite(startedAt) && now - startedAt >= ageLimitMs;
}

function validateInterruptedSessionForResume({
  session,
  applicationStartedAt,
  now = Date.now(),
  ageLimitMs = 24 * 60 * 60 * 1000,
  resolvePhoto,
  decodePhoto,
}) {
  if (!session) throw new Error('Photo session not found.');
  if (session.sessionStatus !== 'Active') {
    throw new Error(`Only active sessions can be resumed; this session is ${session.sessionStatus}.`);
  }
  const startedAt = new Date(session.startedAt).getTime();
  const interruptedByRestart =
    Number.isFinite(startedAt) && startedAt < applicationStartedAt;
  const interruptedByAge =
    Number.isFinite(startedAt) && now - startedAt >= ageLimitMs;
  if (!interruptedByRestart && !interruptedByAge) {
    throw new Error('This session is still active and has not been interrupted.');
  }

  const shots = Number(session.template?.shots);
  if (!Number.isInteger(shots) || shots < 1 || shots > 6) {
    throw new Error('This session has an invalid or incompatible template and cannot be resumed.');
  }
  let configuration;
  try {
    configuration = JSON.parse(session.template.configuration || '{}');
  } catch {
    throw new Error('This session template configuration is invalid and cannot be resumed.');
  }
  if (!Array.isArray(configuration.slots) || configuration.slots.length !== shots) {
    throw new Error('This session template no longer has compatible photo slots.');
  }

  const orders = new Set();
  const restoredPhotos = [];
  for (const photo of session.photos || []) {
    const photoOrder = Number(photo.photoOrder);
    if (
      !Number.isInteger(photoOrder) ||
      photoOrder < 0 ||
      photoOrder >= shots ||
      orders.has(photoOrder)
    ) {
      throw new Error('This session has invalid or duplicate photo-slot assignments and cannot be resumed.');
    }
    orders.add(photoOrder);
    if (typeof photo.originalPath !== 'string' || !photo.originalPath.trim()) {
      throw new Error(`Photo slot ${photoOrder + 1} has no original photo file.`);
    }

    let restored;
    try {
      restored = resolvePhoto(photo.originalPath);
      if (!restored?.buffer?.length) throw new Error('The original photo file is empty.');
      const dimensions = decodePhoto(restored.absolutePath, restored.buffer);
      if (
        !dimensions ||
        !Number.isInteger(dimensions.width) ||
        !Number.isInteger(dimensions.height) ||
        dimensions.width < 1 ||
        dimensions.height < 1
      ) {
        throw new Error('The original photo could not be decoded.');
      }
      restoredPhotos.push({
        photoOrder,
        originalPath: photo.originalPath,
        dataUrl: `data:${restored.mimeType};base64,${restored.buffer.toString('base64')}`,
        width: dimensions.width,
        height: dimensions.height,
        timestamp: photo.createdAt || null,
      });
    } catch (error) {
      throw new Error(
        `Photo slot ${photoOrder + 1} is missing, corrupted, or unreadable (${photo.originalPath}): ${error.message || error}`,
        { cause: error }
      );
    }
  }

  return {
    session,
    photos: restoredPhotos.sort((left, right) => left.photoOrder - right.photoOrder),
  };
}

module.exports = {
  assertSessionCanAcceptPhotos,
  assertSessionHasCompletePhotos,
  assertSessionCanComplete,
  isInterruptedSession,
  validateInterruptedSessionForResume,
};
