import { defineConfig } from 'vitest/config';
import { TEST_ENV } from './test/testEnv.ts';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./test/globalSetup.ts'],
    setupFiles: ['./test/setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 120_000,
    env: TEST_ENV,
  },
});
