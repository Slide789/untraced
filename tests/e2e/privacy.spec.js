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
  await expect(page.locator('#summary-location-figure')).toHaveText('1 of 1');
  await expect(page.locator('#summary-location')).toHaveText('photo contained a location – removed');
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

const ALL = { gps: true, tiff: true, exif: true, xmp: true, iptc: true, ifd1: true, makerNote: true, reviveValues: false, translateValues: false };

test('"Remove all" is the default', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('radio', { name: 'Remove all' })).toBeChecked();
  await expect(page.locator('#meta-select')).toBeHidden();
  await expect(page.locator('#meta-keep-hint')).toBeHidden();
});

test('"Choose" writes back only the chosen traces', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['traces-full.jpg']);
  await chooseFormat(page, 'JPG');
  await page.getByRole('radio', { name: 'Choose' }).check();
  await expect(page.getByRole('checkbox', { name: 'Capture date' })).toBeChecked();
  await page.getByRole('checkbox', { name: /^Camera/ }).check();
  await convert(page);
  const exhibit = page.locator('.exhibit').first();
  await expect(exhibit.locator('.trace-date')).toHaveClass(/is-kept/);
  await expect(exhibit.locator('.trace-camera')).toHaveClass(/is-kept/);
  await expect(exhibit.locator('.trace-location')).not.toHaveClass(/is-kept/);
  await expect(page.locator('#summary-final')).toHaveText('Traces removed, except your selection');

  const { bytes } = await downloadItem(page);
  const meta = await exifr.parse(Buffer.from(bytes), ALL);
  expect(meta.DateTimeOriginal).toBe('2024:06:01 08:09:10');
  expect(meta.Make).toBe('Fixture Cam');
  expect(meta.LensModel).toBe('Fixture Lens 50mm');
  expect(meta.SerialNumber).toBeUndefined();
  expect(meta.latitude).toBeUndefined();
  expect(meta.Artist).toBeUndefined();
  expect(meta.Software).toBeUndefined();
  expect(meta.CreatorTool).toBeUndefined();
  expect(Buffer.from(bytes).includes('FIXTUREMAKERNOTE')).toBe(false);

  // Back to "Remove all": nothing is written.
  await page.getByRole('radio', { name: 'Remove all' }).check();
  await convert(page);
  const second = await downloadItem(page);
  expect(await exifr.parse(Buffer.from(second.bytes), ALL)).toBeUndefined();
});

test('"Keep all" keeps location and serial numbers but no hidden thumbnails', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['traces-full.jpg']);
  await chooseFormat(page, 'JPG');
  await page.getByRole('radio', { name: 'Keep all' }).check();
  await expect(page.locator('#meta-keep-hint')).toBeVisible();
  await expect(page.locator('#meta-keep-hint')).toContainText('Location and serial numbers stay in the file.');
  await convert(page);
  await expect(page.locator('#summary-location')).toHaveText('photo contained a location – kept');
  await expect(page.locator('#summary-final')).toHaveText('Traces kept, as chosen');

  const { bytes } = await downloadItem(page);
  const meta = await exifr.parse(Buffer.from(bytes), ALL);
  expect(meta.latitude).toBeCloseTo(48.1417, 3);
  expect(meta.SerialNumber).toBe('SN-4471-SECRET');
  expect(meta.Artist).toBe('Fixture Author');
  expect(meta.CreatorTool).toBe('Fixture Editor');
  expect(meta.Orientation).toBe(1);
  const raw = Buffer.from(bytes);
  for (const secret of ['FIXTUREMAKERNOTE', 'PSTHUMBSECRET', 'WE1QVEhVTUJTRUNSRVQ=']) expect(raw.includes(secret)).toBe(false);
  const exif = await exifr.parse(raw, { ifd1: true, mergeOutput: false });
  expect(exif.ifd1).toBeUndefined();
});

test('formats that cannot store traces always remove everything', async ({ page }) => {
  await openApp(page);
  await page.getByRole('radio', { name: 'Keep all' }).check();
  await chooseFormat(page, 'AVIF');
  await expect(page.locator('#meta-unsupported')).toHaveText('AVIF cannot store these traces, so everything is removed.');
  await expect(page.locator('#meta-unsupported')).toHaveClass(/is-warning/);
  await addFiles(page, ['traces-full.jpg']);
  await convert(page);
  await expect(page.locator('#summary-final')).toHaveText('All traces removed');
  const { bytes } = await downloadItem(page);
  expect(await exifr.parse(Buffer.from(bytes), ALL)).toBeUndefined();
  await chooseFormat(page, 'WebP');
  await expect(page.locator('#meta-unsupported')).not.toHaveClass(/is-warning/);
});

test('an old "Keep capture date" setting becomes "Choose" with the date', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) {
      localStorage.clear();
      localStorage.setItem('untraced.lang', 'en');
      localStorage.setItem('untraced.settings.v1', JSON.stringify({ format: 'jpg', keepDate: true }));
      sessionStorage.setItem('init', '1');
    }
  });
  await page.goto('./');
  await expect(page.getByRole('radio', { name: 'Choose' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Capture date' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Location/ })).not.toBeChecked();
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
