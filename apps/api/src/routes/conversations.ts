import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import { requireAuth } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { subscribe } from '../lib/events.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { suggestReply, summarizeConversation, type ChatContext } from '../services/ai.ts';
import { canWriteAsStaff, inbox, listMessages, markRead, sendMessage, sideFor, teamName, unreadCount } from '../services/chat.ts';
import { findPersonalData } from '../services/privacy.ts';

/** Reporter ↔ organization conversations, one per report, with AI help for the staff side. */
export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

const reportIdParam = z.coerce.number().int().positive();
const messageLimiter = rateLimit({ windowMs: 60_000, max: 20, key: (req) => `msg:${req.user?.id}` });
const aiLimiter = rateLimit({ windowMs: 60_000, max: 10, key: (req) => `chat-ai:${req.user?.id}` });

conversationsRouter.get('/', async (req, res) => {
  const q = z.object({ as: z.enum(['REPORTER', 'STAFF']).default('REPORTER'), unread: z.coerce.boolean().optional() }).parse(req.query);
  if (q.as === 'STAFF' && req.user!.role !== 'ADMIN' && !req.user!.memberships.length) throw HttpError.forbidden();
  res.json({ conversations: await inbox(req.user!, q.as, { unread: q.unread }) });
});

conversationsRouter.get('/unread-count', async (req, res) => {
  res.json(await unreadCount(req.user!));
});

/** Warns about personal data before a message is sent (the client calls this as you type). */
conversationsRouter.post('/check', async (req, res) => {
  const { body } = z.object({ body: z.string().max(2000) }).parse(req.body);
  res.json({ issues: findPersonalData(body) });
});

conversationsRouter.get('/:reportId', async (req, res) => {
  const reportId = reportIdParam.parse(req.params.reportId);
  const side = await sideFor(req.user!, reportId);
  res.json({ side, ...(await listMessages(reportId, side, req.user!.id)) });
});

conversationsRouter.post('/:reportId/messages', messageLimiter, async (req, res) => {
  const reportId = reportIdParam.parse(req.params.reportId);
  const input = z.object({
    body: z.string().trim().min(1, 'validation.required').max(2000, 'validation.messageMax'),
    aiAssisted: z.boolean().optional(),
  }).parse(req.body);
  const side = await sideFor(req.user!, reportId);
  if (side === 'STAFF' && !(await canWriteAsStaff(req.user!, reportId))) throw HttpError.forbidden('review.adminOversight');
  const message = await sendMessage(reportId, side, input.body, { senderId: req.user!.id, aiAssisted: side === 'STAFF' && input.aiAssisted });
  res.status(201).json({ message: { id: message.id, side, body: message.body, createdAt: message.createdAt, mine: true }, privacy: findPersonalData(input.body) });
});

conversationsRouter.post('/:reportId/read', async (req, res) => {
  const reportId = reportIdParam.parse(req.params.reportId);
  const side = await sideFor(req.user!, reportId);
  // An overseeing admin reading the thread must not clear the team's unread count.
  if (side === 'STAFF' && !(await canWriteAsStaff(req.user!, reportId))) { res.status(204).end(); return; }
  await markRead(reportId, side);
  res.status(204).end();
});

async function chatContext(reportId: number): Promise<ChatContext> {
  const [report, messages, team] = await Promise.all([
    prisma.report.findUniqueOrThrow({
      where: { id: reportId },
      select: { reference: true, status: true, summary: true, description: true, category: { select: { nameAr: true } }, area: { select: { name: true } } },
    }),
    prisma.reportMessage.findMany({ where: { reportId }, orderBy: { id: 'asc' }, take: 60, select: { side: true, body: true } }),
    teamName(reportId),
  ]);
  return {
    team,
    report: { reference: report.reference, status: report.status, category: report.category?.nameAr ?? null, summary: report.summary, description: report.description, area: report.area?.name ?? null },
    messages,
  };
}

async function requireStaff(userId: Parameters<typeof sideFor>[0], reportId: number) {
  if ((await sideFor(userId, reportId)) !== 'STAFF') throw HttpError.forbidden();
}

/** AI-drafted reply; the reviewer edits it and sends it as themselves. */
conversationsRouter.post('/:reportId/suggest-reply', aiLimiter, async (req, res) => {
  const reportId = reportIdParam.parse(req.params.reportId);
  await requireStaff(req.user!, reportId);
  if (!(await canWriteAsStaff(req.user!, reportId))) throw HttpError.forbidden('review.adminOversight');
  const started = Date.now();
  const result = await suggestReply(await chatContext(reportId));
  await audit(req, 'chat.aiSuggest', 'Report', reportId, null, { model: result.model, ms: Date.now() - started });
  res.json(result);
});

conversationsRouter.post('/:reportId/summary', aiLimiter, async (req, res) => {
  const reportId = reportIdParam.parse(req.params.reportId);
  await requireStaff(req.user!, reportId);
  res.json(await summarizeConversation(await chatContext(reportId)));
});

/** Live updates for the signed-in user (Server-Sent Events). */
export const eventsRouter = Router();
eventsRouter.get('/', requireAuth, (req, res) => subscribe(req, res, req.user!.id));
