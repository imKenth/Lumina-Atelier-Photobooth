import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calculateEventFooterLayout,
  drawContainedFooterPhoto,
  exportCompositionImage,
} from '../src/services/canvasExportEngine.js';
import { INITIAL_TEMPLATES } from '../src/data/templatesData.js';

const require = createRequire(import.meta.url);
const { saveEventFooterPhotoInRoot } = require('../electron/services/storageService.cjs');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

function pngDataUrl(bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

function taggedPngDataUrl(tag) {
  return pngDataUrl(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(tag),
    ])
  );
}

test('event footer image is saved under a durable relative photo-storage path', () => {
  const photosRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-footer-photo-'));
  try {
    const saved = saveEventFooterPhotoInRoot(pngDataUrl(), photosRoot);
    assert.match(saved.relativePath, /^event-footers\/[a-f0-9]{32}\.png$/);
    assert.equal(saved.mimeType, 'image/png');
    assert.ok(fs.readFileSync(path.join(photosRoot, saved.relativePath)).equals(Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ])));
    assert.ok(fs.statSync(path.join(photosRoot, saved.relativePath)).isFile());
  } finally {
    fs.rmSync(photosRoot, { recursive: true, force: true });
  }
});

test('event footer reference and image remain available after reopening the database', () => {
  const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-footer-restart-'));
  const photosRoot = path.join(testRoot, 'photos');
  const databasePath = path.join(testRoot, 'photobooth.db');
  fs.mkdirSync(photosRoot, { recursive: true });

  try {
    const saved = saveEventFooterPhotoInRoot(pngDataUrl(), photosRoot);
    const database = new DatabaseSync(databasePath);
    database.exec('CREATE TABLE "Event" ("id" INTEGER PRIMARY KEY, "footerPhotoPath" TEXT);');
    database
      .prepare('INSERT INTO "Event" ("id", "footerPhotoPath") VALUES (?, ?)')
      .run(1, saved.relativePath);
    database.close();

    const reopenedDatabase = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const event = reopenedDatabase
        .prepare('SELECT "footerPhotoPath" FROM "Event" WHERE "id" = ?')
        .get(1);
      assert.equal(event.footerPhotoPath, saved.relativePath);
      assert.ok(fs.statSync(path.join(photosRoot, saved.relativePath)).isFile());
    } finally {
      reopenedDatabase.close();
    }
  } finally {
    fs.rmSync(testRoot, { recursive: true, force: true });
  }
});

test('multiple events keep independent footer images through replace, remove, and restart', () => {
  const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-footer-events-'));
  const photosRoot = path.join(testRoot, 'photos');
  const databasePath = path.join(testRoot, 'photobooth.db');
  fs.mkdirSync(photosRoot, { recursive: true });

  try {
    const photoA = saveEventFooterPhotoInRoot(taggedPngDataUrl('footer A'), photosRoot);
    const photoB = saveEventFooterPhotoInRoot(
      `data:image/jpeg;base64,${Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
        Buffer.from('footer B'),
      ]).toString('base64')}`,
      photosRoot
    );
    const database = new DatabaseSync(databasePath);
    database.exec('CREATE TABLE "Event" ("id" INTEGER PRIMARY KEY, "footerPhotoPath" TEXT);');
    const insert = database.prepare(
      'INSERT INTO "Event" ("id", "footerPhotoPath") VALUES (?, ?)'
    );
    insert.run(1, photoA.relativePath);
    insert.run(2, photoB.relativePath);

    const replacement = saveEventFooterPhotoInRoot(taggedPngDataUrl('replacement A'), photosRoot);
    database
      .prepare('UPDATE "Event" SET "footerPhotoPath" = ? WHERE "id" = ?')
      .run(replacement.relativePath, 1);
    database
      .prepare('UPDATE "Event" SET "footerPhotoPath" = NULL WHERE "id" = ?')
      .run(2);
    database.close();

    const reopenedDatabase = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const eventA = reopenedDatabase
        .prepare('SELECT "footerPhotoPath" FROM "Event" WHERE "id" = ?')
        .get(1);
      const eventB = reopenedDatabase
        .prepare('SELECT "footerPhotoPath" FROM "Event" WHERE "id" = ?')
        .get(2);
      assert.equal(eventA.footerPhotoPath, replacement.relativePath);
      assert.equal(eventB.footerPhotoPath, null);
      assert.notEqual(photoA.relativePath, photoB.relativePath);
      assert.equal(
        fs.readFileSync(path.join(photosRoot, replacement.relativePath)).subarray(8).toString(),
        'replacement A'
      );
      assert.equal(
        fs.readFileSync(path.join(photosRoot, photoB.relativePath)).subarray(4).toString(),
        'footer B'
      );
    } finally {
      reopenedDatabase.close();
    }
  } finally {
    fs.rmSync(testRoot, { recursive: true, force: true });
  }
});

