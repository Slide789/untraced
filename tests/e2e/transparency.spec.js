import { test, expect } from '@playwright/test';
import { openApp, addFiles, chooseFormat, convert, downloadItem, decodeInBrowser, openSection } from './helpers.js';

// alpha.png: left half fully transparent, right half opaque.
const LEFT = [10, 50];
const RIGHT = [190, 50];

test('PNG keeps transparency', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['alpha.png']);
  await openSection(page, 'bg');
  await chooseFormat(page, 'PNG');
  await page.getByLabel('Keep transparent').check();
  await convert(page);
  const { bytes } = await downloadItem(page);
  expect((await decodeInBrowser(page, bytes, 'image/png', LEFT)).px[3]).toBe(0);
  expect((await decodeInBrowser(page, bytes, 'image/png', RIGHT)).px[3]).toBe(255);
});

test('JPG cannot keep transparency and fills white by default', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['alpha.png']);
  await openSection(page, 'bg');
  await chooseFormat(page, 'JPG');
  await expect(page.getByLabel('Keep transparent')).toBeDisabled();
  await expect(page.locator('#bg-note')).toContainText('JPG cannot store transparency');
  await convert(page);
  const { bytes } = await downloadItem(page);
  const { px } = await decodeInBrowser(page, bytes, 'image/jpeg', LEFT);
  expect(px.slice(0, 3).every((v) => v > 245)).toBe(true);
});

test('black and custom background colours are filled in', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['alpha.png']);
  await openSection(page, 'bg');
  await chooseFormat(page, 'WebP');
  await page.getByLabel('Black', { exact: true }).check();
  await convert(page);
  let { bytes } = await downloadItem(page);
  let { px } = await decodeInBrowser(page, bytes, 'image/webp', LEFT);
  expect(px.slice(0, 3).every((v) => v < 10)).toBe(true);
  expect(px[3]).toBe(255);

  await page.getByLabel('Custom colour').check();
  await page.locator('#backgroundColor').fill('#ff0000');
  await convert(page);
  ({ bytes } = await downloadItem(page));
  ({ px } = await decodeInBrowser(page, bytes, 'image/webp', LEFT));
  expect(px[0]).toBeGreaterThan(240);
  expect(px[1]).toBeLessThan(15);
  expect(px[2]).toBeLessThan(15);
});

test('GIF transparency is all or nothing', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['alpha.png']);
  await openSection(page, 'bg');
  await chooseFormat(page, 'GIF');
  await page.getByLabel('Keep transparent').check();
  await expect(page.locator('#bg-note')).toContainText('all or nothing');
  await convert(page);
  const { bytes } = await downloadItem(page);
  expect((await decodeInBrowser(page, bytes, 'image/gif', LEFT)).px[3]).toBe(0);
  expect((await decodeInBrowser(page, bytes, 'image/gif', RIGHT)).px[3]).toBe(255);
});
