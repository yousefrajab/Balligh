/**
 * Starter data: problem categories, default settings, and one development account per role.
 * Safe to run more than once (upserts). Development passwords are documented in README.md.
 */
import { DEFAULT_CATEGORIES } from '@balligh/shared';
import { hashPassword } from '../src/lib/auth.ts';
import { prisma } from '../src/db.ts';
import { DEFAULT_SETTINGS } from '../src/services/settings.ts';

export const DEV_PASSWORD = 'Balligh@2026';

export async function seed() {
  for (const [i, c] of DEFAULT_CATEGORIES.entries()) {
    await prisma.category.upsert({
      where: { code: c.code },
      update: {},
      create: { ...c, sortOrder: i },
    });
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.setting.upsert({ where: { key }, update: {}, create: { key, value } });
  }

  const passwordHash = await hashPassword(DEV_PASSWORD);
  const account = (email: string, name: string, role: 'USER' | 'ADMIN' = 'USER') =>
    prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, name, role, passwordHash, emailVerifiedAt: new Date() },
    });

  await account('admin@balligh.test', 'مدير النظام', 'ADMIN');
  const orgAdmin = await account('org@balligh.test', 'مدير المنظمة');
  const reviewer = await account('reviewer@balligh.test', 'المراجع');
  await account('citizen@balligh.test', 'مواطن مُبلّغ');

  const org = await prisma.organization.upsert({
    where: { slug: 'demo-municipality' },
    update: {},
    create: {
      name: 'بلدية تجريبية',
      slug: 'demo-municipality',
      type: 'MUNICIPALITY',
      description: 'منظمة تجريبية لاختبار صلاحيات المراجعة.',
    },
  });
  for (const [user, role] of [[orgAdmin, 'ORG_ADMIN'], [reviewer, 'REVIEWER']] as const) {
    await prisma.organizationMember.upsert({
      where: { organizationId_userId: { organizationId: org.id, userId: user.id } },
      update: {},
      create: { organizationId: org.id, userId: user.id, role },
    });
  }
}

// Run directly: `npm run db:seed -w @balligh/api`
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('seed.ts')) {
  seed()
    .then(() => console.log('Seed complete.'))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
