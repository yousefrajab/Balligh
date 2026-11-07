/**
 * Demo data for presentations and for trying the reviewer tools: ~40 reports spread over the demo areas,
 * with realistic Arabic descriptions, backdated over the last weeks, some near-duplicates and some already
 * reviewed. Images are drawn synthetically (no real photos of people or places).
 *
 * Always uses the offline mock analysis, so it spends no Gemini quota:
 *   npm run db:demo -w apps/api
 * Development databases only. Re-running adds another batch.
 */
process.env.AI_MODE = 'mock';

import type { ReportStatus } from '@balligh/shared';
import sharp from 'sharp';

// Loaded after AI_MODE is set (static imports would read the config first).
const { hashPassword, loadSessionUser } = await import('../src/lib/auth.ts');
const { prisma } = await import('../src/db.ts');
const { detectDuplicates } = await import('../src/services/duplicates.ts');
const { createReport, recomputePriority } = await import('../src/services/reports.ts');
const { DEV_PASSWORD } = await import('./seed.ts');

if (!/balligh(?!_test)/.test(process.env.DATABASE_URL ?? '') || process.env.NODE_ENV === 'production') {
  throw new Error('Demo data is for the development database only.');
}

// Seeded pseudo-random numbers: pass a seed (DEMO_SEED) to reproduce a batch; by default each run differs.
let state = Number(process.env.DEMO_SEED ?? Date.now() % 4294967296);
const rand = () => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];

const AREAS = {
  gaza: [31.49, 31.54, 34.42, 34.49],
  bureij: [31.435, 31.462, 34.40, 34.42],
  nuseirat: [31.435, 31.462, 34.37, 34.40],
  mawasi: [31.33, 31.37, 34.24, 34.28],
} as const;

const TEXTS: Record<string, { color: string; texts: string[] }> = {
  WASTE: { color: '#57534e', texts: ['نفايات متراكمة بجانب الخيام منذ أكثر من أسبوع والرائحة قوية', 'أكياس قمامة كثيرة عند مدخل الشارع ولا أحد يجمعها', 'تراكم النفايات قرب نقطة توزيع المياه والأطفال يلعبون حولها'] },
  WATER_POOLING: { color: '#2563eb', texts: ['تجمع مياه أمطار كبير يغمر الممر بين الخيام', 'بركة مياه راكدة أمام المدرسة منذ المنخفض الأخير', 'تجمّع مياه في الطريق يمنع مرور الناس وكبار السن'] },
  BLOCKED_DRAIN: { color: '#0f766e', texts: ['المصرف مسدود بالكامل والمياه ترجع إلى الشارع', 'انسداد منهل الصرف عند التقاطع والمياه تفيض'] },
  SEWAGE_LEAK: { color: '#854d0e', texts: ['تسرب صرف صحي بين الخيام ورائحة كريهة جداً', 'مياه عادمة مكشوفة تجري قرب خزان مياه الشرب'] },
  DAMAGED_WALKWAY: { color: '#a16207', texts: ['حفرة كبيرة في الطريق الرئيسي خطيرة على السيارات والمشاة', 'الرصيف متضرر ومكسور ولا يمكن المشي عليه'] },
  ELECTRICAL_HAZARD: { color: '#dc2626', texts: ['أسلاك كهرباء مكشوفة متدلية فوق الممر خطر على الأطفال', 'عمود كهرباء مائل وأسلاك على الأرض بعد العاصفة'] },
  WATER_SUPPLY: { color: '#0284c7', texts: ['خزان مياه الشرب مكسور والمياه تتسرب منه', 'انقطاع المياه عن المخيم منذ ثلاثة أيام'] },
  PEST: { color: '#65a30d', texts: ['انتشار الفئران بشكل كبير بين الخيام ليلاً', 'ذباب وبعوض كثير قرب مكب النفايات'] },
};

