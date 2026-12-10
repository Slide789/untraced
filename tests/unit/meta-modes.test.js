// The metadata modes: what "Choose" and "Keep all" write, and what never
// survives (thumbnails, maker notes, Photoshop thumbnails, XMP thumbnails).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import exifr from 'exifr';
import { buildTiff, parseTiff, numberEntry, entryNumber } from '../../app/js/core/exif-rewrite.js';
import { selectEntries, keptKinds } from '../../app/js/core/meta-select.js';
import { writeMetadata } from '../../app/js/core/meta-write.js';
import { extractTiff, extractXmp, extractIptc, stripJpeg, stripPng, stripWebp, listMetadataBlocks } from '../../app/js/core/metadata.js';
import { extractHeifMetadata } from '../../app/js/core/heif.js';
import { fixture } from './helpers.js';

const FULL = fixture('traces-full.jpg');
const SIZE = { width: 160, height: 120 };
const OPTS = { tiff: true, exif: true, gps: true, xmp: true, iptc: true, ifd1: true, makerNote: true, reviveValues: false, mergeOutput: false };
const read = (bytes) => exifr.parse(Buffer.from(bytes), OPTS);
const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text));

function rewrite(meta, size = SIZE) {
  return buildTiff(selectEntries(parseTiff(extractTiff(FULL, 'jpg')), meta, size));
}

test('the fixture really carries every kind of trace', async () => {
  const meta = await read(FULL);
  assert.equal(meta.ifd0.Artist, 'Fixture Author');
  assert.equal(meta.exif.SerialNumber, 'SN-4471-SECRET');
  assert.ok(meta.ifd1.ThumbnailLength > 0);
  assert.ok(meta.makerNote);
  assert.ok(has(FULL, 'PSTHUMBSECRET'));
  assert.ok(extractXmp(FULL, 'jpg'));
  assert.ok(extractIptc(FULL, 'jpg'));
});

test('"Choose" with date and camera writes only those fields', async () => {
  const meta = await read(rewrite({ mode: 'select', keep: ['date', 'camera'] }));
  assert.equal(meta.ifd0.Make, 'Fixture Cam');
  assert.equal(meta.ifd0.Model, 'FC-2');
  assert.equal(meta.ifd0.ModifyDate, '2024:06:01 08:09:10');
  assert.equal(meta.exif.DateTimeOriginal, '2024:06:01 08:09:10');
  assert.equal(meta.exif.OffsetTimeOriginal, '+02:00');
  assert.equal(meta.exif.LensModel, 'Fixture Lens 50mm');
  assert.equal(meta.exif.FNumber, 2.8);
  assert.equal(meta.exif.ISO, 200);
  assert.equal(meta.exif.SerialNumber, undefined, 'serial numbers need "Keep all"');
  assert.equal(meta.ifd0.Artist, undefined);
  assert.equal(meta.ifd0.Software, undefined);
  assert.equal(meta.gps, undefined);
  assert.equal(meta.ifd1, undefined);
});

test('"Choose" with only the location writes the GPS directory and nothing else', async () => {
  const meta = await read(rewrite({ mode: 'select', keep: ['location'] }));
  assert.deepEqual(Object.keys(meta), ['gps']);
  assert.ok(Math.abs(meta.gps.latitude - 48.1417) < 0.001);
  assert.ok(Math.abs(meta.gps.longitude - 11.57) < 0.001);
});

test('"Choose" with author and software', async () => {
  const meta = await read(rewrite({ mode: 'select', keep: ['author', 'software'] }));
  assert.equal(meta.ifd0.Artist, 'Fixture Author');
  assert.equal(meta.ifd0.Copyright, '(c) Fixture Author');
  assert.equal(meta.ifd0.Software, 'fixture-generator 2.0');
  assert.equal(meta.ifd0.Make, undefined);
  assert.equal(meta.exif, undefined);
});

test('nothing chosen, or "Remove all", writes no block at all', () => {
  assert.equal(rewrite({ mode: 'select', keep: [] }), null);
  assert.equal(rewrite({ mode: 'strip' }), null);
});

test('"Keep all" keeps every field but drops thumbnail and maker note, and fixes size and orientation', async () => {
  const tiff = rewrite({ mode: 'keep' }, { width: 80, height: 60 });
  const meta = await read(tiff);
  assert.equal(meta.ifd0.Make, 'Fixture Cam');
  assert.equal(meta.ifd0.Artist, 'Fixture Author');
  assert.equal(meta.exif.SerialNumber, 'SN-4471-SECRET');
  assert.ok(meta.gps.latitude);
  assert.equal(meta.ifd0.Orientation, 'Horizontal (normal)');
  assert.equal(meta.exif.ExifImageWidth, 80);
  assert.equal(meta.exif.ExifImageHeight, 60);
  assert.equal(meta.ifd1, undefined, 'no thumbnail directory');
  assert.equal(meta.makerNote, undefined);
  assert.ok(!has(tiff, 'MAKERNOTE'));
  assert.ok(tiff.length < extractTiff(FULL, 'jpg').length / 2, 'the old thumbnail bytes are gone');
});

