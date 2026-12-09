import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { createZip, dosDateTime } from '../../app/js/core/zip.js';
import { crc32 } from '../../app/js/core/crc32.js';

const enc = new TextEncoder();

test('crc32 matches the reference value', () => {
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('createZip produces an archive that a standard reader can extract', () => {
  const files = [
    { name: 'a.txt', data: enc.encode('hello') },
    { name: 'folder/b.bin', data: new Uint8Array([0, 1, 2, 255]) },
    { name: 'Ümlaut – photo.jpg', data: enc.encode('utf8 name') },
  ];
  const zip = createZip(files, new Date(2024, 4, 17, 10, 11, 12));
  const out = unzipSync(zip);
  assert.deepEqual(Object.keys(out).sort(), files.map((f) => f.name).sort());
  assert.equal(strFromU8(out['a.txt']), 'hello');
  assert.deepEqual([...out['folder/b.bin']], [0, 1, 2, 255]);
  assert.equal(strFromU8(out['Ümlaut – photo.jpg']), 'utf8 name');
});

test('createZip writes a valid empty archive', () => {
  const zip = createZip([]);
  assert.equal(zip.length, 22);
  assert.equal(Object.keys(unzipSync(zip)).length, 0);
});

test('dosDateTime encodes date and time', () => {
  const { date, time } = dosDateTime(new Date(2024, 4, 17, 10, 11, 12));
  assert.equal(date, ((2024 - 1980) << 9) | (5 << 5) | 17);
  assert.equal(time, (10 << 11) | (11 << 5) | 6);
});
