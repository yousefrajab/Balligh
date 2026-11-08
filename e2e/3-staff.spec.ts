import { expect, test } from '@playwright/test';
import { asUser, PHOTO, USERS } from './helpers';

test.describe('roles and permissions', () => {
  test('a resident cannot open staff pages', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.citizen);
    for (const url of ['/app/review', '/app/admin', '/app/org/1']) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/app$/);
    }
    await context.close();
  });

  test('the organization admin sees their dashboard, members and areas', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.orgAdmin);
    await page.goto('/app/org/1');
    await expect(page.getByRole('heading', { name: 'بلدية تجريبية' })).toBeVisible();
    // The weekly briefing writes itself on the first visit (rule-based in tests, Gemini when live).
    await expect(page.getByRole('heading', { name: 'الملخص الأسبوعي' })).toBeVisible();
    await expect(page.getByText('المقترح للأسبوع القادم')).toBeVisible();
    await page.getByRole('link', { name: 'الأعضاء' }).first().click();
    await expect(page.getByText('reviewer@balligh.test')).toBeVisible();
    await page.getByRole('link', { name: 'المناطق' }).first().click();
    await expect(page.getByText('مخيم البريج')).toBeVisible();
    await page.getByRole('link', { name: 'التقارير' }).first().click();
    await expect(page.getByText('الوارد مقابل ما رُوجع')).toBeVisible();
    await context.close();
  });
});

test.describe('system admin', () => {
  test('every admin page opens', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.admin);
    const pages: [string, string][] = [
      ['/app/admin', 'لوحة النظام'], ['/app/admin/users', 'المستخدمون'], ['/app/admin/organizations', 'المنظمات'],
      ['/app/admin/categories', 'فئات المشكلات'], ['/app/admin/audit', 'سجل العمليات'], ['/app/admin/settings', 'الإعدادات'],
      ['/app/admin/messages', 'رسائل التواصل'], ['/app/admin/analytics', 'التقارير والإحصاءات'], ['/app/admin/experiments', 'التجربة البحثية'],
    ];
    for (const [url, title] of pages) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    }
    await context.close();
  });

  test('runs a research experiment and shows the comparison', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.admin);
    await page.goto('/app/admin/experiments');
    await page.getByRole('button', { name: 'تجربة جديدة' }).click();
    await page.getByLabel('الاسم').fill('تجربة اختبار آلي');
    await page.getByRole('button', { name: 'الوصف وحده' }).click();
    await page.getByRole('button', { name: 'إنشاء' }).click();
    await expect(page).toHaveURL(/\/app\/admin\/experiments\/\d+/);

    // The report verified in the journey test started from the AI's photo draft, so importing must leave it out:
    // that description is not independent evidence next to the image.
    await page.getByRole('button', { name: 'استورد' }).click();
    await expect(page.getByText('أُضيفت 0 عينة. استُبعد 1 بلاغ وصفه آلي.')).toBeVisible();

    // A labelled sample added by hand.
    await page.locator('input[type=file]').first().setInputFiles(PHOTO);
    await page.getByLabel('الوصف (كما كان سيكتبه المُبلّغ)').fill('أكياس نفايات متراكمة بجانب الخيام عند المدخل');
    await page.getByLabel('الفئة الصحيحة').selectOption('WASTE');
    await page.getByRole('button', { name: 'إضافة', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'العينات (1)' })).toBeVisible();

    await page.getByRole('button', { name: 'شغّل التجربة' }).click();
    await expect(page.getByText('اكتمل التشغيل')).toBeVisible();
    await page.getByRole('tab', { name: 'النتائج' }).click();
    await expect(page.getByText('المقارنة العامة')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'الصورة وحدها مقابل الصورة مع الوصف' })).toBeVisible();
    await expect(page.getByText('اختبار McNemar على العينات نفسها', { exact: false })).toHaveCount(2);
    await context.close();
  });
});
