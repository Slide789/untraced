import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { createPdf, PT_PER_PX } from '../../app/js/core/pdf.js';
import { fixture } from './helpers.js';

const jpeg = fixture('white.jpg'); // 200 × 150

test('createPdf writes one page per image with the image size', async () => {
  const bytes = createPdf([
    { jpeg, width: 200, height: 150 },
    { jpeg, width: 200, height: 150 },
  ]);
  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 2);
  const { width, height } = doc.getPage(0).getSize();
  assert.equal(width, 200 * PT_PER_PX);
  assert.equal(height, 150 * PT_PER_PX);
});

test('createPdf xref offsets point at the objects', () => {
  const bytes = createPdf([{ jpeg, width: 200, height: 150 }]);
  const text = new TextDecoder('latin1').decode(bytes);
  const startxref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.slice(startxref).startsWith('xref'));
  const entries = text.slice(startxref).split('\n').slice(3).filter((l) => / n $/.test(l));
  entries.forEach((line, i) => {
    const offset = Number(line.slice(0, 10));
    assert.ok(text.slice(offset).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`);
  });
});

test('createPdf contains no document information (author, producer, dates)', () => {
  const text = new TextDecoder('latin1').decode(createPdf([{ jpeg, width: 200, height: 150 }]));
  assert.ok(!/\/(Info|Producer|Author|CreationDate|ModDate)\b/.test(text));
});

test('createPdf rejects an empty page list', () => {
  assert.throws(() => createPdf([]));
});
