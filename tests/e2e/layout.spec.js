import { test, expect } from '@playwright/test';
import { openApp, addFiles, openSection } from './helpers.js';

test('collapsed sections show their value and remember whether they are open', async ({ page }) => {
  await openApp(page);
  const size = page.locator('#size-section');
  await expect(size).not.toHaveAttribute('open', '');
  await expect(page.locator('#size-value')).not.toBeEmpty();
  await openSection(page, 'size');
  await expect(size).toHaveAttribute('open', '');
  // The toggle event that saves the state fires after the click.
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('untraced.sections') || '{}').size === true);
  await page.reload();
  await expect(page.locator('#size-section')).toHaveAttribute('open', '');
  await expect(page.locator('#wm-section')).not.toHaveAttribute('open', '');
});

test('the drop zone becomes compact once files are added', async ({ page }) => {
  await openApp(page);
  const zone = page.locator('#dropzone');
  const before = (await zone.boundingBox()).height;
  await addFiles(page, ['gps.jpg']);
  await expect(zone).toHaveClass(/is-compact/);
  expect((await zone.boundingBox()).height).toBeLessThan(before);
});

test('no horizontal scrolling on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await addFiles(page, ['gps.jpg', 'traces-full.jpg']);
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
  await expect(page.locator('.toolbar')).toBeVisible();
});
