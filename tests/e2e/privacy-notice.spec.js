// The privacy notice is reachable from the page in both languages.
import { test, expect } from '@playwright/test';
import { openApp } from './helpers.js';

test('the privacy notice opens from the header and names the hosting', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Privacy', exact: true }).click();
  const dialog = page.locator('#privacy');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('never uploaded');
  await expect(dialog).toContainText('IP address');
  await expect(dialog.getByRole('link', { name: 'GitHub General Privacy Statement' }))
    .toHaveAttribute('href', 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#privacy-open')).toBeFocused();

  await page.click('#lang-toggle');
  await page.getByRole('button', { name: 'Datenschutz', exact: true }).click();
  await expect(dialog).toContainText('IP-Adresse');
});
