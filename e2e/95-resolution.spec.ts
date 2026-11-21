import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { asUser, PHOTO, USERS } from './helpers';

/**
 * Closing the loop in the page: the team closes a report with an "after" photo, the reporter sees
 * before/after with the AI check (offline mock in tests) and confirms the fix with a rating.
 */
test('the reporter sees before / after and rates the fix', async ({ browser }) => {
  const photo = fs.readFileSync(PHOTO);
  const citizen = await asUser(browser, USERS.citizen);
  const created = await citizen.page.request.post('/api/v1/reports', {
    multipart: {
      description: 'نفايات متراكمة عند مدخل المخيم الشمالي منذ أسبوع',
      latitude: '31.4502', longitude: '34.4101',
      images: { name: 'p.jpg', mimeType: 'image/jpeg', buffer: photo },
    },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).report.id;

  const reviewer = await asUser(browser, USERS.reviewer);
  const api = reviewer.page.request;
  // The cycle in order: "after" photos only once the work has started.
  for (const status of ['UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS']) {
    expect((await api.post(`/api/v1/review/reports/${id}/status`, { data: { status } })).status()).toBe(200);
  }
  expect((await api.post(`/api/v1/review/reports/${id}/resolution`, { multipart: { images: { name: 'after.jpg', mimeType: 'image/jpeg', buffer: photo } } })).status()).toBe(201);
  expect((await api.post(`/api/v1/review/reports/${id}/status`, { data: { status: 'CLOSED', reason: 'رُفعت النفايات' } })).status()).toBe(200);
  await reviewer.context.close();

  const page = citizen.page;
  await page.goto(`/app/reports/${id}`);
  await expect(page.getByRole('heading', { name: 'قبل وبعد المعالجة' })).toBeVisible();
  await expect(page.getByText(/المكان نفسه، والمشكلة لم تعد ظاهرة/)).toBeVisible();

  await expect(page.getByRole('heading', { name: 'هل حُلّت المشكلة فعلاً؟' })).toBeVisible();
  await page.getByRole('button', { name: 'نعم، حُلّت' }).click();
  await page.getByRole('radio', { name: '5 من 5' }).click();
  await page.getByRole('button', { name: 'أرسل التقييم' }).click();
  await expect(page.getByText('شكراً لك! وصل ردّك.')).toBeVisible();
  await expect(page.getByText('أكّد المُبلّغ أن المشكلة حُلّت')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'هل حُلّت المشكلة فعلاً؟' })).toHaveCount(0);
  await citizen.context.close();
});