test('event footer storage rejects invalid image content, MIME mismatch, and oversized uploads', () => {
  const photosRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-footer-invalid-'));
  try {
    assert.throws(
      () => saveEventFooterPhotoInRoot('data:image/png;base64,YmFk', photosRoot),
      /does not match/
    );
    assert.throws(
      () => saveEventFooterPhotoInRoot(
        `data:image/jpeg;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')}`,
        photosRoot
      ),
      /does not match/
    );
    assert.throws(
      () => saveEventFooterPhotoInRoot(
        `data:image/png;base64,${Buffer.alloc(10 * 1024 * 1024 + 1, 0).toString('base64')}`,
        photosRoot
      ),
      /smaller than 10 MB/
    );
    assert.equal(fs.readdirSync(photosRoot).length, 0);
  } finally {
    fs.rmSync(photosRoot, { recursive: true, force: true });
  }
});

test('all supported template layouts retain their slots and fit above the footer photo', () => {
  for (const template of INITIAL_TEMPLATES) {
    const layout = calculateEventFooterLayout(template, true);
    const highestSlotBottom = Math.max(
      ...template.slots.map((slot) => slot.y + slot.height)
    );
    assert.equal(template.slots.length, template.shots, `${template.name} slot count changed`);
    assert.ok(layout.height > 0, `${template.name} has no usable footer area`);
    assert.ok(layout.y >= highestSlotBottom * template.height);
    assert.ok(layout.x >= 16);
    assert.ok(layout.x + layout.width <= template.width - 16);
    assert.ok(layout.y + layout.height <= template.height - 16 + 1e-6);
    assert.ok(layout.photoBox.x >= layout.x);
    assert.ok(layout.photoBox.x + layout.photoBox.width <= layout.textX);
    assert.ok(
      layout.textX + (layout.textAlign === 'center' ? layout.textWidth / 2 : layout.textWidth) <=
        layout.x + layout.width
    );
    assert.ok(layout.fontSize > 0);
  }

  for (const template of INITIAL_TEMPLATES.filter(
    (item) => item.layoutType === 'strip-3-vertical' || item.layoutType === 'strip-4-vertical'
  )) {
    const layout = calculateEventFooterLayout(template, true);
    const padding = Math.min(layout.width * 0.025, layout.height * 0.12);
    assert.equal(
      layout.photoBox.width,
      Math.min((layout.width - padding * 2) * 0.24, layout.height * 1.8)
    );
    assert.equal(layout.photoBox.height, layout.height * 0.82);
    assert.equal(layout.y, template.footerArea.y * template.height);
    assert.equal(layout.textAlign, 'left');
  }

  for (const template of INITIAL_TEMPLATES.filter(
    (item) => item.layoutType !== 'strip-3-vertical' && item.layoutType !== 'strip-4-vertical'
  )) {
    const layout = calculateEventFooterLayout(template, true);
    assert.equal(layout.y, template.footerArea.y * template.height);
    assert.ok(
      layout.photoBox.width <= layout.width * 0.24,
      `${template.name} should size the image relative to available footer width`
    );
    assert.ok(
      layout.textX > layout.photoBox.x + layout.photoBox.width,
      `${template.name} should place its text beside the footer photo`
    );
    assert.equal(layout.textAlign, 'left');
  }

  const narrowStrip = INITIAL_TEMPLATES.find(
    (template) => template.layoutType === 'strip-4-vertical'
  );
  assert.ok(calculateEventFooterLayout(narrowStrip, true).fontSize >= 28);
  const panorama = INITIAL_TEMPLATES.find(
    (template) => template.orientation === 'Landscape' && template.height === 600
  );
  assert.ok(calculateEventFooterLayout(panorama, true).fontSize >= 12);

  for (const template of [
    {
      width: 300,
      height: 900,
      slots: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.75 }],
      footerArea: { x: 0.1, y: 0.88, width: 0.8, height: 0.08 },
    },
    {
      width: 900,
      height: 300,
      slots: [{ x: 0.05, y: 0.1, width: 0.9, height: 0.75 }],
      footerArea: { x: 0.05, y: 0.88, width: 0.9, height: 0.08 },
    },
  ]) {
    const layout = calculateEventFooterLayout(template, true);
    assert.ok(layout.width > 0 && layout.height > 0);
    assert.ok(layout.x >= 16);
    assert.ok(layout.x + layout.width <= template.width - 16);
    assert.ok(layout.y >= 0.85 * template.height);
    assert.ok(layout.y + layout.height <= template.height - 16);
    assert.ok(layout.photoBox.x >= layout.x);
    assert.ok(layout.photoBox.x + layout.photoBox.width <= layout.x + layout.width);
  }
});

