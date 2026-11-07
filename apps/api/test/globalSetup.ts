import { execSync } from 'node:child_process';
import { TEST_ENV } from './testEnv.ts';

/** Once per test run: bring the test database schema up to date. */
export default function setup() {
  if (!TEST_ENV.DATABASE_URL.includes('balligh_test')) {
    throw new Error('Refusing to run tests: they must use the balligh_test database.');
  }
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: TEST_ENV.DATABASE_URL } });
}
