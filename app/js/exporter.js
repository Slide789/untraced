// Getting results out: file names, single downloads, ZIP, combined PDF and
// the clipboard.
import { FORMATS } from './core/formats.js';
import { applyPattern, dedupeNames } from './core/rename.js';
import { parseExifDate } from './core/traces.js';
import { createZip } from './core/zip.js';
import { createPdf } from './core/pdf.js';

/** Output file names for all finished items, in list order, de-duplicated. */
export function outputNames(items, settings) {
  const done = items.filter((i) => i.result);
  const names = done.map((item, index) => {
    const date = parseExifDate(item.inspect?.date?.value) || new Date(item.file.lastModified || Date.now());
    const stem = applyPattern(settings.pattern, {
      name: item.name, index, total: done.length, date, width: item.result.width, height: item.result.height,
    });
    return `${stem}.${FORMATS[item.result.format].ext}`;
  });
  const unique = dedupeNames(names);
  return new Map(done.map((item, i) => [item.id, unique[i]]));
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function buildZip(items, settings) {
  const names = outputNames(items, settings);
  const entries = [];
  for (const item of items) {
    if (!item.result) continue;
    entries.push({ name: names.get(item.id), data: new Uint8Array(await item.result.blob.arrayBuffer()) });
  }
  return new Blob([createZip(entries)], { type: 'application/zip' });
}

export function buildCombinedPdf(items) {
  const pages = items.filter((i) => i.result?.jpeg).map((i) => ({ jpeg: i.result.jpeg, width: i.result.width, height: i.result.height }));
  return new Blob([createPdf(pages)], { type: 'application/pdf' });
}

/**
 * Copies an image. Browsers only accept PNG on the clipboard reliably, so
 * other formats are converted to PNG first. Returns 'png' when converted.
 */
export async function copyToClipboard(item) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
  const { result } = item;
  if (result.format === 'png') {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': result.blob })]);
    return 'same';
  }
  const source = result.format === 'tiff' || result.format === 'pdf' ? result.previewBlob : result.blob;
  const pngPromise = (async () => {
    const bitmap = await createImageBitmap(source);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG failed'))), 'image/png'));
  })();
  // Safari requires the ClipboardItem to be created synchronously in the click handler.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
  return 'png';
}
