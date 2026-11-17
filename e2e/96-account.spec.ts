import { expect, test } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * Account changes through the real dialogs. Guards a bug found in the full tour: the "change email"
 * dialog opened inside the profile form, so its button submitted the outer form and nothing was sent.
 */
test('changing the email: the dialog sends the request and the profile shows it is waiting', async ({ page }) => {
  // A fresh account, so the shared seed accounts stay as the other tests expect them.
  await page.goto('/register');
  await page.getByLabel('الاسم الكامل').fill('حساب تجربة البريد');
  await page.getByLabel('البريد الإلكتروني').fill('e2e.email.change@balligh.test');
  await page.getByLabel('كلمة المرور', { exact: true }).fill('ChangeMe123');
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
  await expect(page).toHaveURL(/\/app/);

  await page.goto('/app/profile');
  await page.getByRole('button', { name: 'تغيير', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('البريد الجديد').fill('e2e.email.new@balligh.test');
  await dialog.getByLabel('كلمة المرور الحالية').fill('ChangeMe123');
  await dialog.getByRole('button', { name: 'أرسل رابط التأكيد' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('بانتظار التأكيد')).toBeVisible();
  await expect(page.getByText('e2e.email.new@balligh.test')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/profile$/); // no accidental reload of the page
});

test('the admin trash opens and explains itself', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/app/admin/trash');
  await expect(page.getByRole('heading', { name: 'سلة المحذوفات' })).toBeVisible();
});
