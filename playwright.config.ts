import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: a real browser goes through the site like a person would.
 * They run against their own copy of the app (API on :4100 with the balligh_e2e database and the
 * offline AI mock, web on :5180), so the development data is never touched.
 */
const API = 'http://localhost:4100';
const WEB = 'http://localhost:5180';

const apiEnv = {
  NODE_ENV: 'test',
  PORT: '4100',
  DATABASE_URL: 'mysql://root:@localhost:3306/balligh_e2e',
  JWT_SECRET: 'e2e-secret-that-is-long-enough-for-the-config-check',
  AI_MODE: 'mock',
  GEMINI_API_KEY: '',
  WEB_ORIGIN: WEB,
  UPLOAD_DIR: 'uploads-e2e',
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1, // the journeys share one database and build on each other
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/report' }]],
  use: {
    baseURL: WEB,
    locale: 'ar',
    timezoneId: 'Asia/Gaza',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /mobile.spec.ts/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    {
      // Reset the e2e database, then start the API.
      command: 'npx tsx scripts/e2e-reset.ts && npx tsx src/server.ts',
      cwd: 'apps/api',
      url: `${API}/api/v1/health`,
      env: apiEnv,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'npx vite --port 5180 --strictPort',
      cwd: 'apps/web',
      url: WEB,
      env: { BALLIGH_API: API },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
