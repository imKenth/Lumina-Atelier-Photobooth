import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_TEMPLATES } from '../src/data/templatesData.js';
import {
  createEditorHistory,
  editorHistoryReducer,
  getCurrentEditorConfig,
} from '../src/services/editorHistory.js';
import {
  getTemplateSwitchImpact,
  reconcileCapturedSlots,
} from '../src/services/templateLayout.js';

function byId(id) {
  return INITIAL_TEMPLATES.find((template) => template.id === id);
}

function image(index) {
  return {
    shotNumber: index + 1,
    dataUrl: `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB${index}`,
  };
}

test('compatible photos survive a template switch and incompatible slots are cleared', () => {
  const oldPhotos = [image(0), image(1), image(2), image(3)];

  const strip3 = reconcileCapturedSlots(oldPhotos, byId('tpl-strip-3'));
  assert.equal(strip3.length, 3);
  assert.deepEqual(
    strip3.map((slot) => slot?.dataUrl),
    oldPhotos.slice(0, 3).map((slot) => slot.dataUrl)
  );

  const impact = getTemplateSwitchImpact(oldPhotos, byId('tpl-strip-3'));
  assert.equal(impact.preservedCount, 3);
  assert.equal(impact.removedCount, 1);

  const singleFromThird = reconcileCapturedSlots([null, null, image(2)], byId('tpl-single'));
  assert.equal(singleFromThird.length, 1);
  assert.equal(singleFromThird[0], null);
});

test('template changes never duplicate photos or associate them with the wrong slot', () => {
  const oldPhotos = [image(0), image(1), image(2), image(3)];
  const next = reconcileCapturedSlots(oldPhotos, byId('tpl-strip-4'));

  assert.equal(next.length, 4);
  assert.equal(new Set(next.map((slot) => slot.dataUrl)).size, 4);
  next.forEach((slot, index) => assert.equal(slot.shotNumber, index + 1));

  const single = reconcileCapturedSlots(oldPhotos, byId('tpl-single'));
  assert.equal(single.length, 1);
  assert.equal(single[0].dataUrl, oldPhotos[0].dataUrl);
  assert.equal(single[0].shotNumber, 1);
});

test('editor history undo and redo move predictably', () => {
  const base = { filterId: 'original' };
  let history = createEditorHistory(base);

  history = editorHistoryReducer(history, { type: 'COMMIT', config: { filterId: 'bw' } });
  history = editorHistoryReducer(history, { type: 'COMMIT', config: { filterId: 'warm' } });
  assert.equal(history.index, 2);
  assert.equal(getCurrentEditorConfig(history).filterId, 'warm');

  history = editorHistoryReducer(history, { type: 'UNDO' });
  assert.equal(getCurrentEditorConfig(history).filterId, 'bw');
  history = editorHistoryReducer(history, { type: 'UNDO' });
  assert.equal(getCurrentEditorConfig(history).filterId, 'original');

  history = editorHistoryReducer(history, { type: 'REDO' });
  assert.equal(getCurrentEditorConfig(history).filterId, 'bw');
  history = editorHistoryReducer(history, { type: 'REDO' });
  assert.equal(getCurrentEditorConfig(history).filterId, 'warm');
});

test('a new edit after undo clears redo history', () => {
  let history = createEditorHistory({ value: 0 });
  history = editorHistoryReducer(history, { type: 'COMMIT', config: { value: 1 } });
  history = editorHistoryReducer(history, { type: 'COMMIT', config: { value: 2 } });
  history = editorHistoryReducer(history, { type: 'UNDO' });
  history = editorHistoryReducer(history, { type: 'COMMIT', config: { value: 9 } });

  assert.equal(history.entries.length, 3);
  assert.equal(history.index, 2);
  assert.equal(getCurrentEditorConfig(history).value, 9);
  assert.equal(
    editorHistoryReducer(history, { type: 'REDO' }).index,
    history.index,
    'no redo entries should remain'
  );
});

test('live edits are not duplicated into history on commit', () => {
  const base = { value: 0 };
  let history = createEditorHistory(base);
  const dragged = { value: 5 };

  history = editorHistoryReducer(history, { type: 'LIVE_UPDATE', config: dragged });
  history = editorHistoryReducer(history, { type: 'COMMIT', config: dragged });

  assert.equal(history.entries.length, 2);
  assert.equal(history.index, 1);
  assert.equal(getCurrentEditorConfig(history).value, 5);
});

test('reset restores the base config and rebuilds history', () => {
  let history = createEditorHistory({ filterId: 'original' });
  history = editorHistoryReducer(history, {
    type: 'COMMIT',
    config: { filterId: 'bw' },
  });
  history = editorHistoryReducer(history, {
    type: 'RESET',
    config: { filterId: 'original' },
  });

  assert.equal(history.entries.length, 1);
  assert.equal(history.index, 0);
  assert.equal(getCurrentEditorConfig(history).filterId, 'original');
});

test('history reducer is pure under repeated React StrictMode-style invocation', () => {
  const state = createEditorHistory({ value: 0 });
  const action = { type: 'COMMIT', config: { value: 1 } };

  assert.deepEqual(editorHistoryReducer(state, action), editorHistoryReducer(state, action));
  assert.deepEqual(state, createEditorHistory({ value: 0 }));
});
