import { afterAll, beforeAll } from 'vitest';
import { prisma } from '../src/db.ts';
import { resetDatabase } from './reset.ts';

// Runs before each test file's own beforeAll hooks.
beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});
