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
  // dist/.vite/manifest.json lists every built file; the service worker saves them all on install, so
  // pages never opened before still work offline.
  build: { manifest: true },
  server: {
    port: 5173,
    host: mode === 'phone' ? true : undefined,
    // The API runs on :4000; going through the dev server keeps cookies same-origin.
    proxy: {
      '/api': api,
      '/uploads': api,
    },
  },
}));
