import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { unzipSync } from 'fflate';
import UTIF from 'utif';
import { openApp, addFiles, chooseFormat, convert, downloadItem, decodeInBrowser, openSection } from './helpers.js';

const BROWSER_FORMATS = [
  ['JPG', 'jpg', 'image/jpeg'],
  ['PNG', 'png', 'image/png'],
  ['WebP', 'webp', 'image/webp'],
  ['AVIF', 'avif', 'image/avif'],
  ['GIF', 'gif', 'image/gif'],
  ['BMP', 'bmp', 'image/bmp'],
];

for (const [label, ext, mime] of BROWSER_FORMATS) {
  test(`${label} output opens correctly`, async ({ page }) => {
    await openApp(page);
    await addFiles(page, ['gps.jpg']);
    await chooseFormat(page, label);
    await convert(page);
    const { name, bytes } = await downloadItem(page);
    expect(name).toBe(`gps.${ext}`);
    const decoded = await decodeInBrowser(page, bytes, mime);
    expect([decoded.width, decoded.height]).toEqual([320, 240]);
  });
}

test('PNG with reduced palette opens correctly', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'PNG');
  await page.getByLabel('Reduced colour palette (smaller)').check();
  await convert(page);
  const { bytes } = await downloadItem(page);
  const decoded = await decodeInBrowser(page, bytes, 'image/png');
  expect([decoded.width, decoded.height]).toEqual([320, 240]);
  // Colour type 3 = indexed colour.
  expect(bytes[25]).toBe(3);
});

test('TIFF output opens correctly', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'TIFF');
  await convert(page);
  const { name, bytes } = await downloadItem(page);
  expect(name).toBe('gps.tiff');
  const ifds = UTIF.decode(bytes.buffer);
  UTIF.decodeImage(bytes.buffer, ifds[0]);
  expect([ifds[0].width, ifds[0].height]).toEqual([320, 240]);
  expect(UTIF.toRGBA8(ifds[0]).length).toBe(320 * 240 * 4);
});

test('ICO output contains 16, 32, 48 and 256 px', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'ICO');
  await convert(page);
  const { name, bytes } = await downloadItem(page);
  expect(name).toBe('gps.ico');
  const count = bytes[4] | (bytes[5] << 8);
  const sizes = Array.from({ length: count }, (_, i) => bytes[6 + i * 16] || 256);
  expect(sizes).toEqual([16, 32, 48, 256]);
  const decoded = await decodeInBrowser(page, bytes, 'image/x-icon');
  expect(decoded.width).toBeGreaterThanOrEqual(16);
});

test('PDF output: one per image, or all images in one PDF', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg', 'alpha.png']);
  await chooseFormat(page, 'PDF');
  await convert(page);
  const single = await downloadItem(page, 0);
  expect(single.name).toBe('gps.pdf');
  expect((await PDFDocument.load(single.bytes)).getPageCount()).toBe(1);

  await page.getByLabel('All images in one PDF').check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-pdf')]);
  const { readFile } = await import('node:fs/promises');
  const doc = await PDFDocument.load(await readFile(await download.path()));
  expect(doc.getPageCount()).toBe(2);
});

test('ZIP download contains every image with unique names', async ({ page }) => {
  await openApp(page);
  // gps.jpg and gps.heic both become "gps.jpg".
  await addFiles(page, ['gps.jpg', 'gps.heic', 'alpha.png']);
  await chooseFormat(page, 'JPG');
  await convert(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-zip')]);
  expect(download.suggestedFilename()).toMatch(/^untraced-\d{4}-\d{2}-\d{2}\.zip$/);
  const { readFile } = await import('node:fs/promises');
  const files = unzipSync(new Uint8Array(await readFile(await download.path())));
  expect(Object.keys(files).sort()).toEqual(['alpha.jpg', 'gps (2).jpg', 'gps.jpg']);
  for (const data of Object.values(files)) {
    const decoded = await decodeInBrowser(page, data, 'image/jpeg');
    expect(decoded.width).toBeGreaterThan(0);
  }
});

test('rename pattern is applied to downloads', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg']);
  await openSection(page, 'name');
  await page.getByLabel('Name pattern').fill('photo-{n}-{width}x{height}-{date}');
  await convert(page);
  const { name } = await downloadItem(page);
  expect(name).toBe('photo-01-320x240-2024-05-17.jpg');
});

test('target size: the output fits the limit', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg']);
  await openSection(page, 'size');
  await page.getByLabel('Resize').selectOption('upscale');
  await page.getByLabel('Factor').selectOption('4');
  await page.getByLabel('Limit file size').check();
  await page.getByLabel('Maximum size in KB').fill('20');
  await convert(page);
  const { bytes } = await downloadItem(page);
  expect(bytes.length).toBeLessThanOrEqual(20 * 1024);
});

test('every input format can be read', async ({ page }) => {
  await openApp(page);
  const inputs = ['gps.jpg', 'alpha.png', 'plain.webp', 'plain.avif', 'plain.gif', 'plain.bmp', 'plain.tiff', 'plain.ico', 'plain.svg', 'gps.heic'];
  await addFiles(page, inputs);
  const states = await page.evaluate(() => window.untraced.state.items.map((i) => [i.name, i.status]));
  expect(states).toEqual(inputs.map((n) => [n, 'ready']));
  await convert(page);
});
