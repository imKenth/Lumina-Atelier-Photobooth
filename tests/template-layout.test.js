import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_TEMPLATES } from '../src/data/templatesData.js';
import {
  generateSlotsForTemplate,
  normalizeTemplate,
  reconcileCapturedSlots,
  validateTemplateDefinition,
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

test('required templates render exactly the expected number of slots', () => {
  const expected = {
    'tpl-single': 1,
    'tpl-2x2': 4,
    'tpl-strip-3': 3,
    'tpl-strip-4': 4,
    'tpl-strip-3-horizontal': 3,
  };

  for (const [id, count] of Object.entries(expected)) {
    const template = normalizeTemplate(byId(id));
    assert.equal(template.shots, count, `${id} shot count`);
    assert.equal(template.slots.length, count, `${id} slot count`);
    assert.equal(validateTemplateDefinition(template).valid, true, `${id} geometry`);
  }
});

test('saved slot rectangles never overlap', () => {
  for (const template of INITIAL_TEMPLATES) {
    const validation = validateTemplateDefinition(normalizeTemplate(template));
    assert.equal(validation.valid, true, `${template.id}: ${validation.errors.join(', ')}`);
  }
});

test('switching templates clears incompatible captured slots', () => {
  const oldPhotos = [image(0), image(1), image(2), image(3)];
  const single = reconcileCapturedSlots(oldPhotos, byId('tpl-single'));
  assert.equal(single.length, 1);
  assert.ok(single[0]?.dataUrl);

  const strip3 = reconcileCapturedSlots(oldPhotos, byId('tpl-strip-3'));
  assert.equal(strip3.length, 3);
  assert.ok(strip3.every(Boolean));

  const emptySingle = reconcileCapturedSlots([image(2)], byId('tpl-single'));
  assert.equal(emptySingle.length, 1);
  assert.equal(emptySingle[0]?.dataUrl, undefined);
});

test('invalid saved configurations are regenerated, not rendered', () => {
  const staleSingle = {
    ...byId('tpl-single'),
    slots: [
      { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
      { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
      { x: 0.1, y: 0.4, width: 0.8, height: 0.2 },
      { x: 0.1, y: 0.6, width: 0.8, height: 0.2 },
    ],
  };

  const validation = validateTemplateDefinition(staleSingle);
  assert.equal(validation.valid, false);

  const normalized = normalizeTemplate(staleSingle);
  assert.equal(normalized.slots.length, 1);
  assert.equal(validateTemplateDefinition(normalized).valid, true);
});

test('changing admin shot count regenerates safe slots', () => {
  const base = byId('tpl-2x2');
  const sixShots = generateSlotsForTemplate({ ...base, shots: 6, layoutType: '2x2' });
  assert.equal(sixShots.length, 6);
  assert.equal(validateTemplateDefinition({ ...base, shots: 6, slots: sixShots }).valid, true);

  const oneShot = generateSlotsForTemplate({ ...base, shots: 1, layoutType: '2x2' });
  assert.equal(oneShot.length, 1);
  assert.equal(validateTemplateDefinition({ ...base, shots: 1, slots: oneShot }).valid, true);
});

test('invalid shot counts and geometries are rejected', () => {
  assert.equal(validateTemplateDefinition({ shots: 0, slots: [] }).valid, false);
  assert.equal(validateTemplateDefinition({ shots: 99, slots: [] }).valid, false);

  const outside = {
    shots: 1,
    slots: [{ x: 0.5, y: 0.5, width: 0.8, height: 0.8 }],
  };
  assert.equal(validateTemplateDefinition(outside).valid, false);
});

test('retaking one shot preserves the order of all other slots', () => {
  const slots = reconcileCapturedSlots([image(0), null, image(2)], byId('tpl-strip-3'));
  assert.equal(slots.length, 3);
  assert.equal(slots[0].shotNumber, 1);
  assert.equal(slots[1], null);
  assert.equal(slots[2].shotNumber, 3);
});