test('blocks are copied in their own byte order', async () => {
  // gps.jpg (Pillow) and traces-full.jpg are big-endian.
  for (const name of ['gps.jpg', 'traces-full.jpg']) {
    const parsed = parseTiff(extractTiff(fixture(name), 'jpg'));
    const out = buildTiff(selectEntries(parsed, { mode: 'keep' }, SIZE));
    assert.equal(String.fromCharCode(out[0], out[1]), parsed.le ? 'II' : 'MM', name);
    const meta = await read(out);
    assert.ok(meta.ifd0.Make, name);
    assert.ok(meta.gps.latitude, name);
  }
});

test('little-endian blocks survive a round trip', () => {
  const block = buildTiff({ le: true, ifd0: [numberEntry(0x0112, 6, true, true)], exif: [numberEntry(0xA002, 640, true, false)], gps: [] });
  assert.equal(String.fromCharCode(block[0], block[1]), 'II');
  const parsed = parseTiff(block);
  assert.equal(parsed.le, true);
  assert.equal(entryNumber(parsed.ifd0.find((e) => e.tag === 0x0112), true), 6);
  assert.equal(entryNumber(parsed.exif.find((e) => e.tag === 0xA002), true), 640);
});

test('writeMetadata "Keep all" into a JPEG: EXIF, cleaned XMP and IPTC, no hidden thumbnails', async () => {
  const { bytes, written } = writeMetadata(stripJpeg(FULL), 'jpg', FULL, 'jpg', { mode: 'keep' }, SIZE);
  assert.deepEqual(written, ['exif', 'xmp', 'iptc']);
  const meta = await read(bytes);
  assert.equal(meta.exif.SerialNumber, 'SN-4471-SECRET');
  assert.equal(meta.xmp.CreatorTool, 'Fixture Editor');
  assert.equal(meta.iptc.Byline, 'Fixture Author');
  assert.equal(meta.ifd1, undefined);
  for (const secret of ['MAKERNOTE', 'PSTHUMBSECRET', 'WE1QVEhVTUJTRUNSRVQ=', 'tiff:Orientation']) {
    assert.ok(!has(bytes, secret), `${secret} must not survive`);
  }
  assert.deepEqual(listMetadataBlocks(bytes, 'jpg').sort(), ['EXIF', 'IPTC', 'XMP']);
});

test('writeMetadata "Choose" into PNG and WebP', async () => {
  const png = writeMetadata(stripPng(fixture('alpha.png')), 'png', FULL, 'jpg', { mode: 'select', keep: ['date'] }, SIZE);
  assert.deepEqual(png.written, ['exif']);
  const pngMeta = await exifr.parse(Buffer.from(png.bytes), { reviveValues: false, gps: true });
  assert.equal(pngMeta.DateTimeOriginal, '2024:06:01 08:09:10');
  assert.equal(pngMeta.Make, undefined);
  assert.equal(pngMeta.latitude, undefined);

  const webp = writeMetadata(stripWebp(fixture('plain.webp')), 'webp', FULL, 'jpg', { mode: 'keep' }, SIZE);
  assert.deepEqual(webp.written, ['exif', 'xmp']);
  assert.deepEqual(listMetadataBlocks(webp.bytes, 'webp').sort(), ['EXIF', 'XMP']);
});

test('HEIC sources work, formats without metadata support stay clean', async () => {
  const heic = fixture('gps.heic');
  const out = writeMetadata(stripJpeg(fixture('white.jpg')), 'jpg', heic, 'heic', { mode: 'select', keep: ['location'] }, SIZE, extractHeifMetadata);
  const meta = await exifr.parse(Buffer.from(out.bytes), { gps: true });
  assert.ok(Math.abs(meta.latitude - 52.52) < 0.001);

  const avif = new Uint8Array([1, 2, 3]);
  assert.deepEqual(writeMetadata(avif, 'avif', FULL, 'jpg', { mode: 'keep' }, SIZE), { bytes: avif, written: [] });
});

test('keptKinds maps modes to trace kinds', () => {
  assert.deepEqual([...keptKinds({ mode: 'strip' })], []);
  assert.deepEqual([...keptKinds({ mode: 'select', keep: ['date', 'location'] })], ['date', 'location']);
  assert.ok(keptKinds({ mode: 'keep' }).has('other'));
});
