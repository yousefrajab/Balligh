import { expect, test } from '@playwright/test';
import { asUser, PHOTO, USERS } from './helpers';

/**
 * No connection in the field: the report is kept on the phone and sent by itself when the network is back.
 * (The installed-app shell — public/sw.js — only runs in production builds; this covers the outbox.)
 */
test('a report written offline is kept on the device and sent when the connection returns', async ({ browser }) => {
  const { context, page } = await asUser(browser, USERS.citizen, { geolocation: { latitude: 31.4503, longitude: 34.4102, accuracy: 5 } });
  const text = `حفرة كبيرة في الممر الرئيسي تملؤها المياه — اختبار دون اتصال ${Date.now()}`;

  await page.goto('/app/reports/new');
  await expect(page.getByRole('heading', { name: 'صور المشكلة' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.locator('input[type=file]:not([capture])').setInputFiles(PHOTO);
  await page.getByRole('button', { name: /التالي/ }).click();
  await page.getByLabel('صِف المشكلة', { exact: true }).fill(text);
  await page.getByRole('button', { name: /التالي/ }).click();
  await expect(page.getByText(/دقة ممتازة/)).toBeVisible();
  await page.getByRole('button', { name: /التالي/ }).click();

  // The network drops just before sending.
  await context.setOffline(true);
  await expect(page.getByText(/أنت غير متصل بالإنترنت/)).toBeVisible();
  await page.getByRole('button', { name: 'أرسل البلاغ' }).click();
  await expect(page).toHaveURL(/\/app\/reports\?queued=1/);
  await expect(page.getByText(/حُفظ بلاغك على هذا الجهاز/)).toBeVisible();
  await expect(page.getByText('على جهازك، بانتظار الإرسال (1)')).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();

  // Back online: it goes out by itself and shows up as a normal report.
  await context.setOffline(false);
  await expect(page.getByText(/عاد الاتصال وأُرسل 1 بلاغ/)).toBeVisible();
  await expect(page.getByText(/على جهازك، بانتظار الإرسال/)).toHaveCount(0);
  await expect(page.getByText(text.slice(0, 40))).toBeVisible();
  await context.close();
});
