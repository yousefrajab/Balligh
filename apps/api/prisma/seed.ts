/**
 * Starter data: problem categories, default settings, and one development account per role.
 * Safe to run more than once (upserts). Development passwords are documented in README.md.
 */
import { DEFAULT_CATEGORIES } from '@balligh/shared';
import { hashPassword } from '../src/lib/auth.ts';
import { prisma } from '../src/db.ts';
import { DEFAULT_SETTINGS } from '../src/services/settings.ts';

export const DEV_PASSWORD = 'Balligh@2026';

/** What every installation needs, development or production: categories and default settings. */
export async function seedBase() {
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
}

export async function seed() {
  await seedBase();
  // Development, demos and tests: a published report shows on the map at once. Production keeps the
  // default delay (prisma/setup.ts uses seedBase only).
  await prisma.setting.update({ where: { key: 'privacy.publicDelayMinutes' }, data: { value: 0 } });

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

  // Demo areas (simple rectangles). The demo organization covers Gaza City and two camps;
  // a second organization covers Khan Younis, so reviewers' scopes can be tested.
  const relief = await prisma.organization.upsert({
    where: { slug: 'demo-relief' },
    update: {},
    create: { name: 'جمعية إغاثة تجريبية', slug: 'demo-relief', type: 'NGO', description: 'منظمة ثانية لاختبار حدود صلاحيات المراجعين.' },
  });
  const areas = [
    { name: 'مدينة غزة', type: 'NEIGHBORHOOD', org: org.id, box: [31.49, 31.54, 34.42, 34.49] },
    { name: 'مخيم البريج', type: 'CAMP', org: org.id, box: [31.435, 31.462, 34.40, 34.42] },
    { name: 'مخيم النصيرات', type: 'CAMP', org: org.id, box: [31.435, 31.462, 34.37, 34.40] },
    { name: 'مواصي خانيونس', type: 'DISPLACEMENT_SITE', org: relief.id, box: [31.33, 31.37, 34.24, 34.28] },
  ] as const;
  for (const a of areas) {
    if (await prisma.area.findFirst({ where: { name: a.name } })) continue;
    const [minLat, maxLat, minLng, maxLng] = a.box;
    await prisma.area.create({
      data: {
        name: a.name, type: a.type, organizationId: a.org, minLat, maxLat, minLng, maxLng,
        polygon: { type: 'Polygon', coordinates: [[[minLng, minLat], [maxLng, minLat], [maxLng, maxLat], [minLng, maxLat], [minLng, minLat]]] },
      },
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