/** A simple synthetic "scene": sky, ground, and blobs in the category's colour. */
async function sceneImage(color: string, seed: number) {
  let s = seed;
  const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const blobs = Array.from({ length: 18 }, () =>
    `<ellipse cx="${Math.round(r() * 640)}" cy="${Math.round(260 + r() * 200)}" rx="${Math.round(14 + r() * 30)}" ry="${Math.round(10 + r() * 18)}" fill="${color}" opacity="${(0.6 + r() * 0.4).toFixed(2)}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
    <rect width="640" height="240" fill="#9cc3e6"/><rect y="240" width="640" height="240" fill="#a58b6a"/>
    <polygon points="${Math.round(r() * 200)},240 ${Math.round(100 + r() * 200)},150 ${Math.round(250 + r() * 150)},240" fill="#e7e5e4" opacity=".9"/>
    ${blobs}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

function pointIn(box: readonly [number, number, number, number]) {
  const [minLat, maxLat, minLng, maxLng] = box;
  return { latitude: +(minLat + rand() * (maxLat - minLat)).toFixed(6), longitude: +(minLng + rand() * (maxLng - minLng)).toFixed(6) };
}

async function demoCitizens() {
  const passwordHash = await hashPassword(DEV_PASSWORD);
  const names = ['مواطن مُبلّغ', 'أم محمد', 'أبو خالد', 'سارة', 'يوسف'];
  const users = [];
  for (const [i, name] of names.entries()) {
    const email = i === 0 ? 'citizen@balligh.test' : `citizen${i + 1}@balligh.test`;
    users.push(await prisma.user.upsert({ where: { email }, update: {}, create: { email, name, passwordHash, emailVerifiedAt: new Date() } }));
  }
  return users;
}

async function main() {
  const citizens = await demoCitizens();
  const reviewer = await prisma.user.findUniqueOrThrow({ where: { email: 'reviewer@balligh.test' } });
  const created: { id: number; categoryCode: string; ageHours: number; text: string; lat: number; lng: number; color: string; seed: number }[] = [];

  async function add(area: keyof typeof AREAS, categoryCode: string, ageHours: number, opts: { text?: string; at?: { latitude: number; longitude: number }; seed?: number } = {}) {
    const { color, texts } = TEXTS[categoryCode];
    const text = opts.text ?? pick(texts);
    const at = opts.at ?? pointIn(AREAS[area]);
    const seed = opts.seed ?? Math.floor(rand() * 1e6) + 1;
    const user = (await loadSessionUser(pick(citizens).id))!;
    const report = await createReport(user, { description: text, categoryCode, latitude: at.latitude, longitude: at.longitude, accuracy: 8 + Math.round(rand() * 20) }, [await sceneImage(color, seed)]);
    // Backdate as if reported earlier.
    const when = new Date(Date.now() - ageHours * 3_600_000);
    await prisma.report.update({ where: { id: report.id }, data: { createdAt: when, observedAt: when } });
    await prisma.reportStatusHistory.updateMany({ where: { reportId: report.id }, data: { createdAt: when } });
    await recomputePriority(report.id);
    created.push({ id: report.id, categoryCode, ageHours, text, lat: at.latitude, lng: at.longitude, color, seed });
    return created.at(-1)!;
  }

  // A spread of problems; camps and displacement sites get more.
  const plan: [keyof typeof AREAS, number][] = [['gaza', 9], ['bureij', 9], ['nuseirat', 8], ['mawasi', 8]];
  const codes = Object.keys(TEXTS);
  for (const [area, n] of plan) for (let i = 0; i < n; i++) await add(area, pick(codes), Math.round(rand() * 24 * 25));

  // Near-duplicates: the same problem reported again by someone else, a few metres away, a bit later.
  for (const original of created.filter((c) => c.ageHours > 30).slice(0, 5)) {
    const copy = await add('gaza', original.categoryCode, original.ageHours - 6 - Math.round(rand() * 20), {
      text: TEXTS[original.categoryCode].texts.find((x) => x !== original.text) ?? original.text,
      at: { latitude: +(original.lat + (rand() - 0.5) * 0.0006).toFixed(6), longitude: +(original.lng + (rand() - 0.5) * 0.0006).toFixed(6) },
      seed: original.seed,
    });
    void copy;
  }
  // With the real timestamps in place, score duplicates again.
  for (const c of created) await detectDuplicates(c.id);

  // Some reports were already handled by the reviewer.
  const decide = async (id: number, to: ReportStatus, reason?: string) => {
    const r = await prisma.report.findUniqueOrThrow({ where: { id } });
    const at = new Date(r.createdAt.getTime() + (2 + rand() * 30) * 3_600_000);
    await prisma.report.update({
      where: { id },
      data: { status: to, isPubliclyVisible: to === 'VERIFIED' || to === 'CLOSED', reviewedAt: at, closedAt: to === 'CLOSED' ? at : null, closeReason: reason ?? null },
    });
    await prisma.reportStatusHistory.create({ data: { reportId: id, fromStatus: r.status, toStatus: to, userId: reviewer.id, reason: reason ?? null, createdAt: at } });
  };
  const older = created.filter((c) => c.ageHours > 72);
  for (const c of older.slice(0, 10)) await decide(c.id, 'VERIFIED');
  for (const c of older.slice(10, 13)) await decide(c.id, 'CLOSED', 'تمت المعالجة من فريق البلدية.');
  for (const c of older.slice(13, 15)) await decide(c.id, 'REJECTED', 'الصورة لا تُظهر المشكلة الموصوفة.');
  for (const c of created.filter((c) => c.ageHours <= 72).slice(0, 4)) await decide(c.id, 'UNDER_REVIEW');

  const pending = await prisma.duplicateCandidate.count({ where: { decision: 'PENDING' } });
  console.log(`Demo data: ${created.length} reports, ${pending} duplicate pairs waiting for a decision.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
