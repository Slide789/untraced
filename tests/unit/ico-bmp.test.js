import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeIco, parseIco, dibToBmp } from '../../app/js/core/ico.js';
import { encodeBmp } from '../../app/js/core/bmp.js';
import { fixture } from './helpers.js';

const fakePng = (n) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);

test('encodeIco writes a directory with all sizes and 256 encoded as 0', () => {
  const ico = encodeIco([256, 16, 48, 32].map((size) => ({ size, png: fakePng(size % 256) })));
  const view = new DataView(ico.buffer);
  assert.equal(view.getUint16(0, true), 0);
  assert.equal(view.getUint16(2, true), 1);
  assert.equal(view.getUint16(4, true), 4);
  const sizes = [0, 1, 2, 3].map((i) => ico[6 + i * 16]);
  assert.deepEqual(sizes, [16, 32, 48, 0]);
  const parsed = parseIco(ico);
  assert.deepEqual(parsed.map((e) => e.width), [16, 32, 48, 256]);
  assert.ok(parsed.every((e) => e.isPng));
  assert.equal(parsed[0].data[8], 16);
  assert.equal(parsed[3].data[8], 0);
});

test('parseIco reads an ICO written by another tool', () => {
  const entries = parseIco(fixture('plain.ico'));
  assert.ok(entries.length >= 1);
  assert.ok(entries.some((e) => e.width === 64));
});

test('parseIco rejects other files', () => {
  assert.throws(() => parseIco(fixture('white.jpg')));
});

test('dibToBmp wraps an icon bitmap into a BMP file with the real height', () => {
  // 2×2 32-bit DIB with doubled height (XOR + AND mask), as stored in ICO files.
  const dib = new Uint8Array(40 + 16 + 8);
  const v = new DataView(dib.buffer);
  v.setUint32(0, 40, true); v.setInt32(4, 2, true); v.setInt32(8, 4, true);
  v.setUint16(12, 1, true); v.setUint16(14, 32, true);
  const bmp = dibToBmp(dib);
  const bv = new DataView(bmp.buffer);
  assert.equal(String.fromCharCode(bmp[0], bmp[1]), 'BM');
  assert.equal(bv.getUint32(2, true), bmp.length);
  assert.equal(bv.getUint32(10, true), 54);
  assert.equal(bv.getInt32(14 + 8, true), 2);
});

test('encodeBmp writes a 24-bit bottom-up bitmap with padded rows', () => {
  // 3×2: top row red, green, blue; bottom row white, black, grey
  const px = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255];
  const bmp = encodeBmp(new Uint8Array(px), 3, 2);
  const v = new DataView(bmp.buffer);
  const rowSize = 12; // 9 bytes padded to 12
  assert.equal(String.fromCharCode(bmp[0], bmp[1]), 'BM');
  assert.equal(v.getUint32(2, true), 54 + rowSize * 2);
  assert.equal(v.getInt32(18, true), 3);
  assert.equal(v.getInt32(22, true), 2);
  assert.equal(v.getUint16(28, true), 24);
  // First stored row is the bottom row: white, black, grey (BGR order)
  assert.deepEqual([...bmp.subarray(54, 63)], [255, 255, 255, 0, 0, 0, 128, 128, 128]);
  // Second stored row is the top row: red, green, blue as BGR
  assert.deepEqual([...bmp.subarray(54 + rowSize, 63 + rowSize)], [0, 0, 255, 0, 255, 0, 255, 0, 0]);
});
