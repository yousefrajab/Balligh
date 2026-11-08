import { expect, test } from '@playwright/test';
import { login, USERS } from './helpers';

// Runs in the "phone" project (Pixel 7 size and touch).
test.describe('on a phone', () => {
  test('home: map on top, the report action in a bottom sheet', async ({ page }) => {
    await page.goto('/');
    const sheet = page.locator('#home-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: /بلّغ عن مشكلة/ })).toBeVisible();
    const box = await sheet.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.y + box!.height).toBeGreaterThan(viewport.height - 5); // anchored to the bottom
  });

  test('signed in: bottom navigation with the main action in the middle', async ({ page }) => {
    await login(page, USERS.citizen);
    const nav = page.getByRole('navigation', { name: 'التنقل السريع' });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link')).toHaveCount(5);
    await nav.getByRole('link', { name: 'بلاغ جديد' }).click();
    await expect(page).toHaveURL(/\/app\/reports\/new/);
    // nothing scrolls sideways on a phone
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
