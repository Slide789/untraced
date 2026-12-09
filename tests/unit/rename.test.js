import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPattern, dedupeNames, sanitizeFileName, baseName, formatDate } from '../../app/js/core/rename.js';

const info = { name: 'IMG_0042.HEIC', index: 2, total: 8, date: new Date(2024, 4, 17), width: 1600, height: 1200 };

test('applyPattern replaces every token', () => {
  assert.equal(applyPattern('{name}', info), 'IMG_0042');
  assert.equal(applyPattern('holiday-{n}', info), 'holiday-03');
  assert.equal(applyPattern('{date}_{width}x{height}', info), '2024-05-17_1600x1200');
  assert.equal(applyPattern('{name}-{n}-{name}', info), 'IMG_0042-03-IMG_0042');
});

test('applyPattern pads {n} to the number of digits of the total', () => {
  assert.equal(applyPattern('{n}', { ...info, index: 4, total: 120 }), '005');
  assert.equal(applyPattern('{n}', { ...info, index: 0, total: 1 }), '01');
});

test('applyPattern keeps unknown braces and falls back when empty', () => {
  assert.equal(applyPattern('{foo}-{n}', info), '{foo}-03');
  assert.equal(applyPattern('', info), 'IMG_0042');
  assert.equal(applyPattern('...', info), 'image');
});

test('sanitizeFileName removes characters that are invalid on Windows', () => {
  assert.equal(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j'), 'a_b_c_d_e_f_g_h_i_j');
  assert.equal(sanitizeFileName('  .hidden. '), 'hidden');
});

test('baseName and formatDate', () => {
  assert.equal(baseName('photo.final.jpg'), 'photo.final');
  assert.equal(baseName('.env'), '.env');
  assert.equal(formatDate(new Date(2024, 0, 5)), '2024-01-05');
});

test('dedupeNames numbers duplicates, case-insensitively, before the extension', () => {
  assert.deepEqual(
    dedupeNames(['a.jpg', 'a.jpg', 'A.JPG', 'b.jpg', 'a (2).jpg', 'noext', 'noext']),
    ['a.jpg', 'a (2).jpg', 'A (3).JPG', 'b.jpg', 'a (2) (2).jpg', 'noext', 'noext (2)'],
  );
});
