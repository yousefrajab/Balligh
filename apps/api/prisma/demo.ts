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

/**
 * A drawn scene for each kind of problem (not a photo: no real people or places): sky and sun, tents
 * and houses in the background, and the problem itself in front — rubbish bags, a pool of water, a pole
 * with hanging wires, a cracked road… Each seed varies the light, the layout and the details.
 */
async function sceneImage(code: string, seed: number) {
  let s = seed % 2147483646 || 1;
  const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const between = (a: number, b: number) => a + r() * (b - a);
  const hour = r(); // light: morning to late afternoon
  const sky = hour < 0.33 ? ['#bcd9ee', '#eaf3f8'] : hour < 0.66 ? ['#8ec3ea', '#dcedf7'] : ['#f2c79b', '#f8e6cf'];
  const ground = r() < 0.5 ? '#c9b48f' : '#bfa57e';
  const back: string[] = [];
  for (let i = 0; i < 6; i++) {
    const x = Math.round(between(-20, 600));
    const w = Math.round(between(70, 120));
    if (r() < 0.55) back.push(`<path d="M${x} 250 L${x + w / 2} ${Math.round(between(170, 195))} L${x + w} 250Z" fill="${r() < 0.5 ? '#efe7d6' : '#e3d7bd'}" stroke="#cdbf9f" stroke-width="2"/>`);
    else back.push(`<rect x="${x}" y="${Math.round(between(160, 190))}" width="${w}" height="90" fill="${r() < 0.5 ? '#ece6da' : '#ddd3c2'}"/><rect x="${x + 12}" y="200" width="16" height="16" fill="#9aa9a2"/>`);
  }
  const front: Record<string, () => string> = {
    WASTE: () => Array.from({ length: 9 }, () => {
      const x = Math.round(between(120, 520)); const y = Math.round(between(300, 420)); const w = Math.round(between(40, 70));
      const c = ['#262626', '#3f3f46', '#1e3a8a', '#14532d'][Math.floor(r() * 4)];
      return `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${Math.round(w * 0.7)}" fill="${c}"/><path d="M${x - 6} ${y - w * 0.7}l6 -12 6 12" fill="none" stroke="#a3a3a3" stroke-width="4"/>`;
    }).join('') + Array.from({ length: 14 }, () => `<rect x="${Math.round(between(100, 560))}" y="${Math.round(between(330, 450))}" width="${Math.round(between(8, 22))}" height="${Math.round(between(6, 14))}" fill="${['#f5f5f4', '#fbbf24', '#ef4444', '#60a5fa'][Math.floor(r() * 4)]}" transform="rotate(${Math.round(between(-40, 40))} 300 400)"/>`).join(''),
    WATER_POOLING: () => `<ellipse cx="${Math.round(between(260, 380))}" cy="380" rx="${Math.round(between(220, 280))}" ry="70" fill="#5b8fb9" opacity=".85"/><ellipse cx="300" cy="370" rx="180" ry="38" fill="#9cc6e4" opacity=".55"/><path d="M180 360h80M330 392h110M240 410h60" stroke="#e0f2fe" stroke-width="4" stroke-linecap="round" opacity=".8"/>`,
    BLOCKED_DRAIN: () => `<ellipse cx="320" cy="390" rx="200" ry="60" fill="#6b7d74" opacity=".8"/><ellipse cx="320" cy="385" rx="60" ry="22" fill="#3f3f46"/><path d="M270 385h100M285 375h70M285 395h70" stroke="#71717a" stroke-width="4"/><path d="M200 380c20-20 40 20 60 0s40 20 60 0" fill="none" stroke="#a7c4b5" stroke-width="5"/>`,
    SEWAGE_LEAK: () => `<path d="M0 ${Math.round(between(360, 400))} C 140 330, 260 440, 400 370 S 600 360, 640 400 L640 430 C 520 420, 420 450, 300 420 S 80 410, 0 440Z" fill="#6b5428" opacity=".9"/><path d="M60 410c60-20 120 10 180-6" stroke="#8a7140" stroke-width="5" fill="none"/>`,
    DAMAGED_WALKWAY: () => `<path d="M0 300 L640 300 L640 480 L0 480Z" fill="#78716c"/><path d="M0 390h640" stroke="#f5f5f4" stroke-width="6" stroke-dasharray="40 30"/><ellipse cx="${Math.round(between(220, 420))}" cy="400" rx="90" ry="34" fill="#44403c"/><path d="M180 330 l40 30 -20 25 50 30 M420 320 l-30 40 25 20" fill="none" stroke="#292524" stroke-width="5" stroke-linejoin="round"/>`,
    ELECTRICAL_HAZARD: () => `<rect x="${Math.round(between(380, 460))}" y="110" width="16" height="290" fill="#57534e" transform="rotate(${Math.round(between(-12, -4))} 440 400)"/><path d="M0 170 C 150 260, 300 300, 450 160 M0 200 C 180 330, 320 350, 470 190 M200 270 C 230 330, 220 400, 260 430" fill="none" stroke="#1c1917" stroke-width="4"/><path d="M250 420 l12 -18 6 12 12 -18" fill="none" stroke="#facc15" stroke-width="5" stroke-linejoin="round"/>`,
    WATER_SUPPLY: () => `<rect x="${Math.round(between(220, 330))}" y="230" width="150" height="130" rx="10" fill="#e2e8f0" stroke="#94a3b8" stroke-width="5"/><path d="M300 360 l-10 50 20 0Z" fill="#60a5fa"/><ellipse cx="310" cy="430" rx="110" ry="24" fill="#7dd3fc" opacity=".7"/><path d="M330 260 l18 40" stroke="#475569" stroke-width="5"/>`,
    PEST: () => `<ellipse cx="320" cy="400" rx="230" ry="50" fill="#8b7a5a" opacity=".6"/>` + Array.from({ length: 26 }, () => `<ellipse cx="${Math.round(between(80, 560))}" cy="${Math.round(between(330, 450))}" rx="${Math.round(between(7, 13))}" ry="${Math.round(between(4, 7))}" fill="#292524"/>`).join(''),
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 640 480">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
    <rect width="640" height="260" fill="url(#s)"/>
    <circle cx="${Math.round(between(60, 580))}" cy="${Math.round(between(50, 110))}" r="34" fill="#fff6d5" opacity=".9"/>
    <rect y="245" width="640" height="235" fill="${ground}"/>
    ${back.join('')}
    ${(front[code] ?? front.WASTE)()}
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer();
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
    const report = await createReport(user, { description: text, categoryCode, latitude: at.latitude, longitude: at.longitude, accuracy: 8 + Math.round(rand() * 20) }, [await sceneImage(categoryCode, seed)]);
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

  // Early warning (services/healthRisk.ts): a health signal building up in Mawasi this week — sewage next
  // to the tents, a contaminated water point, standing water and flies — and a lighter one in Nuseirat.
  // The server's periodic check opens the alerts a few seconds after it starts.
  for (const [code, hours] of [['SEWAGE_LEAK', 20], ['SEWAGE_LEAK', 50], ['WATER_SUPPLY', 30], ['WATER_POOLING', 70], ['PEST', 40]] as const) await add('mawasi', code, hours);
  for (const [code, hours] of [['WASTE', 26], ['WATER_POOLING', 60], ['BLOCKED_DRAIN', 90]] as const) await add('nuseirat', code, hours);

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
