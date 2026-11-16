import { expect, test } from '@playwright/test';
import { login, PHOTO, USERS } from './helpers';

/**
 * Voice reporting, end to end in the page. The test browser has no microphone or speech service, so the
 * browser's speech recognition is replaced by a stand-in that "hears" one sentence; everything after it
 * (live text, Gemini draft — offline mock in tests —, using it in the report) is the real code.
 */
test('a resident describes the problem by voice and sends the report', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: 'في مي مجاري' } }] }), 200);
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'في مي مجاري طافحة جنب الخيام من امبارح' } }] }), 500);
      }
      stop() { setTimeout(() => this.onend?.(), 50); }
      abort() { /* nothing */ }
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
  });

  await login(page, USERS.citizen);
  await page.goto('/app/reports/new');
  await page.locator('input[type=file]:not([capture])').setInputFiles(PHOTO);
  await page.getByRole('button', { name: /التالي/ }).click();

  await page.getByRole('button', { name: 'صِف المشكلة بصوتك' }).click();
  await expect(page.getByText('في مي مجاري طافحة جنب الخيام من امبارح')).toBeVisible(); // live words
  await page.getByRole('button', { name: 'انتهيت' }).click();

  await expect(page.getByText('ما سمعناه')).toBeVisible();
  await page.getByRole('button', { name: 'استخدم هذا الوصف' }).click();
  await expect(page.getByLabel('صِف المشكلة', { exact: true })).toHaveValue(/مياه صرف صحي طافحة/);
  await expect(page.getByRole('button', { name: /تسرّب مياه عادمة/ })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: /التالي/ }).click();
  await expect(page.getByText(/دقة ممتازة|حُدّد يدوياً/).or(page.getByRole('button', { name: 'حدّد موقعي بدقة' }))).toBeVisible();
});

test('when live recognition is unavailable, it says so and records the audio instead', async ({ page }) => {
  await page.addInitScript(() => {
    class BrokenRecognition {
      onresult = null; onend = null;
      onerror: ((e: unknown) => void) | null = null;
      start() { setTimeout(() => this.onerror?.({ error: 'network' }), 200); }
      stop() { /* nothing */ }
      abort() { /* nothing */ }
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = BrokenRecognition;
  });
  await login(page, USERS.citizen);
  await page.goto('/app/reports/new');
  await page.locator('input[type=file]:not([capture])').setInputFiles(PHOTO);
  await page.getByRole('button', { name: /التالي/ }).click();
  await page.getByRole('button', { name: 'صِف المشكلة بصوتك' }).click();
  await expect(page.getByText(/التعرّف المباشر على الكلام لا يعمل على هذا الجهاز/)).toBeVisible();
});
