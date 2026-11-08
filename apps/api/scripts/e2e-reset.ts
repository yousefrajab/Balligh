/**
 * Prepares the database for the browser (end-to-end) tests: schema up to date, every table emptied,
 * starter data seeded. Refuses to touch anything but the balligh_e2e database.
 */
import { execSync } from 'node:child_process';

const url = process.env.DATABASE_URL ?? '';
if (!/\/balligh_e2e(\?|$)/.test(url)) {
  console.error('Refusing to reset: end-to-end tests must use the balligh_e2e database.');
  process.exit(1);
}
execSync('npx prisma migrate deploy', { stdio: 'pipe', env: process.env });
const { resetDatabase } = await import('../test/reset.ts');
const { prisma } = await import('../src/db.ts');
await resetDatabase();
await prisma.$disconnect();
console.log('e2e database ready');
