import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchQuality, fitToSize } from '../../app/js/core/target-size.js';

// Fake encoder: size grows with quality and with the pixel count (scale²).
const fakeEncoder = (base = 1000) => {
  const calls = [];
  const encodeAt = async (q, scale) => {
    calls.push({ q, scale });
    const size = Math.round(base * (q == null ? 100 : q) * scale * scale);
    return { size };
  };
  return { encodeAt, calls };
};

test('searchQuality finds the highest quality that fits', async () => {
  const { encodeAt, calls } = fakeEncoder();
  const { fit } = await searchQuality((q) => encodeAt(q, 1), 50_000);
  assert.equal(fit.quality, 50);
  assert.ok(fit.size <= 50_000);
  assert.ok(calls.length <= 8, `used ${calls.length} encodes`);
});

test('searchQuality returns the top quality immediately when it fits', async () => {
  const { encodeAt, calls } = fakeEncoder();
  const { fit } = await searchQuality((q) => encodeAt(q, 1), 1e9);
  assert.equal(fit.quality, 95);
  assert.equal(calls.length, 1);
});

test('searchQuality reports no fit but the smallest result', async () => {
  const { encodeAt } = fakeEncoder();
  const { fit, smallest } = await searchQuality((q) => encodeAt(q, 1), 10);
  assert.equal(fit, null);
  assert.equal(smallest.quality, 10);
});

test('fitToSize scales the image down when quality alone is not enough', async () => {
  const { encodeAt } = fakeEncoder();
  // At scale 1 the smallest (q=10) is 10 000 bytes; 2 500 needs about scale 0.5.
  const r = await fitToSize(encodeAt, 2_500, { lossy: true });
  assert.equal(r.reached, true);
  assert.ok(r.scale < 1);
  assert.ok(r.result.size <= 2_500);
});

test('fitToSize works for lossless formats by scaling only', async () => {
  const { encodeAt, calls } = fakeEncoder();
  const r = await fitToSize(encodeAt, 25_000, { lossy: false });
  assert.equal(r.reached, true);
  assert.equal(r.quality, null);
  assert.ok(r.scale <= 0.5);
  assert.ok(calls.every((c) => c.q === null));
});

test('fitToSize gives up gracefully with the smallest result', async () => {
  const encodeAt = async () => ({ size: 5000 }); // never shrinks
  const r = await fitToSize(encodeAt, 100, { lossy: false, maxRounds: 4 });
  assert.equal(r.reached, false);
  assert.equal(r.result.size, 5000);
});
