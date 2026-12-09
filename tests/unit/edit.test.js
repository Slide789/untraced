import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASPECTS, rotatedSize, straightenedSize, geometrySize, fitAspect, constrainRect, toPixels, hasEdits,
} from '../../app/js/core/geometry.js';
import { fillBlack, pixelate, blur, applyRedactions } from '../../app/js/core/redact.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('rotatedSize swaps sides for 90° and 270°', () => {
  assert.deepEqual(rotatedSize(400, 300, 90), { width: 300, height: 400 });
  assert.deepEqual(rotatedSize(400, 300, 180), { width: 400, height: 300 });
  assert.deepEqual(rotatedSize(400, 300, 270), { width: 300, height: 400 });
});

test('straightenedSize keeps the aspect ratio and fits inside the rotated image', () => {
  const { width, height, scale } = straightenedSize(400, 300, 10);
  close(width / height, 400 / 300, 0.01);
  assert.ok(scale < 1 && scale > 0.7);
  // The corners of the result, rotated back, must lie inside the original.
  const a = (10 * Math.PI) / 180;
  const hw = width / 2, hh = height / 2;
  for (const [x, y] of [[hw, hh], [-hw, hh]]) {
    const rx = Math.abs(x * Math.cos(a) - y * Math.sin(a));
    const ry = Math.abs(x * Math.sin(a) + y * Math.cos(a));
    assert.ok(rx <= 200 + 1 && ry <= 150 + 1);
  }
  assert.deepEqual(straightenedSize(400, 300, 0), { width: 400, height: 300, scale: 1 });
  assert.deepEqual(geometrySize(400, 300, { rotate: 90 }), { width: 300, height: 400 });
});

test('fitAspect returns the largest centred crop', () => {
  assert.deepEqual(fitAspect(400, 300, null), { x: 0, y: 0, w: 1, h: 1 });
  const sq = fitAspect(400, 300, ASPECTS['1:1']);
  close(sq.w * 400, sq.h * 300);
  close(sq.h, 1);
  close(sq.x, (1 - sq.w) / 2);
  const tall = fitAspect(400, 300, ASPECTS.passport);
  close((tall.w * 400) / (tall.h * 300), 35 / 45);
});

test('constrainRect clamps, keeps a minimum size and enforces the aspect', () => {
  assert.deepEqual(constrainRect({ x: 0.9, y: -1, w: 0.5, h: 0.5 }, { width: 100, height: 100 }), { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  const r = constrainRect({ x: 0, y: 0, w: 0.5, h: 0.9 }, { width: 400, height: 200, aspect: 16 / 9 });
  close((r.w * 400) / (r.h * 200), 16 / 9);
  const tiny = constrainRect({ x: 0.2, y: 0.2, w: 0, h: 0 }, { width: 100, height: 100, min: 0.05 });
  assert.equal(tiny.w, 0.05);
});

test('toPixels stays inside the image', () => {
  assert.deepEqual(toPixels({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, 10, 10), { x: 5, y: 5, w: 5, h: 5 });
  assert.deepEqual(toPixels({ x: 0.99, y: 0, w: 0.5, h: 1 }, 10, 10), { x: 9, y: 0, w: 1, h: 10 });
});

test('hasEdits detects any change', () => {
  assert.equal(hasEdits(null), false);
  assert.equal(hasEdits({ rotate: 0, redactions: [] }), false);
  assert.equal(hasEdits({ flipH: true }), true);
});

// A 32×32 test image with a checker pattern of 1-pixel squares.
function checker() {
  const width = 32, height = 32;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = (x + y) % 2 ? 255 : 0;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}
const px = (img, x, y) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

test('fillBlack replaces every pixel in the rectangle and nothing else', () => {
  const img = checker();
  fillBlack(img, { x: 4, y: 4, w: 8, h: 8 });
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) assert.deepEqual(px(img, x, y), [0, 0, 0, 255]);
  assert.deepEqual(px(img, 13, 4), [255, 255, 255, 255]);
});

test('pixelate averages blocks so the fine pattern disappears', () => {
  const img = checker();
  pixelate(img, { x: 0, y: 0, w: 16, h: 16 }, 8);
  const v = px(img, 3, 3)[0];
  assert.ok(v > 120 && v < 135);
  assert.deepEqual(px(img, 0, 0), px(img, 7, 7));
  assert.deepEqual(px(img, 20, 20), [0, 0, 0, 255]); // outside untouched
});

test('blur smooths the pattern inside the rectangle only', () => {
  const img = checker();
  blur(img, { x: 0, y: 0, w: 16, h: 16 }, 3);
  const v = px(img, 8, 8)[0];
  assert.ok(v > 90 && v < 165, `got ${v}`);
  assert.deepEqual(px(img, 21, 20), [255, 255, 255, 255]);
});

test('applyRedactions handles normalised rectangles and all modes', () => {
  const img = checker();
  applyRedactions(img, [
    { x: 0, y: 0, w: 0.25, h: 0.25, mode: 'black' },
    { x: 0.5, y: 0.5, w: 0.25, h: 0.25, mode: 'pixelate' },
  ], toPixels);
  assert.deepEqual(px(img, 1, 1), [0, 0, 0, 255]);
  assert.deepEqual(px(img, 16, 16), px(img, 17, 17));
});
