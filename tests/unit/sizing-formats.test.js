import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSize, MAX_UPSCALE_SIDE } from '../../app/js/core/sizing.js';
import { sniffType } from '../../app/js/core/formats.js';
import { fixture } from './helpers.js';

test('computeSize never upscales in downscale modes', () => {
  assert.deepEqual(computeSize(4000, 3000, { mode: 'long', value: 1600 }), { width: 1600, height: 1200, capped: false });
  assert.deepEqual(computeSize(800, 600, { mode: 'long', value: 1600 }), { width: 800, height: 600, capped: false });
  assert.deepEqual(computeSize(4000, 3000, { mode: 'width', value: 1000 }), { width: 1000, height: 750, capped: false });
  assert.deepEqual(computeSize(4000, 3000, { mode: 'height', value: 300 }), { width: 400, height: 300, capped: false });
  assert.deepEqual(computeSize(4000, 3000, { mode: 'percent', value: 25 }), { width: 1000, height: 750, capped: false });
  assert.deepEqual(computeSize(4000, 3000, { mode: 'original' }), { width: 4000, height: 3000, capped: false });
});

test('computeSize upscales and caps the output', () => {
  assert.deepEqual(computeSize(800, 600, { mode: 'upscale', value: 2 }), { width: 1600, height: 1200, capped: false });
  const big = computeSize(4000, 3000, { mode: 'upscale', value: 4 });
  assert.equal(big.capped, true);
  assert.ok(big.width <= MAX_UPSCALE_SIDE);
  assert.ok(big.width * big.height <= 40_000_000 * 1.001);
});

test('sniffType detects formats by content', () => {
  const cases = {
    'gps.jpg': 'jpg', 'alpha.png': 'png', 'plain.webp': 'webp', 'plain.gif': 'gif', 'plain.bmp': 'bmp',
    'plain.tiff': 'tiff', 'plain.ico': 'ico', 'plain.svg': 'svg', 'gps.heic': 'heic', 'plain.avif': 'avif',
  };
  for (const [file, type] of Object.entries(cases)) assert.equal(sniffType(fixture(file).subarray(0, 1024)), type, file);
  assert.equal(sniffType(new TextEncoder().encode('hello world')), null);
});
