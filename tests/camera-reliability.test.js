import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { INITIAL_TEMPLATES } from '../src/data/templatesData.js';
import { captureFrameFromVideo } from '../src/services/cameraService.js';
import { countCapturedPhotos } from '../src/services/confirmationMessages.js';
import {
  areRequiredPhotoSlotsComplete,
  isCapturedPhotoSlot,
  reconcileCapturedSlots,
} from '../src/services/templateLayout.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';

function cameraVideo({ readyState = 2, videoWidth = 640, videoHeight = 480 } = {}) {
  const stream = {
    getVideoTracks: () => [{ readyState: 'live' }],
  };
  return {
    stream,
    video: { readyState, videoWidth, videoHeight, srcObject: stream },
  };
}

function withCanvas(toDataURL, callback) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => ({
        getContext: () => ({
          drawImage() {},
          translate() {},
          scale() {},
        }),
        toDataURL,
      }),
    },
  });

  try {
    callback();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  }
}

test('capture accepts an actual ready frame from the active live camera stream', () => {
  const { stream, video } = cameraVideo();
  withCanvas(() => 'data:image/jpeg;base64,/9j/AAAAAAAAAAAA', () => {
    const result = captureFrameFromVideo(video, { stream });
    assert.equal(result.width, 640);
    assert.equal(result.height, 480);
    assert.match(result.dataUrl, /^data:image\/jpeg;base64,/);
  });
});

test('capture rejects a missing video, a video not ready, and invalid dimensions', () => {
  const { stream, video } = cameraVideo();
  assert.throws(() => captureFrameFromVideo(null, { stream }), /stream|preview/i);
  assert.throws(
    () => captureFrameFromVideo({ ...video, readyState: 1 }, { stream }),
    /not ready/i
  );
  assert.throws(
    () => captureFrameFromVideo({ ...video, videoWidth: 0 }, { stream }),
    /not ready/i
  );
  assert.throws(
    () => captureFrameFromVideo({ ...video, videoHeight: Number.NaN }, { stream }),
    /not ready/i
  );
});

test('capture rejects an empty or malformed canvas image', () => {
  const { stream, video } = cameraVideo();
  withCanvas(() => 'data:image/jpeg;base64,', () => {
    assert.throws(
      () => captureFrameFromVideo(video, { stream }),
      /empty or invalid image/i
    );
  });
  withCanvas(() => 'not-an-image', () => {
    assert.throws(
      () => captureFrameFromVideo(video, { stream }),
      /empty or invalid image/i
    );
  });
});

test('simulated and invalid image slots never count, reconcile, or complete', () => {
  const simulated = { shotNumber: 1, mode: 'simulated' };
  const invalid = { shotNumber: 1, dataUrl: 'data:image/png;base64,empty' };
  const template = { shots: 1 };

  assert.equal(isCapturedPhotoSlot(simulated), false);
  assert.equal(isCapturedPhotoSlot(invalid), false);
  assert.equal(countCapturedPhotos([simulated, invalid]), 0);
  assert.deepEqual(reconcileCapturedSlots([simulated], template), [null]);
  assert.equal(areRequiredPhotoSlotsComplete([simulated], template), false);
});

test('complete-strip validation uses every built-in template shot count', () => {
  assert.equal(INITIAL_TEMPLATES.length, 7);
  for (const template of INITIAL_TEMPLATES) {
    const completeSlots = Array.from({ length: template.shots }, (_, index) => ({
      shotNumber: index + 1,
      dataUrl: validPng,
    }));
    const incompleteSlots = completeSlots.slice();
    incompleteSlots[incompleteSlots.length - 1] = null;

    assert.equal(areRequiredPhotoSlotsComplete([], template), false, `${template.id}: empty`);
    assert.equal(
      areRequiredPhotoSlotsComplete(incompleteSlots, template),
      false,
      `${template.id}: incomplete`
    );
    assert.equal(
      areRequiredPhotoSlotsComplete(completeSlots, template),
      true,
      `${template.id}: complete`
    );
  }
});

test('camera streams are activated by the capture page and stopped on cleanup', () => {
  const context = source('src/features/camera/CameraContext.jsx');
  const page = source('src/pages/customer/CameraBoothPage.jsx');
  const viewfinder = source('src/components/camera/LiveCameraViewfinder.jsx');

  assert.match(page, /activateCamera\(\)/);
  assert.match(page, /deactivateCamera\(\)/);
  assert.match(context, /stream\?\.getTracks\(\)/);
  assert.match(context, /streamRequestRef/);
  assert.match(context, /requestId !== streamRequestRef\.current/);
  assert.match(viewfinder, /el\.srcObject = null/);
  assert.match(viewfinder, /el\?\.srcObject === activeStream/);
});

test('capture sequence cancellation and retake/template protections are wired', () => {
  const page = source('src/pages/customer/CameraBoothPage.jsx');

  assert.match(page, /sequenceTokenRef\.current \+= 1/);
  assert.match(page, /handleCancelCaptureSequence/);
  assert.match(page, /sequenceToken !== sequenceTokenRef\.current/);
  assert.match(page, /disabled=\{isSequenceActive \|\| !isCapturedPhotoSlot/);
  assert.match(page, /disabled=\{!isStripComplete \|\| isSequenceActive\}/);
  assert.match(page, /disabled=\{isSequenceActive\}/);
  assert.doesNotMatch(page, /mode:\s*'simulated'/);
});