test('footer photo is contained within its area before event details are rendered', () => {
  const calls = [];
  const ctx = {
    save: () => calls.push(['save']),
    restore: () => calls.push(['restore']),
    fillRect: (...args) => calls.push(['fillRect', ...args]),
    drawImage: (...args) => calls.push(['drawImage', ...args]),
    strokeRect: (...args) => calls.push(['strokeRect', ...args]),
  };
  const layout = calculateEventFooterLayout(
    {
      width: 1200,
      height: 1800,
      slots: [{ x: 0.08, y: 0.51, width: 0.84, height: 0.36 }],
      footerArea: { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
    },
    true
  );
  drawContainedFooterPhoto(
    ctx,
    { naturalWidth: 400, naturalHeight: 100 },
    layout.photoBox
  );
  const imageDraw = calls.find(([name]) => name === 'drawImage');
  assert.ok(imageDraw[2] >= layout.photoBox.x);
  assert.ok(imageDraw[3] >= layout.photoBox.y);
  assert.ok(imageDraw[2] + imageDraw[4] <= layout.photoBox.x + layout.photoBox.width);
  assert.ok(imageDraw[3] + imageDraw[5] <= layout.photoBox.y + layout.photoBox.height);

  const renderer = source('src/services/canvasExportEngine.js');
  assert.ok(
    renderer.indexOf('drawContainedFooterPhoto(ctx, footerPhoto') <
      renderer.indexOf('const eventName = String(editorConfig.eventName')
  );
  assert.doesNotMatch(renderer, /Lumina Atelier Studio Showcase/);
  assert.match(
    renderer,
    /const slots = safeTemplate\.slots/
  );
  assert.match(renderer, /calculateEventFooterLayout\(safeTemplate, Boolean\(footerPhoto\)\)/);
  assert.match(renderer, /eventFooterPhotoPath/);
});

test('PNG and JPEG composition exports render the footer without changing its aspect ratio', async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const PreviousImage = globalThis.Image;
  const calls = [];
  let footerAssetResponse = {
    exists: true,
    dataUrl: 'data:image/png;base64,footer-photo-test',
  };
  const eventFooterAssets = new Map();

  function makeCanvas() {
    const canvas = {
      width: 0,
      height: 0,
      getContext() {
        if (this.context) return this.context;
        const state = {
          createLinearGradient: () => ({ addColorStop() {} }),
          measureText: (text) => {
            const fontSize = Number.parseFloat(state.font?.match(/\d+(?:\.\d+)?px/)?.[0]) || 10;
            return { width: String(text).length * fontSize * 0.55 };
          },
        };
        this.context = new Proxy(state, {
          get(target, key) {
            if (key in target) return target[key];
            if (key === 'fillText') {
              return (...args) =>
                calls.push({
                  method: key,
                  args,
                  font: target.font,
                  textAlign: target.textAlign,
                });
            }
            return (...args) => calls.push({ method: key, args });
          },
          set(target, key, value) {
            target[key] = value;
            return true;
          },
        });
        return this.context;
      },
      toDataURL(format, quality) {
        calls.push({ method: 'toDataURL', args: [format, quality], canvas: this });
        return `data:${format};base64,AAAA`;
      },
    };
    return canvas;
  }

  class MockImage {
    constructor() {
      this.naturalWidth = 400;
      this.naturalHeight = 100;
      this.complete = false;
    }

    set src(value) {
      this._src = value;
      this.complete = true;
      queueMicrotask(() => {
        if (value.includes('invalid-footer-photo')) {
          this.onerror?.(new Error('Invalid image data'));
        } else {
          this.onload?.();
        }
      });
    }

    get src() {
      return this._src;
    }
  }

  globalThis.window = {
    electronAPI: {
      storageReadImage: async (storedPath) =>
        eventFooterAssets.get(storedPath) || footerAssetResponse,
    },
  };
  globalThis.document = { createElement: () => makeCanvas() };
  globalThis.Image = MockImage;

  const template = {
    id: 'footer-test',
    templateKey: 'footer-test',
    name: 'Footer test',
    layoutType: '2x2',
    orientation: 'Portrait',
    width: 1200,
    height: 1800,
    shots: 4,
    active: true,
    slots: [
      { id: 0, x: 0.08, y: 0.12, width: 0.4, height: 0.36 },
      { id: 1, x: 0.52, y: 0.12, width: 0.4, height: 0.36 },
      { id: 2, x: 0.08, y: 0.51, width: 0.4, height: 0.36 },
      { id: 3, x: 0.52, y: 0.51, width: 0.4, height: 0.36 },
    ],
    footerArea: { x: 0.1, y: 0.89, width: 0.8, height: 0.08 },
  };

  try {
    const result = await exportCompositionImage({
      template,
      capturedPhotos: [],
      editorConfig: {
        eventFooterPhotoPath: 'event-footers/dddddddddddddddddddddddddddddddd.png',
        eventName: 'Customer Wedding',
        eventType: 'Wedding',
        eventDate: '12/02/2026',
        eventLocation: 'Emerald Hall',
      },
      format: 'image/png',
      scale: 2,
    });
    const footerDrawIndex = calls.findIndex(
      (call) =>
        call.method === 'drawImage' && call.args[0]?.src === 'data:image/png;base64,footer-photo-test'
    );
    const headingIndex = calls.findIndex(
      (call) => call.method === 'fillText' && call.args[0] === 'Customer Wedding'
    );
    const eventInfo = calls
      .filter((call) => call.method === 'fillText')
      .map((call) => call.args[0])
      .join(' ');
    const serialization = calls.find((call) => call.method === 'toDataURL');
    assert.ok(footerDrawIndex >= 0);
    assert.ok(headingIndex > footerDrawIndex);
    assert.ok(calls[headingIndex].args[1] > calls[footerDrawIndex].args[1]);
    assert.equal(calls[headingIndex].textAlign, 'left');
    assert.match(eventInfo, /Wedding/);
    assert.match(eventInfo, /Emerald Hall/);
    assert.ok(serialization);
    assert.equal(serialization.canvas.width / serialization.canvas.height, 1200 / 1800);
    assert.equal(result.dataUrl, 'data:image/png;base64,AAAA');

    calls.length = 0;
    const jpegResult = await exportCompositionImage({
      template,
      capturedPhotos: [],
      editorConfig: {
        eventFooterPhotoPath: 'event-footers/dddddddddddddddddddddddddddddddd.png',
        eventName: 'Customer Wedding',
        eventType: 'Wedding',
        eventDate: '12/02/2026',
        eventLocation: 'Emerald Hall',
      },
      format: 'image/jpeg',
      quality: 0.92,
      scale: 2,
    });
    const jpegSerialization = calls.find((call) => call.method === 'toDataURL');
    assert.ok(
      calls.some(
        (call) =>
          call.method === 'drawImage' &&
          call.args[0]?.src === 'data:image/png;base64,footer-photo-test'
      )
    );
    assert.equal(jpegSerialization.args[0], 'image/jpeg');
    assert.equal(jpegSerialization.canvas.width / jpegSerialization.canvas.height, 1200 / 1800);
    assert.equal(jpegResult.dataUrl, 'data:image/jpeg;base64,AAAA');

    const eventAPath = 'event-footers/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png';
    const eventBPath = 'event-footers/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png';
    const replacementPath = 'event-footers/cccccccccccccccccccccccccccccccc.png';
    eventFooterAssets.set(eventAPath, {
      exists: true,
      dataUrl: 'data:image/png;base64,event-A',
    });
    eventFooterAssets.set(eventBPath, {
      exists: true,
      dataUrl: 'data:image/png;base64,event-B',
    });
    eventFooterAssets.set(replacementPath, {
      exists: true,
      dataUrl: 'data:image/png;base64,event-A-replaced',
    });
    for (const existingTemplate of INITIAL_TEMPLATES) {
      calls.length = 0;
      const exported = await exportCompositionImage({
        template: existingTemplate,
        capturedPhotos: [],
        editorConfig: {
          eventFooterPhotoPath: eventAPath,
          eventName: 'A Long Celebration Name That Wraps To Fit',
          eventType: 'Wedding',
          eventDate: '12/02/2026',
          eventLocation: 'Emerald Hall',
        },
        format: 'image/png',
        scale: 1,
      });
      const serializationCall = calls.find((call) => call.method === 'toDataURL');
      assert.equal(
        serializationCall.canvas.width / serializationCall.canvas.height,
        existingTemplate.width / existingTemplate.height,
        `${existingTemplate.name} export dimensions changed`
      );
      assert.ok(
        calls.some(
          (call) =>
            call.method === 'drawImage' &&
            call.args[0]?.src === 'data:image/png;base64,event-A'
        ),
        `${existingTemplate.name} did not render its footer photo`
      );
      for (const slot of existingTemplate.slots) {
        const rect = [
          Math.round(slot.x * existingTemplate.width),
          Math.round(slot.y * existingTemplate.height),
          Math.round(slot.width * existingTemplate.width),
          Math.round(slot.height * existingTemplate.height),
        ];
        assert.ok(
          calls.some(
            (call) =>
              call.method === 'fillRect' &&
              call.args.every((value, index) => value === rect[index])
          ),
          `${existingTemplate.name} changed a camera frame`
        );
      }
    }

    const renderFooterPath = async (storedPath, eventName = 'Customer Wedding') => {
      calls.length = 0;
      await exportCompositionImage({
        template,
        capturedPhotos: [],
        editorConfig: {
          eventFooterPhotoPath: storedPath,
          eventName,
          eventType: 'Wedding',
          eventDate: '12/02/2026',
          eventLocation: 'Emerald Hall',
        },
        format: 'image/png',
        scale: 2,
      });
      return {
        photo: calls.find(
        (call) =>
          call.method === 'drawImage' &&
          call.args[0]?.src?.startsWith('data:image/png;base64,event-')
        )?.args[0]?.src,
        title: calls
          .filter(
            (call) =>
              call.method === 'fillText' &&
              call.textAlign === 'left' &&
              call.font?.startsWith('bold ') &&
              call.args[2] >= template.height * 0.88
          )
          .map((call) => call.args[0])
          .join(' '),
        titleFont: calls.find(
          (call) =>
            call.method === 'fillText' &&
            call.textAlign === 'left' &&
            call.font?.startsWith('bold ') &&
            call.args[2] >= template.height * 0.88
        )?.font,
      };
    };
    assert.deepEqual(await renderFooterPath(eventAPath, 'Marvin & Sharlyn Wedding'), {
      photo: 'data:image/png;base64,event-A',
      title: 'Marvin & Sharlyn Wedding',
      titleFont: 'bold 28px Inter, sans-serif',
    });
    assert.deepEqual(await renderFooterPath(eventBPath, 'Birthday Celebration'), {
      photo: 'data:image/png;base64,event-B',
      title: 'Birthday Celebration',
      titleFont: 'bold 28px Inter, sans-serif',
    });
    assert.deepEqual(await renderFooterPath(eventAPath, 'Marvin & Sharlyn Wedding'), {
      photo: 'data:image/png;base64,event-A',
      title: 'Marvin & Sharlyn Wedding',
      titleFont: 'bold 28px Inter, sans-serif',
    });
    assert.deepEqual(await renderFooterPath(replacementPath, 'Marvin & Sharlyn Reception'), {
      photo: 'data:image/png;base64,event-A-replaced',
      title: 'Marvin & Sharlyn Reception',
      titleFont: 'bold 28px Inter, sans-serif',
    });
    assert.deepEqual(await renderFooterPath(eventBPath, 'Birthday Celebration'), {
      photo: 'data:image/png;base64,event-B',
      title: 'Birthday Celebration',
      titleFont: 'bold 28px Inter, sans-serif',
    });
    const longEvent = await renderFooterPath(
      eventAPath,
      'A Very Long Celebration Name That Should Scale To Fit The Event Footer Area'
    );
    assert.match(longEvent.titleFont, /bold \d+(?:\.\d+)?px/);
    assert.equal(
      longEvent.title,
      'A Very Long Celebration Name That Should Scale To Fit The Event Footer Area'
    );

    footerAssetResponse = { exists: false, dataUrl: null };
    calls.length = 0;
    await exportCompositionImage({
      template,
      capturedPhotos: [],
      editorConfig: {
        eventFooterPhotoPath: 'event-footers/missing-footer-image.png',
      },
      format: 'image/png',
      scale: 2,
    });
    assert.ok(
      !calls.some(
        (call) =>
          call.method === 'drawImage' &&
          call.args[0]?.src === 'data:image/png;base64,footer-photo-test'
      )
    );
    assert.ok(
      calls.some(
        (call) =>
          call.method === 'fillText' &&
          call.args[0] === 'Untitled event'
      )
    );

    footerAssetResponse = {
      exists: true,
      dataUrl: 'data:image/png;base64,invalid-footer-photo',
    };
    calls.length = 0;
    await exportCompositionImage({
      template,
      capturedPhotos: [],
      editorConfig: {
        eventFooterPhotoPath: 'event-footers/invalid-footer-image.png',
      },
      format: 'image/png',
      scale: 2,
    });
    assert.ok(
      !calls.some(
        (call) =>
          call.method === 'drawImage' &&
          call.args[0]?.src === 'data:image/png;base64,invalid-footer-photo'
      )
    );
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
    globalThis.Image = PreviousImage;
  }
});

