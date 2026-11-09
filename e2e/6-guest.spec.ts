import { expect, test } from '@playwright/test';
import { PHOTO } from './helpers';

/** Research doc 4.4.1 / FR-03: a visitor reports without an account and follows it with a private link. */
test('a visitor reports a problem without an account and follows it', async ({ browser }) => {
  const context = await browser.newContext({
    locale: 'ar', timezoneId: 'Asia/Gaza',
    geolocation: { latitude: 31.4504, longitude: 34.4103, accuracy: 5 }, permissions: ['geolocation'],
  });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'بلّغ عن مشكلة' }).click();
  await expect(page).toHaveURL(/[/]report/);
  await expect(page.getByText(/تبلّغ دون حساب/)).toBeVisible();
  await page.waitForLoadState('networkidle');

  await page.locator('input[type=file]:not([capture])').setInputFiles(PHOTO);
  await page.getByRole('button', { name: /التالي/ }).click();
  const description = page.getByLabel('صِف المشكلة', { exact: true });
  await expect(description).not.toHaveValue(''); // AI draft works for visitors too
  await description.fill('نفايات متراكمة قرب نقطة توزيع المياه — بلاغ زائر دون حساب');
  await page.getByRole('button', { name: /التالي/ }).click();
  // The emulated GPS reports a position once; the home page already read it. A real phone keeps sending
  // readings, so send a fresh one (a step away) as the device would.
  await context.setGeolocation({ latitude: 31.45041, longitude: 34.41031, accuracy: 4 });
  await expect(page.getByText(/دقة ممتازة/)).toBeVisible();
  await page.getByRole('button', { name: /التالي/ }).click();
  await page.getByRole('button', { name: 'أرسل البلاغ' }).click();

  await expect(page).toHaveURL(/\/track\/BL-\d{4}-\d{6}\?key=/);
  await expect(page.getByText(/وصل بلاغك برقم/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /متابعة البلاغ/ })).toBeVisible();
  await expect(page.getByText('مراحل البلاغ')).toBeVisible();

  // The private link works on its own (e.g. opened later); without the key it shows nothing.
  const url = page.url().replace(/&created=1/, '');
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('نفايات متراكمة قرب نقطة توزيع المياه')).toBeVisible();
  await page.goto(url.replace(/\?key=.*/, ''), { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/الرابط غير مكتمل/)).toBeVisible();
  await context.close();
});
