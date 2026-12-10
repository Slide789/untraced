import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { fixture } from './helpers.js';

test('works offline after the first visit (service worker)', async ({ page }) => {
  // A separate server that the test can switch off to simulate being offline.
  const server = spawn(process.execPath, ['scripts/serve.mjs', '4174'], { stdio: 'ignore' });
  try {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await page.goto('http://localhost:4174/?sw');
    // Wait until the service worker controls the page and has cached everything.
    await expect.poll(() => page.evaluate(async () => {
      if (!navigator.serviceWorker.controller) return false;
      const key = (await caches.keys()).find((k) => k.startsWith('untraced-'));
      return !!key && !!(await (await caches.open(key)).match('./vendor/libheif/libheif.wasm'));
    }), { timeout: 30_000 }).toBe(true);
  } finally {
    server.kill();
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  await page.reload();
  await expect(page.locator('#pick-files')).toBeVisible();
  await page.setInputFiles('#file-input', [fixture('gps.heic')]);
  await page.waitForFunction(() => window.untraced.state.items[0]?.status === 'ready', null, { timeout: 20_000 });
  await page.click('#convert');
  await page.waitForFunction(() => window.untraced.state.items[0]?.status === 'done', null, { timeout: 30_000 });
});

test('the manifest is valid and the content security policy causes no errors', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./');
  const manifest = await (await page.request.get('manifest.webmanifest')).json();
  expect(manifest.name).toBe('untraced');
  expect(manifest.icons.some((i) => i.sizes === '512x512')).toBe(true);
  expect(manifest.share_target.params.files[0].name).toBe('images');
  await page.setInputFiles('#file-input', [fixture('gps.jpg'), fixture('plain.svg')]);
  await page.waitForFunction(() => window.untraced.state.items.every((i) => i.status === 'ready'));
  await page.click('#convert');
  await page.waitForFunction(() => window.untraced.state.items.every((i) => i.status === 'done'));
  expect(errors).toEqual([]);
});

test('German interface is chosen from the browser language', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('#pick-files')).toHaveText('Dateien auswählen');
  await page.click('#lang-toggle');
  await expect(page.locator('#pick-files')).toHaveText('Choose files');
  await page.reload();
  await expect(page.locator('#pick-files')).toHaveText('Choose files');
  await context.close();
});
