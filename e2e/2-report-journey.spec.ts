import { expect, test, type Page } from '@playwright/test';
import { asUser, PHOTO, USERS } from './helpers';

/**
 * The core story, end to end: a resident reports a problem with a photo and a precise GPS position,
 * talks to the responsible team, a reviewer verifies it, and it appears on the public map.
 */
test.describe.serial('report → review → publish', () => {
  // Bureij camp: inside the demo municipality's area.
  const HERE = { latitude: 31.4502, longitude: 34.4101, accuracy: 6 };
  let reportPath = '';
  let reference = '';

  test('a resident reports a problem from a photo and their GPS position', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.citizen, { geolocation: HERE });

    await page.goto('/app/reports/new');
    await page.locator('input[type=file]:not([capture])').setInputFiles(PHOTO);
    await expect(page.getByAltText('صورة 1')).toBeVisible();
    await page.getByRole('button', { name: /التالي/ }).click();

    // Image-first: the AI (offline mock in tests) drafts the description from the photo.
    const description = page.getByLabel('صِف المشكلة', { exact: true });
    await expect(description).not.toHaveValue('');
    await description.fill(`${await description.inputValue()} قرب مدخل المخيم الشمالي منذ أسبوع.`);
    await page.getByRole('button', { name: /التالي/ }).click();

    // Precise location: GPS readings refined until the accuracy is excellent.
    // Permission is already granted, so the picker starts locating by itself (no button press needed).
    await expect(page.getByText(/دقة ممتازة/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'أعد تحديد موقعي' })).toBeVisible();
    await page.getByRole('button', { name: /التالي/ }).click();

    await expect(page.getByRole('heading', { name: 'راجع بلاغك قبل الإرسال' })).toBeVisible();
    await page.getByRole('button', { name: 'أرسل البلاغ' }).click();
    await expect(page).toHaveURL(/\/app\/reports\/\d+\?created=1/);
    await expect(page.getByText('وصل بلاغك برقم')).toBeVisible();
    reportPath = new URL(page.url()).pathname;
    reference = (await page.locator('p[dir=ltr]').first().textContent())!.trim();
    expect(reference).toMatch(/^BL-\d{4}-\d{6}$/);

    // The resident writes to the team.
    await sendChat(page, 'متى سيتم رفع النفايات؟ الأطفال يلعبون حولها.');
    await context.close();
  });

  test('the reviewer sees it in the queue, replies with an AI draft, and verifies it', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.reviewer);
    const id = reportPath.split('/').pop();

    await page.goto('/app/review');
    await expect(page.getByText(reference)).toBeVisible();
    await page.goto(`/app/review/${id}`);
    await expect(page.getByText('متى سيتم رفع النفايات؟')).toBeVisible();

    // AI-drafted reply, edited and sent by the reviewer.
    await page.getByRole('button', { name: 'اقترح رداً' }).click();
    const box = page.getByPlaceholder('اكتب رداً للمُبلّغ…');
    await expect(box).not.toHaveValue('');
    await expect(page.getByText('مسودة مقترحة آلياً')).toBeVisible();
    await page.getByRole('button', { name: 'إرسال' }).click();
    await expect(box).toHaveValue('');

    // Verify and publish.
    await page.getByRole('button', { name: 'توثيق ونشر' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'تأكيد' }).click();
    await expect(page.getByText('منشور على الخريطة')).toBeVisible();
    await context.close();
  });

  test('the resident gets the reply and the status change', async ({ browser }) => {
    const { context, page } = await asUser(browser, USERS.citizen);
    await page.goto(reportPath);
    await expect(page.getByText('موثّق').first()).toBeVisible();
    await expect(page.getByText(/شكراً لتواصلك/)).toBeVisible();
    await expect(page.getByText('تغيّرت حالة البلاغ إلى «موثّق».')).toBeVisible();

    await page.goto('/app/notifications');
    await expect(page.getByText(/رسالة جديدة من بلدية تجريبية/)).toBeVisible();
    await expect(page.getByText(/إلى «موثّق»/)).toBeVisible();
    await context.close();
  });

  test('the verified report is public, at an approximate position and without the reporter', async ({ page }) => {
    await page.goto(`/reports/${reference}`);
    await expect(page.getByText('موثّق').first()).toBeVisible();
    await expect(page.getByText('مواطن مُبلّغ')).toHaveCount(0);
  });
});

async function sendChat(page: Page, text: string) {
  const box = page.getByPlaceholder('اكتب رسالتك…');
  await box.fill(text);
  await box.press('Enter');
  await expect(page.getByText(text)).toBeVisible();
  await expect(box).toHaveValue('');
}
