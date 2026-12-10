import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { openApp, addFiles, chooseFormat, convert, decodeInBrowser } from './helpers.js';
import { gifInfo } from '../shared/gif-info.js';

async function downloadAnimation(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download animated GIF' }).click(),
  ]);
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile(await download.path())) };
}

test('three images become one animated GIF with three frames', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg', 'plain.webp', 'rotated.jpg']);
  await chooseFormat(page, 'GIF');
  await expect(page.getByRole('button', { name: 'Download animated GIF' })).toBeHidden();
  await page.getByRole('radio', { name: 'All images as one animated GIF' }).check();
  await page.getByLabel('Each image shows for').fill('300');
  await page.getByLabel('Play').selectOption('3');
  await page.getByLabel('Other sizes').selectOption('fill');
  await convert(page);

  const { name, bytes } = await downloadAnimation(page);
  expect(name).toMatch(/^untraced-\d{4}-\d{2}-\d{2}\.gif$/);
  const info = gifInfo(bytes);
  expect(info.frames).toBe(3);
  expect(info.delays).toEqual([300, 300, 300]);
  expect(info.loop).toBe(2);
  // Every frame gets the size of the first image (gps.jpg, 320 × 240).
  expect([info.width, info.height]).toEqual([320, 240]);
  const decoded = await decodeInBrowser(page, bytes, 'image/gif');
  expect([decoded.width, decoded.height]).toEqual([320, 240]);
});

test('changing the duration needs no new conversion', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg', 'plain.webp']);
  await chooseFormat(page, 'GIF');
  await page.getByRole('radio', { name: 'All images as one animated GIF' }).check();
  await convert(page);
  await page.getByLabel('Each image shows for').fill('1000');
  await page.getByLabel('Each image shows for').blur();
  await expect(page.locator('#convert')).toBeDisabled();
  const { bytes } = await downloadAnimation(page);
  expect(gifInfo(bytes).delays).toEqual([1000, 1000]);
});

test('the order of the list can be changed with the arrow buttons', async ({ page }) => {
  await openApp(page);
  await addFiles(page, ['gps.jpg', 'plain.webp', 'white.jpg']);
  const names = () => page.locator('.exhibit-name').allTextContents();
  expect(await names()).toEqual(['gps.jpg', 'plain.webp', 'white.jpg']);
  await page.getByRole('button', { name: 'Move white.jpg up' }).click();
  expect(await names()).toEqual(['gps.jpg', 'white.jpg', 'plain.webp']);
  await expect(page.getByRole('button', { name: 'Move white.jpg up' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await names()).toEqual(['white.jpg', 'gps.jpg', 'plain.webp']);
  await expect(page.getByRole('button', { name: 'Move white.jpg up' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Move white.jpg down' })).toBeFocused();

  // Drag and drop does the same.
  await page.locator('.exhibit').nth(2).locator('.exhibit-thumb').dragTo(page.locator('.exhibit').nth(0));
  expect(await names()).toEqual(['plain.webp', 'white.jpg', 'gps.jpg']);
});
