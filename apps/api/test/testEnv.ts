/** Environment for tests. Tests always use the separate balligh_test database (never the development one). */
export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://root:@localhost:3306/balligh_test',
  JWT_SECRET: 'test-secret-that-is-long-enough-for-the-config-check',
  AI_MODE: 'mock',
  WEB_ORIGIN: 'http://localhost:5173',
  UPLOAD_DIR: 'uploads-test',
};
