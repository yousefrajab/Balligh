import { expect, test } from '@playwright/test';

test.describe('visitor', () => {
  test('the home page is the map with one clear action', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.leaflet-container').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'شاهدت مشكلة في حيّك أو مخيمك؟' })).toBeVisible();
    await expect(page.getByRole('button', { name: /بلّغ عن مشكلة/ })).toBeVisible();
    // the "AI-powered" badge is gone for good
    await expect(page.getByText('مدعوم بالذكاء الاصطناعي')).toHaveCount(0);
  });

  test('every public page opens', async ({ page }) => {
    const pages: [string, RegExp | string][] = [
      ['/map', 'خريطة البلاغات'], ['/stats', 'الإحصائيات'], ['/how-it-works', /كيف/], ['/organizations', /المنظمات/],
      ['/about', /عن بلّغ/], ['/faq', /الأسئلة/], ['/contact', /تواصل/], ['/privacy', /الخصوصية/], ['/terms', /شروط/],
    ];
    for (const [url, heading] of pages) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    }
  });

  test('unknown addresses show a friendly 404', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByText('الصفحة غير موجودة')).toBeVisible();
  });

  test('the signed-in area sends guests to the login page and back', async ({ page }) => {
    await page.goto('/app/reports');
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Freports/);
  });

  test('the contact form delivers a message', async ({ page }) => {
    await page.goto('/contact');
    await page.getByLabel('الاسم').fill('زائر من الاختبار');
    await page.getByLabel('البريد الإلكتروني').fill('visitor@example.org');
    await page.getByLabel('الموضوع').fill('سؤال عن الانضمام');
    await page.getByLabel('الرسالة').fill('نرغب بالانضمام إلى المنصة كجمعية أهلية في المخيم.');
    await page.getByRole('button', { name: /إرسال/ }).click();
    await expect(page.getByText('وصلت رسالتك')).toBeVisible();
  });
});
