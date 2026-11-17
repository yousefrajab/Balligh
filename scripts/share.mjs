/**
 * `npm run share` — open the site from the internet for free, while it runs on this PC:
 *   1. builds the production site (a few compressed files instead of hundreds: fast through a tunnel),
 *   2. serves it on http://localhost:4173 (API calls go to the API on :4000, which must be running: npm run dev:api),
 *   3. opens a free Cloudflare quick tunnel and prints the public https link.
 * The link works while this window stays open; it changes every time. Ctrl+C stops everything.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const cloudflared = ['C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe']
  .find((p) => existsSync(p)) ?? 'cloudflared';
const PORT = 4173;
const children = [];
const stop = () => { for (const c of children) c.kill(); process.exit(0); };
process.on('SIGINT', stop);

const api = await fetch('http://localhost:4000/api/v1/health').then((r) => r.ok).catch(() => false);
if (!api) {
  console.error('\n✋ The API is not running. Open another terminal and run:  npm run dev:api\n');
  process.exit(1);
}

console.log('\n① Building the site (about 20 seconds)…');
const build = spawnSync('npx', ['vite', 'build'], { cwd: 'apps/web', stdio: 'inherit', shell: true });
if (build.status !== 0) process.exit(build.status ?? 1);

console.log(`\n② Serving it on http://localhost:${PORT}`);
children.push(spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: 'apps/web', stdio: 'ignore', shell: true }));

console.log('③ Opening the public link through Cloudflare…');
const tunnel = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
children.push(tunnel);
let shown = false;
const watch = (chunk) => {
  const url = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  if (url && !shown) {
    shown = true;
    console.log(`\n✅ بلّغ على الإنترنت الآن:\n\n   ${url}\n\nافتحه من أي جوال (قد يحتاج الرابط دقيقة ليعمل أول مرة). اترك هذه النافذة مفتوحة؛ Ctrl+C للإيقاف.\n`);
  }
};
tunnel.stdout.on('data', watch);
tunnel.stderr.on('data', watch);
tunnel.on('exit', (code) => { console.error(`cloudflared stopped (${code}).`); stop(); });
