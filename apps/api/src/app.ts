import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { attachUser, sameOriginWrites } from './lib/auth.ts';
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
import { UPLOAD_ROOT } from './services/images.ts';

/** Builds the Express app (no listening), so tests can call it directly. */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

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

  api.use('/auth', authRouter);
  api.use('/public', publicRouter);
  api.use('/reports', reportsRouter);
  api.use('/review', reviewRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/push', pushRouter);
  api.use('/org/:orgId', orgRouter);
  api.use('/admin/experiments', experimentsRouter);
  api.use('/admin', adminRouter);
  api.use('/invitations', invitationsRouter);
  api.use('/conversations', conversationsRouter);
  api.use('/events', eventsRouter);

  app.use('/api/v1', sameOriginWrites, attachUser, api);
  // Report photos. File names are random and unguessable; EXIF (incl. GPS) was removed on upload.
  app.use('/uploads', express.static(UPLOAD_ROOT, { maxAge: '7d', immutable: true, index: false, dotfiles: 'deny' }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
