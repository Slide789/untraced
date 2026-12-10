// v1.1: crop, rotate, redact and watermark, checked on the output pixels.
import { test, expect } from '@playwright/test';
import { addFiles, chooseFormat, convert, decodeInBrowser, downloadItem, openApp, openSection } from './helpers.js';

async function openEditor(page, index = 0) {
  await page.locator('.exhibit').nth(index).getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#editor-loading')).toBeHidden();
}

/** Drags on the editor canvas between two points given as fractions of its size. */
async function dragOnCanvas(page, from, to) {
  const box = await page.locator('#editor-canvas').boundingBox();
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * ((from[0] + to[0]) / 2), box.y + box.height * ((from[1] + to[1]) / 2));
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1]);
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('redaction with a black bar replaces the pixels in the output', async ({ page }) => {
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'PNG');
  await openEditor(page);
  await page.getByRole('radio', { name: 'Redact', exact: true }).check();
  await dragOnCanvas(page, [0.25, 0.25], [0.75, 0.75]);
  await expect(page.locator('#redact-list li')).toHaveCount(1);
  await page.click('#editor-apply');
  await convert(page);
  const out = await downloadItem(page);
  const inside = await decodeInBrowser(page, out.bytes, 'image/png', [160, 120]);
  const outside = await decodeInBrowser(page, out.bytes, 'image/png', [300, 20]);
  expect(inside.px.slice(0, 3)).toEqual([0, 0, 0]);
  // Outside the area the original colours remain.
  expect(outside.px[0]).toBeGreaterThan(200);
});

test('pixelate and blur show a warning, the black bar does not', async ({ page }) => {
  await addFiles(page, ['gps.jpg']);
  await openEditor(page);
  await page.getByRole('radio', { name: 'Redact', exact: true }).check();
  await expect(page.locator('#redact-warning')).toBeHidden();
  await page.getByLabel('Pixelate').check();
  await expect(page.locator('#redact-warning')).toBeVisible();
  await page.getByLabel('Blur').check();
  await expect(page.locator('#redact-warning')).toBeVisible();
});

test('a 1:1 crop gives a square output', async ({ page }) => {
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'PNG');
  await openEditor(page);
  await page.selectOption('#editor-aspect', '1:1');
  await expect(page.locator('#crop-size')).toHaveText('240 × 240 px');
  await page.click('#editor-apply');
  await convert(page);
  const out = await downloadItem(page);
  const img = await decodeInBrowser(page, out.bytes, 'image/png');
  expect([img.width, img.height]).toEqual([240, 240]);
});

test('the passport format shows the note about missing biometric checks', async ({ page }) => {
  await addFiles(page, ['gps.jpg']);
  await openEditor(page);
  await expect(page.locator('#passport-note')).toBeHidden();
  await page.selectOption('#editor-aspect', 'passport');
  await expect(page.locator('#passport-note')).toBeVisible();
  await expect(page.locator('#passport-note')).toContainText(/biometric/i);
});

test('rotating by 90 degrees swaps width and height', async ({ page }) => {
  await addFiles(page, ['gps.jpg']);
  await chooseFormat(page, 'PNG');
  await openEditor(page);
  await page.click('#rotate-right');
  await page.click('#editor-apply');
  await convert(page);
  const out = await downloadItem(page);
  const img = await decodeInBrowser(page, out.bytes, 'image/png');
  expect([img.width, img.height]).toEqual([240, 320]);
});

test('a text watermark changes the pixels at its position', async ({ page }) => {
  await addFiles(page, ['white.jpg']);
  await chooseFormat(page, 'PNG');
  await openSection(page, 'wm');
  await page.getByLabel('Add a watermark to all images').check();
  await page.fill('#wmText', '© EVIDENCE');
  await page.locator('#wmSize').fill('80');
  await page.locator('#wmOpacity').fill('100');
  await page.getByLabel('Centre', { exact: true }).check();
  await convert(page);
  const out = await downloadItem(page);
  const { width, height, data } = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height, data: Array.from(ctx.getImageData(0, 0, bitmap.width, bitmap.height).data) };
  }, Array.from(out.bytes));
  expect([width, height]).toEqual([200, 150]);
  // Some pixels near the centre are darker than the white source (the outline of the text).
  let dark = 0;
  for (let y = 50; y < 100; y++) {
    for (let x = 20; x < 180; x++) if (data[(y * width + x) * 4] < 128) dark++;
  }
  expect(dark).toBeGreaterThan(20);
  // The corners stay white.
  expect(data[0]).toBeGreaterThan(240);
});
