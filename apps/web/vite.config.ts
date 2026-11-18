import basicSsl from '@vitejs/plugin-basic-ssl';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API the dev server proxies to (the end-to-end tests point it at their own API on another port).
const api = process.env.BALLIGH_API ?? 'http://localhost:4000';

/**
 * `npm run dev:phone` (mode "phone") serves the site over HTTPS on the local network, so a phone on the
 * same Wi-Fi can open it. Browsers only give GPS to secure (HTTPS) pages; the certificate is self-signed,
 * so the phone shows a warning once ("Advanced → continue").
 */
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === 'phone' ? [basicSsl({ name: 'balligh-dev' })] : [])],
  // dist/asset-manifest.json lists every built file; the service worker saves them all on install, so
  // pages never opened before still work offline. (At the root, not in .vite/: servers hide dot-folders.)
  build: { manifest: 'asset-manifest.json' },
  server: {
    // Fixed addresses, never a silent jump to another port: an app installed from one address (or a link
    // in an email) keeps working. Laptop: http://localhost:5173 · phone mode: https://<this PC>:5174.
    port: mode === 'phone' ? 5174 : 5173,
    strictPort: true,
    // Listen on the Wi-Fi too (not only localhost): a phone on the same network opens the links in its
    // notification emails (http://<this PC>:5173 — the API puts this address in them during development).
    host: true,
    // `npm run share` (a free Cloudflare quick tunnel) opens this dev server from the internet.
    allowedHosts: ['.trycloudflare.com'],
    // The API runs on :4000; going through the dev server keeps cookies same-origin.
    // xfwd passes the address the page was opened on (X-Forwarded-Host), so the API's same-site check
    // accepts any port or the phone's network address, not only the default localhost:5173.
    proxy: {
      '/api': { target: api, changeOrigin: true, xfwd: true },
      '/uploads': { target: api, changeOrigin: true, xfwd: true },
    },
  },
  // `npm run share` serves the production build with `vite preview`: same proxy, same allowed hosts.
  preview: {
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': { target: api, changeOrigin: true, xfwd: true },
      '/uploads': { target: api, changeOrigin: true, xfwd: true },
    },
  },
}));
