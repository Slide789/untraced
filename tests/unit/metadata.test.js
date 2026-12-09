import { test } from 'node:test';
import assert from 'node:assert/strict';
import exifr from 'exifr';
import {
  buildDateExif, stripJpeg, stripPng, stripWebp, insertDate, listMetadataBlocks, pngChunks, normalizeExifDate,
} from '../../app/js/core/metadata.js';
import { extractHeifMetadata } from '../../app/js/core/heif.js';
import { buildTraces } from '../../app/js/core/traces.js';
import { crc32 } from '../../app/js/core/crc32.js';
import { fixture } from './helpers.js';

const read = (bytes, opts = true) => exifr.parse(Buffer.from(bytes), opts);

test('normalizeExifDate accepts EXIF and ISO style dates', () => {
  assert.equal(normalizeExifDate('2024:05:17 10:11:12'), '2024:05:17 10:11:12');
  assert.equal(normalizeExifDate('2024-05-17T10:11:12'), '2024:05:17 10:11:12');
  assert.equal(normalizeExifDate('yesterday'), null);
});

test('buildDateExif produces TIFF data that exifr reads back', async () => {
  const tiff = buildDateExif('2024:05:17 10:11:12', '+02:00');
  const out = await read(tiff, { reviveValues: false });
  assert.equal(out.DateTimeOriginal, '2024:05:17 10:11:12');
  assert.equal(out.CreateDate, '2024:05:17 10:11:12');
  assert.equal(out.OffsetTimeOriginal, '+02:00');
});

test('stripJpeg removes EXIF incl. GPS but keeps the image decodable', async () => {
  const src = fixture('gps.jpg');
  assert.ok((await read(src)).latitude);
  const stripped = stripJpeg(src);
  const after = (await read(stripped, { gps: true, jfif: false })) || {};
  assert.equal(after.latitude, undefined);
  assert.equal(after.Make, undefined);
  assert.equal(after.DateTimeOriginal, undefined);
  assert.deepEqual(listMetadataBlocks(stripped, 'jpg'), []);
  // Scan data is untouched: the file still ends with the EOI marker.
  assert.deepEqual([...stripped.subarray(-2)], [0xff, 0xd9]);
});

test('insertDate writes only the capture date into a JPEG', async () => {
  const out = insertDate(stripJpeg(fixture('gps.jpg')), 'jpg', '2024:05:17 10:11:12');
  const meta = await read(out, { reviveValues: false, gps: true });
  assert.equal(meta.DateTimeOriginal, '2024:05:17 10:11:12');
  assert.equal(meta.latitude, undefined);
  assert.equal(meta.GPSLatitude, undefined);
  assert.equal(meta.Make, undefined);
});

// Builds a PNG with text and EXIF chunks around a fixture's pixels.
function pngWithText() {
  const src = fixture('alpha.png');
  const chunks = pngChunks(src).map((c) => c.data);
  const chunk = (type, payload) => {
    const t = new TextEncoder().encode(type);
    const out = new Uint8Array(12 + payload.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, payload.length);
    out.set(t, 4);
    out.set(payload, 8);
    v.setUint32(8 + payload.length, crc32(payload, crc32(t)));
    return out;
  };
  const text = chunk('tEXt', new TextEncoder().encode('Author\0Somebody'));
  const exif = chunk('eXIf', buildDateExif('2020:01:02 03:04:05'));
  const parts = [src.subarray(0, 8), chunks[0], text, exif, ...chunks.slice(1)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

test('stripPng drops text and EXIF chunks, insertDate adds eXIf after IHDR', async () => {
  const src = pngWithText();
  assert.deepEqual(listMetadataBlocks(src, 'png').sort(), ['EXIF', 'Text']);
  const stripped = stripPng(src);
  assert.deepEqual(listMetadataBlocks(stripped, 'png'), []);
  const dated = insertDate(stripped, 'png', '2024:05:17 10:11:12');
  const types = pngChunks(dated).map((c) => c.type);
  assert.equal(types[0], 'IHDR');
  assert.equal(types[1], 'eXIf');
  const meta = await read(dated, { reviveValues: false });
  assert.equal(meta.DateTimeOriginal, '2024:05:17 10:11:12');
});

test('WebP: insertDate converts to VP8X with EXIF, stripWebp removes it again', async () => {
  const src = fixture('plain.webp');
  const dated = insertDate(src, 'webp', '2024:05:17 10:11:12');
  const ascii = (b, p) => String.fromCharCode(...b.subarray(p, p + 4));
  assert.equal(ascii(dated, 12), 'VP8X');
  assert.ok(dated[20] & 0x08, 'EXIF flag set');
  // Canvas size is preserved (120 × 90).
  assert.equal(1 + (dated[24] | (dated[25] << 8)), 120);
  assert.equal(1 + (dated[27] | (dated[28] << 8)), 90);
  assert.equal(new DataView(dated.buffer).getUint32(4, true), dated.length - 8);
  // exifr cannot read WebP in Node, so parse the EXIF chunk payload directly.
  const at = dated.length - 8 - buildDateExif('2024:05:17 10:11:12').length;
  assert.equal(ascii(dated, at), 'EXIF');
  const meta = await read(dated.subarray(at + 8), { reviveValues: false });
  assert.equal(meta.DateTimeOriginal, '2024:05:17 10:11:12');
  const stripped = stripWebp(dated);
  assert.deepEqual(listMetadataBlocks(stripped, 'webp'), []);
  assert.equal(stripped[20] & 0x08, 0);
});

test('extractHeifMetadata finds EXIF (with GPS) in a HEIC file', async () => {
  const { exif } = extractHeifMetadata(fixture('gps.heic'));
  assert.ok(exif);
  const meta = await read(exif, { gps: true });
  assert.ok(Math.abs(meta.latitude - 52.52) < 0.001);
  assert.ok(Math.abs(meta.longitude - 13.41) < 0.001);
});

test('buildTraces groups metadata into location, camera, date, software and other', async () => {
  const meta = await exifr.parse(Buffer.from(fixture('gps.jpg')), {
    tiff: true, exif: true, gps: true, xmp: true, iptc: true, mergeOutput: false, reviveValues: false,
  });
  const traces = buildTraces(meta, ['ICC profile']);
  const kinds = traces.map((t) => t.kind);
  assert.deepEqual(kinds, ['location', 'camera', 'date', 'software', 'other']);
  const loc = traces[0];
  assert.ok(Math.abs(loc.lat - 52.52) < 0.001 && Math.abs(loc.lon - 13.41) < 0.001);
  assert.equal(traces[1].camera, 'Fixture Cam FC-1');
  assert.equal(traces[1].lens, 'Fixture Lens 24mm');
  assert.equal(traces[2].value, '2024:05:17 10:11:12');
  assert.ok(traces[4].items.includes('ICC profile'));
  assert.deepEqual(buildTraces({}, []), []);
});
