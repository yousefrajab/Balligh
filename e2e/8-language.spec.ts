import { expect, test } from '@playwright/test';

/** Arabic (right-to-left) by default; one click switches the whole site to English (left-to-right) and back. */
test('the site switches between Arabic and English', async ({ page }) => {
  await page.goto('/how-it-works');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'كيف يعمل بلّغ؟' })).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'How does Balligh work?' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Report a problem' })).toBeVisible();

  // The choice is remembered, including on the sign-in page and its error messages.
  await page.goto('/login');
  await page.getByLabel('Email').fill('nobody@balligh.test');
  await page.getByLabel('Password', { exact: true }).fill('Wrong12345');
  await page.getByRole('button', { name: 'Sign in' }).last().click();
  await expect(page.getByText('Wrong email or password.')).toBeVisible();

  await page.getByRole('button', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'مرحباً بعودتك' })).toBeVisible();
});
