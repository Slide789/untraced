import { test, expect } from '@playwright/test';
import { openApp } from './helpers.js';

const bg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('follows the system colour scheme by default', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await expect(page.getByRole('button', { name: 'Match system', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
  expect(await bg(page)).toBe('rgb(11, 18, 32)');
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await bg(page)).toBe('rgb(243, 245, 248)');
});

test('the chosen theme is kept after a reload and set before the first paint', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await bg(page)).toBe('rgb(11, 18, 32)');

  // The attribute must already be there when the stylesheet is applied.
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') window.__themeAtParse = document.documentElement.dataset.theme;
    }, { once: true });
  });
  await page.reload();
  expect(await page.evaluate(() => window.__themeAtParse)).toBe('dark');
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Match system', exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  expect(await page.evaluate(() => localStorage.getItem('untraced.theme'))).toBeNull();
  expect(errors).toEqual([]);
});
