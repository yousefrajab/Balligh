import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config, isProduction } from './config.ts';
import { prisma } from './db.ts';
import { attachUser, sameOriginWrites } from './lib/auth.ts';
import { rememberLinkOrigin } from './lib/origin.ts';
import { errorHandler, notFoundHandler } from './lib/errors.ts';
import { adminRouter } from './routes/admin.ts';
import { authRouter } from './routes/auth.ts';
import { conversationsRouter, eventsRouter } from './routes/conversations.ts';
import { experimentsRouter } from './routes/experiments.ts';
import { invitationsRouter } from './routes/invitations.ts';
import { orgRouter } from './routes/org.ts';
import { publicRouter } from './routes/public.ts';
import { pushRouter } from './routes/push.ts';
import { notificationsRouter } from './routes/notifications.ts';
import { reportsRouter } from './routes/reports.ts';
import { reviewRouter } from './routes/review.ts';
import { healthRouter } from './routes/health.ts';
import { channelsRouter, telegramWebhook } from './routes/channels.ts';
import { googleRouter } from './routes/google.ts';
import { twoFactorRouter } from './routes/twoFactor.ts';
import { UPLOAD_ROOT } from './services/images.ts';

/** Builds the Express app (no listening), so tests can call it directly. */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Map tiles are the only outside resource (fonts and code are served from here).
  const TILES = ['https://*.tile.openstreetmap.org', 'https://server.arcgisonline.com'];
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'same-site' },
    // Content Security Policy: the browser runs only our own code (no inline or outside scripts), so an
    // injected <script> cannot run even if some text slipped through. Inline styles are needed by the map.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', ...TILES],
        connectSrc: ["'self'", ...TILES], // the service worker fetches tiles for offline use
        fontSrc: ["'self'", 'data:'],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(isProduction ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    // HTTPS only, remembered by browsers for 180 days (production only: localhost has no certificate).
    strictTransportSecurity: isProduction ? { maxAge: 180 * 24 * 3600, includeSubDomains: true } : false,
  }));
  // Powerful browser features only for this site, and only the ones it uses (photo, voice, GPS, share).
  // Anything embedded or injected cannot ask for them; the rest (payment, USB, sensors…) are off.
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), web-share=(self), fullscreen=(self), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), browsing-topics=(), interest-cohort=()');
    next();
  });
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // RFC 9116: where a security researcher reports a vulnerability (and in which languages).
  app.get('/.well-known/security.txt', (_req, res) => {
    const expires = new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString();
    res.type('text/plain').send([
      `Contact: mailto:${config.SECURITY_CONTACT}`,
      `Expires: ${expires}`,
      'Preferred-Languages: ar, en',
      `Canonical: ${config.WEB_ORIGIN}/.well-known/security.txt`,
      '',
    ].join('\n'));
  });

  const api = express.Router();

  api.get('/health', async (_req, res) => {
    let database = 'ok';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }
    res.status(database === 'ok' ? 200 : 503).json({
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      ai: config.AI_MODE,
      time: new Date().toISOString(),
    });
  });

  api.use('/auth/google', googleRouter);
  api.use('/auth/2fa', twoFactorRouter);
  api.use('/auth', authRouter);
  api.use('/public', publicRouter);
  api.use('/reports', reportsRouter);
  api.use('/review/health', healthRouter);
  api.use('/review', reviewRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/push', pushRouter);
  api.use('/channels', channelsRouter);
  api.use('/org/:orgId', orgRouter);
  api.use('/admin/experiments', experimentsRouter);
  api.use('/admin', adminRouter);
  api.use('/invitations', invitationsRouter);
  api.use('/conversations', conversationsRouter);
  api.use('/events', eventsRouter);

  // Server-to-server from Telegram (no browser Origin, no session): checked by its secret token instead.
  app.post('/api/v1/telegram/webhook', telegramWebhook);
  app.use('/api/v1', sameOriginWrites, attachUser, rememberLinkOrigin, api);
  // Report photos. File names are random and unguessable; EXIF (incl. GPS) was removed on upload.
  app.use('/uploads', express.static(UPLOAD_ROOT, { maxAge: '7d', immutable: true, index: false, dotfiles: 'deny' }));
  if (config.STATIC_DIR) serveWebApp(app, path.resolve(config.STATIC_DIR));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * The built site: hashed files in /assets are cached for a year (a new version has new names); everything
 * else is revalidated, and every page address returns index.html (the app draws the right page).
 */
function serveWebApp(app: express.Express, dir: string) {
  // Link previews need absolute addresses: fill in this site's own domain once.
  const index = readFileSync(path.join(dir, 'index.html'), 'utf8')
    .replace('content="/og.png"', `content="${config.WEB_ORIGIN}/og.png"`)
    .replace('<meta property="og:type"', `<meta property="og:url" content="${config.WEB_ORIGIN}/" />
    <meta property="og:type"`);
  app.use(express.static(dir, {
    index: false,
    setHeaders(res, file) {
      const immutable = file.includes(`${path.sep}assets${path.sep}`);
      res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      if (file.endsWith('sw.js')) res.setHeader('Service-Worker-Allowed', '/');
    },
  }));
  app.get(/^\/(?!api\/|uploads\/).*/, (req, res, next) => {
    if (!req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(index);
  });
}
