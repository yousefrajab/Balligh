/**
 * Production setup (run once after `prisma migrate deploy`, safe to run again):
 * categories, default settings, and the first system administrator, from environment variables.
 * Never creates the development accounts or demo data.
 *
 *   ADMIN_EMAIL=you@example.org ADMIN_NAME="..." ADMIN_PASSWORD="..." npm run db:setup -w @balligh/api
 */
import { passwordSchema } from '@balligh/shared';
import { hashPassword } from '../src/lib/auth.ts';
import { prisma } from '../src/db.ts';
import { seedBase } from './seed.ts';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const name = process.env.ADMIN_NAME?.trim() || 'مدير النظام';
const password = process.env.ADMIN_PASSWORD ?? '';

await seedBase();
console.log('Categories and settings are in place.');

if (!email) {
  console.log('No ADMIN_EMAIL given: no administrator created.');
} else if (await prisma.user.findUnique({ where: { email } })) {
  console.log(`${email} already exists: left unchanged.`);
} else {
  const check = passwordSchema.safeParse(password);
  if (!check.success || password.length < 12) {
    console.error('ADMIN_PASSWORD must be at least 12 characters with a letter and a number.');
    process.exit(1);
  }
  await prisma.user.create({ data: { email, name, role: 'ADMIN', passwordHash: await hashPassword(password), emailVerifiedAt: new Date() } });
  console.log(`System administrator ${email} created.`);
}
await prisma.$disconnect();
