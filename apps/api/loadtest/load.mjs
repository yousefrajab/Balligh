/**
 * Load test, step 3: waves of simultaneous users against the server from server.ts.
 * Each scenario runs for a few seconds at several concurrency levels and reports requests per second,
 * response times (median, 95th, 99th percentile) and errors.   node loadtest/load.mjs > results.json
 */
import { readFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://127.0.0.1:4300';
const SECONDS = Number(process.env.SECONDS ?? 12);
const photo = readFileSync(new URL('./photo.jpg', import.meta.url));

async function login(email) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' }, body: JSON.stringify({ email, password: 'Balligh@2026' }) });
  return r.headers.getSetCookie().find((c) => c.startsWith('balligh_session=')).split(';')[0];
}
const H = { origin: 'http://localhost:5173' };
let citizen, reviewer;
/** Like a browser: when the server renews a session (every few minutes), keep the new cookie. */
const keep = (who) => (r) => {
  const c = r.headers.getSetCookie().find((x) => x.startsWith('balligh_session='));
  if (c) { if (who === 'citizen') citizen = c.split(';')[0]; else reviewer = c.split(';')[0]; }
  return r;
};

const scenarios = {
  'site: home page (HTML)': () => fetch(`${BASE}/`),
  'home: summary numbers': () => fetch(`${BASE}/api/v1/public/stats/summary`),
  'public map: up to 1000 reports': () => fetch(`${BASE}/api/v1/public/reports`),
  'public statistics (90 days)': () => fetch(`${BASE}/api/v1/public/stats`),
  'sign in (password check)': () => fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'citizen@balligh.test', password: 'Balligh@2026' }) }),
  'citizen: my reports': () => fetch(`${BASE}/api/v1/reports/mine`, { headers: { ...H, cookie: citizen } }).then(keep('citizen')),
  'reviewer: review queue': () => fetch(`${BASE}/api/v1/review/reports`, { headers: { ...H, cookie: reviewer } }).then(keep('reviewer')),
  'send a report with a photo': () => {
    const fd = new FormData();
    fd.set('description', 'نفايات متراكمة عند مدخل المخيم منذ أسبوع وتسبب روائح');
    fd.set('latitude', String(31.44 + Math.random() * 0.02)); fd.set('longitude', String(34.40 + Math.random() * 0.02));
    fd.set('images', new Blob([photo], { type: 'image/jpeg' }), 'p.jpg');
    return fetch(`${BASE}/api/v1/reports`, { method: 'POST', headers: { ...H, cookie: citizen }, body: fd }).then(keep('citizen'));
  },
};
const LEVELS = {
  'sign in (password check)': [5, 20, 50],
  'send a report with a photo': [5, 10, 20],
};

const pct = (s, p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
async function wave(name, run, users) {
  const times = []; let errors = 0; const codes = {};
  const end = Date.now() + SECONDS * 1000;
  await Promise.all(Array.from({ length: users }, async () => {
    while (Date.now() < end) {
      const t = performance.now();
      try {
        const r = await run(); await r.arrayBuffer();
        codes[r.status] = (codes[r.status] ?? 0) + 1;
        if (r.status >= 400) errors++;
      } catch { errors++; codes.network = (codes.network ?? 0) + 1; }
      times.push(performance.now() - t);
    }
  }));
  times.sort((a, b) => a - b);
  const row = { scenario: name, users, requests: times.length, perSecond: Math.round(times.length / SECONDS),
    p50: Math.round(pct(times, 0.5)), p95: Math.round(pct(times, 0.95)), p99: Math.round(pct(times, 0.99)), errors, codes };
  console.error(`${name.padEnd(34)} users=${String(users).padStart(3)}  ${String(row.perSecond).padStart(5)}/s  p50=${row.p50}ms p95=${row.p95}ms p99=${row.p99}ms errors=${errors}`);
  return row;
}

citizen = await login('citizen@balligh.test');
reviewer = await login('reviewer@balligh.test');
const only = process.env.ONLY;
const results = [];
for (const [name, run] of Object.entries(scenarios)) {
  if (only && !name.includes(only)) continue;
  for (const users of LEVELS[name] ?? [10, 50, 100, 200]) results.push(await wave(name, run, users));
}
console.log(JSON.stringify({ when: new Date().toISOString(), seconds: SECONDS, results }, null, 2));