test('event editor supports preserving, replacing, and removing the saved footer image', () => {
  const events = source('src/pages/admin/EventsPage.jsx');
  assert.match(events, /footerPhotoPath: eventItem\.footerPhotoPath \|\| null/);
  assert.match(events, /saveEventFooterPhoto\(\{ dataUrl \}\)/);
  assert.match(events, /Event Footer Photo \(Optional\)/);
  assert.match(events, /Replace photo/);
  assert.match(events, /const removeFooterPhoto =/);
  assert.match(events, /footerPhotoPath: null/);

  const bridge = source('src/services/databaseBridge.js');
  const preload = source('electron/preload.cjs');
  const ipc = source('electron/ipc/databaseIpc.cjs');
  assert.match(bridge, /saveEventFooterPhoto: \(payload\)/);
  assert.match(preload, /storageSaveEventFooterPhoto/);
  assert.match(ipc, /storage:saveEventFooterPhoto/);
  assert.match(ipc, /footerPhotoPath: validateEventFooterPhotoPath/);
});

test('shared editor, export, repair, and print paths use the event-aware composition renderer', () => {
  const engine = source('src/services/canvasExportEngine.js');
  const editor = source('src/pages/customer/PhotoEditorPage.jsx');
  const printPreview = source('src/pages/customer/PrintPreviewPage.jsx');
  const context = source('src/features/booth/BoothSessionContext.jsx');
  assert.match(context, /eventFooterPhotoPath: event\?\.footerPhotoPath \|\| null/);
  assert.match(context, /eventName: event\?\.eventName \|\| ''/);
  assert.match(context, /eventType: event\?\.eventType \|\| ''/);
  assert.match(context, /eventDescription: event\?\.description \|\| ''/);
  assert.match(context, /activeDbSession\?\.event\?\.eventName/);
  assert.match(context, /\.listBoothEvents\(\)/);
  assert.match(context, /String\(item\.id\) === String\(selectedEventId\)/);
  assert.match(context, /buildBaseEditorConfig\(businessSettings, editorConfigRef\.current\)/);
  assert.match(context, /syncEventForComposition/);
  assert.match(engine, /await renderTemplateCompositionToCanvas\(exportCanvas/);
  assert.match(editor, /renderTemplateCompositionToCanvas/);
  assert.match(printPreview, /exportCompositionImage/);
  assert.match(printPreview, /imageFormat: 'image\/png'/);

  const welcome = source('src/pages/customer/WelcomePage.jsx');
  const bridge = source('src/services/databaseBridge.js');
  const preload = source('electron/preload.cjs');
  const ipc = source('electron/ipc/databaseIpc.cjs');
  assert.match(welcome, /id="booth-event"/);
  assert.match(welcome, /listBoothEvents\(\)/);
  assert.match(context, /const expectedEventId = selectedEventIdRef\.current/);
  assert.match(context, /eventName: event\?\.eventName \|\| ''/);
  assert.match(context, /eventType: event\?\.eventType \|\| ''/);
  assert.match(bridge, /listBoothEvents:/);
  assert.match(preload, /dbListBoothEvents/);
  assert.match(ipc, /ipcMain\.handle\('db:listBoothEvents'/);
  assert.match(ipc, /footerPhotoPath: true/);
  assert.match(ipc, /description: true/);
  assert.match(ipc, /if \(event\.status === 'Archived'\)/);
});

test('event footer images are included in backup reference validation and additive schema', () => {
  const coordinator = source('electron/services/backupCoordinator.cjs');
  const schema = source('prisma/schema.prisma');
  const migration = source('prisma/migrations/20261202010000_event_footer_photo/migration.sql');
  const upgrade = source('electron/services/phase6Schema.cjs');
  const backupValidation = source('electron/services/databaseService.cjs');
  assert.match(schema, /footerPhotoPath\s+String\?/);
  assert.match(migration, /ALTER TABLE "Event" ADD COLUMN "footerPhotoPath" TEXT/);
  assert.match(upgrade, /\['Event', 'footerPhotoPath', 'TEXT'\]/);
  assert.match(coordinator, /select: \{ footerPhotoPath: true \}/);
  assert.match(backupValidation, /footerPhotoPath/);
});
