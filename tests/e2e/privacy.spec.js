import { test, expect } from '@playwright/test';
import { BASE_URL } from '../../playwright.config.js';
import exifr from 'exifr';
import { openApp, addFiles, chooseFormat, convert, downloadItem, decodeInBrowser } from './helpers.js';

test('HEIC with GPS: traces are shown and the JPG output has no GPS data', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.heic']);
  const exhibit = page.locator('.exhibit').first();
  await expect(exhibit.locator('.trace-location')).toContainText('52.52');
  await expect(exhibit.getByRole('link', { name: /OpenStreetMap/ })).toHaveAttribute('href', /openstreetmap\.org/);
  await chooseFormat(page, 'JPG');
  await convert(page);
  await expect(page.locator('#summary-location')).toHaveText('1 of 1 photo contained a location – removed');
  await expect(page.locator('#summary-final')).toHaveText('All traces removed');

  const { name, bytes } = await downloadItem(page);
  expect(name).toBe('gps.jpg');
  const meta = await exifr.parse(Buffer.from(bytes), { gps: true, tiff: true, exif: true, xmp: true, iptc: true });
  expect(meta?.latitude).toBeUndefined();
  expect(meta?.GPSLatitude).toBeUndefined();
  expect(meta?.Make).toBeUndefined();
  expect(meta?.DateTimeOriginal).toBeUndefined();
  const decoded = await decodeInBrowser(page, bytes, 'image/jpeg');
  expect([decoded.width, decoded.height]).toEqual([320, 240]);
});

test('no network request leaves the origin, even with a location on screen', async ({ page }) => {
  const foreign = [];
  page.on('request', (req) => {
    if (!req.url().startsWith(BASE_URL) && !req.url().startsWith('blob:') && !req.url().startsWith('data:')) foreign.push(req.url());
  });
  await openApp(page);
  await addFiles(page, ['gps.heic', 'gps.jpg']);
  await convert(page);
  expect(foreign).toEqual([]);
});

test('"Keep capture date" writes back only the date', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'JPG');
  await page.getByRole('switch', { name: 'Keep capture date' }).check();
  await convert(page);
  await expect(page.locator('.trace-date')).toHaveClass(/is-kept/);
  const { bytes } = await downloadItem(page);
  const meta = await exifr.parse(Buffer.from(bytes), { gps: true, reviveValues: false });
  expect(meta.DateTimeOriginal).toBe('2024:05:17 10:11:12');
  expect(meta.latitude).toBeUndefined();
  expect(meta.Make).toBeUndefined();
  expect(meta.Software).toBeUndefined();

  // Turning it off again removes the date too.
  await page.getByRole('switch', { name: 'Keep capture date' }).uncheck();
  await convert(page);
  const second = await downloadItem(page);
  expect(await exifr.parse(Buffer.from(second.bytes), { gps: true })).toBeUndefined();
});

test('"Keep capture date" is unavailable for formats that cannot store it', async ({ page }) => {
  await openApp(page);
  await chooseFormat(page, 'GIF');
  await expect(page.getByRole('switch', { name: 'Keep capture date' })).toBeDisabled();
  await chooseFormat(page, 'WebP');
  await expect(page.getByRole('switch', { name: 'Keep capture date' })).toBeEnabled();
});

test('portrait photos stay upright (EXIF orientation is applied to the pixels)', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['rotated.jpg']);
  await chooseFormat(page, 'PNG');
  await convert(page);
  const { bytes } = await downloadItem(page);
  const decoded = await decodeInBrowser(page, bytes, 'image/png');
  expect([decoded.width, decoded.height]).toEqual([120, 160]);
});
