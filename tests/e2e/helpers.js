import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';

export const fixture = (name) => join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', name);

/** Opens the app in English with fresh storage. */
export async function openApp(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) {
      localStorage.clear();
      localStorage.setItem('untraced.lang', 'en');
      sessionStorage.setItem('init', '1');
    }
  });
  await page.goto('./');
  await expect(page.locator('#pick-files')).toBeVisible();
}

/** Opens a collapsible settings section (size, bg, wm, name) if it is closed. */
export async function openSection(page, section) {
  const details = page.locator(`#${section}-section`);
  if (!(await details.evaluate((el) => el.open))) await details.locator('summary').click();
}

export async function addFiles(page, names) {
  await page.setInputFiles('#file-input', names.map(fixture));
  await page.waitForFunction(
    (n) => window.untraced.state.items.length >= n && window.untraced.state.items.every((i) => i.status !== 'inspecting'),
    names.length,
  );
}

export async function chooseFormat(page, label) {
  await page.locator('.format-option', { hasText: new RegExp(`^${label}$`) }).click();
}

export async function convert(page) {
  await page.click('#convert');
  await page.waitForFunction(() => {
    const { items, busy } = window.untraced.state;
    return !busy && items.every((i) => i.status === 'done' || i.status === 'error');
  }, null, { timeout: 45_000 });
  const errors = await page.evaluate(() => window.untraced.state.items.filter((i) => i.status === 'error').map((i) => i.error));
  expect(errors).toEqual([]);
}

/** Clicks the download button of the n-th exhibit and returns name and bytes. */
export async function downloadItem(page, index = 0) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.exhibit').nth(index).getByRole('button', { name: /^Download/ }).click(),
  ]);
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile(await download.path())) };
}

/** Decodes an image in the browser; returns size and the RGBA value of one pixel. */
export async function decodeInBrowser(page, bytes, mime, at = [0, 0]) {
  return page.evaluate(async ({ data, mime, at }) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: mime }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const px = Array.from(ctx.getImageData(at[0], at[1], 1, 1).data);
    return { width: bitmap.width, height: bitmap.height, px };
  }, { data: Array.from(bytes), mime, at });
}
