/**
 * Load test, step 1: a busy city in the TEST database (never the development one).
 * Resets balligh_test, seeds the demo data, then adds N reports spread over the last 90 days,
 * every status, every category, in and around the demo areas — like months of real use.
 *
 *   npx tsx loadtest/seed-bulk.ts 5000
 */
import { TEST_ENV } from '../test/testEnv.ts';
Object.assign(process.env, TEST_ENV);

const { prisma } = await import('../src/db.ts');
const { resetDatabase } = await import('../test/reset.ts');
const { setSetting } = await import('../src/services/settings.ts');

const N = Number(process.argv[2] ?? 5000);
await resetDatabase();
// Many simultaneous senders from one machine: lift the per-user hourly cap for the test only.
await setSetting('reports.maxPerHour', 1_000_000);

const [categories, areas, citizen] = await Promise.all([
  prisma.category.findMany({ select: { id: true } }),
  prisma.area.findMany({ select: { id: true, minLat: true, maxLat: true, minLng: true, maxLng: true } }),
  prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } }),
]);
const start = await prisma.report.count();
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const STATUSES = [['NEW', 18], ['UNDER_REVIEW', 8], ['VERIFIED', 30], ['IN_PROGRESS', 14], ['CLOSED', 22], ['REJECTED', 5], ['DUPLICATE', 3]] as const;
const status = () => { let r = Math.random() * 100; for (const [s, w] of STATUSES) { if ((r -= w) < 0) return s; } return 'NEW'; };
const SEV = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const now = Date.now();

const rows = [];
for (let i = 0; i < N; i++) {
  const a = Math.random() < 0.85 ? pick(areas) : null;
  const lat = a ? Number(a.minLat) + Math.random() * (Number(a.maxLat) - Number(a.minLat)) : 31.3 + Math.random() * 0.25;
  const lng = a ? Number(a.minLng) + Math.random() * (Number(a.maxLng) - Number(a.minLng)) : 34.25 + Math.random() * 0.25;
  const created = new Date(now - Math.random() * 90 * 86_400_000);
  const st = status();
  const reviewed = st === 'NEW' ? null : new Date(created.getTime() + Math.random() * 72 * 3_600_000);
  rows.push({
    reference: `BL-2026-${String(start + i + 1).padStart(6, '0')}`,
    authorId: citizen.id,
    description: 'بلاغ تجريبي لاختبار الضغط: نفايات متراكمة ومياه عادمة قرب المدرسة منذ أيام.',
    summary: 'مشكلة بيئية في الحي',
    categoryId: pick(categories).id, severity: pick([...SEV]), priorityScore: Math.floor(Math.random() * 100),
    status: st, aiStatus: 'DONE' as const,
    latitude: lat, longitude: lng, publicLatitude: Number(lat.toFixed(3)), publicLongitude: Number(lng.toFixed(3)),
    areaId: a?.id ?? null, isPubliclyVisible: ['VERIFIED', 'IN_PROGRESS', 'CLOSED'].includes(st),
    confirmationsCount: Math.floor(Math.random() * 4), observedAt: created, createdAt: created,
    reviewedAt: reviewed, closedAt: st === 'CLOSED' ? new Date(reviewed!.getTime() + Math.random() * 120 * 3_600_000) : null,
    closeReason: st === 'CLOSED' ? 'عولجت المشكلة' : st === 'REJECTED' ? 'صورة غير واضحة' : null,
  });
}
for (let i = 0; i < rows.length; i += 1000) await prisma.report.createMany({ data: rows.slice(i, i + 1000) });
// One photo record per report (the map and lists include it).
const created = await prisma.report.findMany({ where: { reference: { in: rows.map((r) => r.reference) } }, select: { id: true } });
for (let i = 0; i < created.length; i += 1000) {
  await prisma.reportImage.createMany({ data: created.slice(i, i + 1000).map((r) => ({ reportId: r.id, path: 'reports/x.jpg', thumbPath: 'reports/x-thumb.jpg', width: 1280, height: 960, sizeBytes: 180_000, sortOrder: 0 })) });
}
console.log(`reports in test database: ${await prisma.report.count()} (public: ${await prisma.report.count({ where: { isPubliclyVisible: true } })})`);
await prisma.$disconnect();
