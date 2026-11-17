import { categorySchema, inviteSchema, ORG_TYPES, organizationSchema } from '@balligh/shared';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { Prisma } from '../generated/prisma/client.ts';
import { audit } from '../lib/audit.ts';
import { createOneTimeToken, requireAdmin } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { sendMail } from '../lib/mailer.ts';
import { analytics, parseRange, rangeQuery, reportsCsv } from '../services/analytics.ts';
import { createBriefing, latestBriefing } from '../services/briefing.ts';
import { notify } from '../services/notifications.ts';
import { sendCsv } from './org.ts';
import { deleteUserAccount, purgeReport, restoreReport, softDeleteReport, trashedReport } from '../services/deletion.ts';
import { reportWorkbook, sendXlsx } from '../services/reportWorkbook.ts';
import { OPEN_STATUSES, recomputePriority } from '../services/reports.ts';
import { clearSettingsCache, DEFAULT_SETTINGS, getSettings, setSetting, type SettingKey } from '../services/settings.ts';

/** System administration (SPEC pages 33–39). */
export const adminRouter = Router();
adminRouter.use(requireAdmin);

const idParam = z.coerce.number().int().positive();
const page = z.coerce.number().int().min(1).default(1);

/** Priorities depend on settings and category weights; refresh the open reports after either changes. */
async function recomputeOpen(where: Prisma.ReportWhereInput = {}) {
  const rows = await prisma.report.findMany({ where: { ...where, status: { in: OPEN_STATUSES }, priorityOverride: false }, select: { id: true } });
  for (const r of rows) await recomputePriority(r.id);
  return rows.length;
}

// ───────── System dashboard (page 33) ─────────
adminRouter.get('/stats', async (_req, res) => {
  const day = new Date(Date.now() - 86_400_000);
  const week = new Date(Date.now() - 7 * 86_400_000);
  const [users, newUsers, orgs, byStatus, today, thisWeek, aiFailed, aiTotal, duplicates, messages, unassigned, recent] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: week } } }),
    prisma.organization.count({ where: { status: 'ACTIVE' } }),
    prisma.report.groupBy({ by: ['status'], _count: true }),
    prisma.report.count({ where: { createdAt: { gte: day } } }),
    prisma.report.count({ where: { createdAt: { gte: week } } }),
    prisma.aiAnalysis.count({ where: { status: 'FAILED', createdAt: { gte: week } } }),
    prisma.aiAnalysis.count({ where: { createdAt: { gte: week } } }),
    prisma.duplicateCandidate.count({ where: { decision: 'PENDING' } }),
    prisma.contactMessage.count({ where: { readAt: null } }),
    prisma.report.count({ where: { areaId: null, status: { in: OPEN_STATUSES } } }),
    prisma.auditLog.findMany({ orderBy: { id: 'desc' }, take: 8, include: { user: { select: { name: true } } } }),
  ]);
  res.json({
    users, newUsers, organizations: orgs,
    countsByStatus: Object.fromEntries(byStatus.map((c) => [c.status, c._count])),
    reportsToday: today, reportsWeek: thisWeek,
    aiFailureRate: aiTotal ? Math.round((aiFailed / aiTotal) * 1000) / 10 : null,
    aiMode: config.AI_MODE === 'live' && config.GEMINI_API_KEY ? 'live' : 'mock',
    pendingDuplicates: duplicates, unreadMessages: messages, unassignedOpen: unassigned,
    recentActivity: recent.map((a) => ({ id: a.id, action: a.action, entityType: a.entityType, entityId: a.entityId, by: a.user?.name ?? null, createdAt: a.createdAt })),
  });
});

// ───────── Users (page 34) ─────────
adminRouter.get('/users', async (req, res) => {
  const q = z.object({
    search: z.string().trim().max(100).optional(),
    role: z.enum(['USER', 'ADMIN', 'REVIEWER', 'ORG_ADMIN']).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    page,
  }).parse(req.query);
  const filters: Prisma.UserWhereInput[] = [];
  if (q.search) filters.push({ OR: [{ name: { contains: q.search } }, { email: { contains: q.search } }, { phone: { contains: q.search } }] });
  if (q.role === 'USER' || q.role === 'ADMIN') filters.push({ role: q.role });
  if (q.role === 'REVIEWER' || q.role === 'ORG_ADMIN') filters.push({ memberships: { some: { role: q.role, status: 'ACTIVE' } } });
  if (q.status) filters.push({ status: q.status });
  const where: Prisma.UserWhereInput = { AND: filters };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * 20, take: 20,
      select: {
        id: true, name: true, email: true, phone: true, role: true, status: true, emailVerifiedAt: true, lastLoginAt: true, createdAt: true, totpEnabledAt: true,
        memberships: { select: { role: true, status: true, organization: { select: { id: true, name: true } } } },
        _count: { select: { reports: true } },
      },
    }),
  ]);
  res.json({ users: users.map(({ _count, ...u }) => ({ ...u, reportsCount: _count.reports, isMe: u.id === req.user!.id })), total, page: q.page, pageSize: 20 });
});

adminRouter.patch('/users/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = z.object({ role: z.enum(['USER', 'ADMIN']).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() }).parse(req.body);
  if (id === req.user!.id) throw HttpError.conflict('admin.notYourself');
  const before = await prisma.user.findUnique({ where: { id } });
  if (!before) throw HttpError.notFound();
  if (before.role === 'ADMIN' && (input.role === 'USER' || input.status === 'SUSPENDED')) {
    const admins = await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } });
    if (admins <= 1) throw HttpError.conflict('admin.lastAdmin');
  }
  const user = await prisma.user.update({ where: { id }, data: input, select: { id: true, role: true, status: true } });
  await audit(req, 'user.update', 'User', id, { role: before.role, status: before.status }, user);
  res.json({ user });
});

/**
 * A user lost the phone with their authenticator: an admin turns two-step sign-in off for them, so they
 * can sign in with their password and set it up again. Audited, and the user is told by email.
 */
adminRouter.post('/users/:id/reset-2fa', async (req, res) => {
  const id = idParam.parse(req.params.id);
  if (id === req.user!.id) throw HttpError.conflict('admin.notYourself');
  const before = await prisma.user.findUnique({ where: { id }, select: { email: true, name: true, totpEnabledAt: true } });
  if (!before) throw HttpError.notFound();
  await prisma.user.update({ where: { id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: Prisma.DbNull } });
  await audit(req, 'user.mfaReset', 'User', id, { twoFactor: !!before.totpEnabledAt }, { twoFactor: false });
  await sendMail({ to: before.email, subject: 'أُعيد ضبط التحقق بخطوتين في بلّغ', text: `مرحباً ${before.name}، أوقف مدير النظام التحقق بخطوتين على حسابك بناءً على طلبك. ادخل بكلمة المرور ثم فعّله من جديد من صفحة الأمان.` });
  res.json({ ok: true });
});

/** Deletes an account (its reports stay as anonymous records). Admins are demoted first; never yourself. */
adminRouter.delete('/users/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  if (id === req.user!.id) throw HttpError.conflict('admin.notYourself');
  const before = await prisma.user.findUnique({ where: { id }, select: { name: true, email: true, role: true } });
  if (!before) throw HttpError.notFound();
  await deleteUserAccount(id);
  await audit(req, 'user.delete', 'User', id, { name: before.name, email: before.email, role: before.role }, null);
  res.json({ ok: true });
});

// ───────── Reports: delete, trash, restore ─────────
adminRouter.delete('/reports/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const report = await prisma.report.findUnique({ where: { id }, select: { reference: true } });
  if (!report) throw HttpError.notFound();
  await softDeleteReport(id, 'ADMIN');
  await audit(req, 'report.deleted', 'Report', id, null, { reference: report.reference, by: 'ADMIN' });
  res.json({ ok: true });
});

/** Deleted reports, newest deletion first: restore them, or delete them for good. */
adminRouter.get('/trash', async (_req, res) => {
  const rows = await prisma.report.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: 'desc' },
    take: 500,
    select: {
      id: true, reference: true, status: true, summary: true, description: true, createdAt: true, deletedAt: true, deletedBy: true,
      category: { select: { nameAr: true, nameEn: true, color: true } }, area: { select: { name: true } }, author: { select: { name: true } },
      images: { take: 1, orderBy: { sortOrder: 'asc' }, select: { thumbPath: true } },
    },
  });
  res.json({
    reports: rows.map(({ images, description, ...r }) => ({
      ...r, summary: r.summary ?? description.slice(0, 160), thumbUrl: images[0] ? `/uploads/${images[0].thumbPath}` : null,
    })),
  });
});

adminRouter.post('/trash/:id/restore', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const report = await trashedReport(id);
  if (!report) throw HttpError.notFound();
  await restoreReport(id);
  await audit(req, 'report.restored', 'Report', id, null, { reference: report.reference });
  res.json({ ok: true });
});

adminRouter.delete('/trash/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const report = await trashedReport(id);
  if (!report) throw HttpError.notFound();
  await purgeReport(id);
  await audit(req, 'report.purged', 'Report', id, { reference: report.reference }, null);
  res.json({ ok: true });
});

// ───────── Organizations (page 35) ─────────
adminRouter.get('/organizations', async (_req, res) => {
  const orgs = await prisma.organization.findMany({
    orderBy: { name: 'asc' },
    include: {
      _count: { select: { areas: true } },
      members: { where: { status: 'ACTIVE' }, select: { role: true, user: { select: { name: true } } } },
    },
  });
  const open = await prisma.report.groupBy({ by: ['areaId'], where: { status: { in: ['NEW', 'UNDER_REVIEW'] }, areaId: { not: null } }, _count: true });
  const areas = await prisma.area.findMany({ select: { id: true, organizationId: true } });
  const openByOrg = new Map<number, number>();
  for (const o of open) {
    const orgId = areas.find((a) => a.id === o.areaId)?.organizationId;
    if (orgId) openByOrg.set(orgId, (openByOrg.get(orgId) ?? 0) + o._count);
  }
  res.json({
    organizations: orgs.map(({ _count, members, ...o }) => ({
      ...o,
      areasCount: _count.areas,
      membersCount: members.length,
      admins: members.filter((m) => m.role === 'ORG_ADMIN').map((m) => m.user.name),
      openReports: openByOrg.get(o.id) ?? 0,
    })),
  });
});

function slugify(name: string) {
  const latin = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${latin.length >= 3 ? latin.slice(0, 40) : 'org'}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Create an organization, optionally inviting its first admin (added at once if they have an account). */
adminRouter.post('/organizations', async (req, res) => {
  const input = organizationSchema.extend({ adminEmail: inviteSchema.shape.email.optional().or(z.literal('')) }).parse(req.body);
  const { adminEmail, ...data } = input;
  const org = await prisma.organization.create({ data: { ...data, slug: slugify(data.name) } });
  await audit(req, 'organization.create', 'Organization', org.id, null, data);

  let firstAdmin: 'added' | 'invited' | null = null;
  if (adminEmail) {
    const user = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (user) {
      await prisma.organizationMember.create({ data: { organizationId: org.id, userId: user.id, role: 'ORG_ADMIN' } });
      await notify(user.id, 'org.added', { organizationId: org.id, organization: org.name, role: 'ORG_ADMIN' });
      firstAdmin = 'added';
    } else {
      const { token, tokenHash } = createOneTimeToken();
      await prisma.organizationInvitation.create({
        data: { organizationId: org.id, email: adminEmail, role: 'ORG_ADMIN', tokenHash, invitedById: req.user!.id, expiresAt: new Date(Date.now() + 7 * 86_400_000) },
      });
      await sendMail({ to: adminEmail, subject: `دعوة لإدارة ${org.name} في بلّغ`, text: `أُنشئ حساب منظمتك «${org.name}» على بلّغ. افتح الرابط لقبول الدعوة.`, link: `${config.WEB_ORIGIN}/invite?token=${token}` });
      firstAdmin = 'invited';
    }
  }
  res.status(201).json({ organization: org, firstAdmin });
});

adminRouter.patch('/organizations/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = organizationSchema.partial().extend({ status: z.enum(['ACTIVE', 'SUSPENDED']).optional(), type: z.enum(ORG_TYPES).optional() }).parse(req.body);
  const before = await prisma.organization.findUnique({ where: { id } });
  if (!before) throw HttpError.notFound();
  const org = await prisma.organization.update({ where: { id }, data: input });
  await audit(req, input.status && input.status !== before.status ? `organization.${input.status === 'ACTIVE' ? 'activate' : 'suspend'}` : 'organization.update', 'Organization', id, before, org);
  res.json({ organization: org });
});

// ───────── Categories (page 36) ─────────
adminRouter.get('/categories', async (_req, res) => {
  const [categories, counts] = await Promise.all([
    prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
    prisma.report.groupBy({ by: ['categoryId'], _count: true }),
  ]);
  res.json({ categories: categories.map((c) => ({ ...c, reportsCount: counts.find((x) => x.categoryId === c.id)?._count ?? 0 })) });
});

adminRouter.post('/categories', async (req, res) => {
  const input = categorySchema.parse(req.body);
  if (await prisma.category.findUnique({ where: { code: input.code } })) throw HttpError.conflict('admin.codeTaken');
  const category = await prisma.category.create({ data: input });
  await audit(req, 'category.create', 'Category', category.id, null, input);
  res.status(201).json({ category });
});

/** The code is fixed once created: Gemini answers with codes, and stored analyses refer to them. */
adminRouter.patch('/categories/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = categorySchema.omit({ code: true }).partial().parse(req.body);
  const before = await prisma.category.findUnique({ where: { id } });
  if (!before) throw HttpError.notFound();
  if (before.code === 'OTHER' && input.isActive === false) throw HttpError.conflict('admin.otherRequired');
  const category = await prisma.category.update({ where: { id }, data: input });
  const recomputed = input.severityWeight !== undefined && input.severityWeight !== before.severityWeight ? await recomputeOpen({ categoryId: id }) : 0;
  await audit(req, 'category.update', 'Category', id, before, category);
  res.json({ category, reportsRecomputed: recomputed });
});

// ───────── Audit log (page 38) ─────────
adminRouter.get('/audit', async (req, res) => {
  const q = z.object({
    action: z.string().max(60).optional(),
    entityType: z.string().max(40).optional(),
    entityId: z.coerce.number().int().optional(),
    userId: z.coerce.number().int().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page,
  }).parse(req.query);
  const where: Prisma.AuditLogWhereInput = {
    ...(q.action ? { action: { startsWith: q.action } } : {}),
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.entityId ? { entityId: q.entityId } : {}),
    ...(q.userId ? { userId: q.userId } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
  };
  const [total, rows, actions] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: (q.page - 1) * 30, take: 30, include: { user: { select: { id: true, name: true } } } }),
    prisma.auditLog.groupBy({ by: ['action'], _count: true, orderBy: { action: 'asc' } }),
  ]);
  res.json({ entries: rows, total, page: q.page, pageSize: 30, actions: actions.map((a) => a.action) });
});

// ───────── Settings (page 39) ─────────
const weight = z.number().min(0).max(100);
const settingsSchema = z.object({
  'duplicates.radiusMeters': z.number().int().min(20).max(1000),
  'duplicates.windowDays': z.number().int().min(1).max(90),
  'duplicates.threshold': z.number().min(0.3).max(0.99),
  'duplicates.weights': z.object({ distance: weight, time: weight, category: weight, text: weight, image: weight })
    .refine((w) => Object.values(w).some((x) => x > 0), 'validation.weightsZero'),
  'priority.weights': z.object({ severity: weight, category: weight, confirmations: weight, recency: weight, location: weight })
    .refine((w) => Object.values(w).some((x) => x > 0), 'validation.weightsZero'),
  'priority.recencyDays': z.number().int().min(1).max(365),
  'privacy.publicRoundingMeters': z.number().int().min(50).max(1000),
  'privacy.campRoundingMeters': z.number().int().min(50).max(2000),
  'privacy.publicDelayMinutes': z.number().int().min(0).max(1440),
  'reports.maxPerHour': z.number().int().min(1).max(100),
  'reports.allowGuests': z.boolean(),
  'ai.minConfidence': z.number().min(0).max(1),
  'experiments.requestsPerMinute': z.number().int().min(1).max(1000),
}) satisfies z.ZodType<typeof DEFAULT_SETTINGS>;

adminRouter.get('/settings', async (_req, res) => {
  res.json({
    settings: await getSettings(),
    defaults: DEFAULT_SETTINGS,
    // From the server environment, shown read-only.
    environment: { aiMode: config.AI_MODE === 'live' && config.GEMINI_API_KEY ? 'live' : 'mock', geminiModel: config.GEMINI_MODEL },
  });
});

adminRouter.put('/settings', async (req, res) => {
  const input = settingsSchema.partial().parse(req.body);
  const before = await getSettings();
  const changed = (Object.keys(input) as SettingKey[]).filter((k) => JSON.stringify(input[k]) !== JSON.stringify(before[k]));
  for (const key of changed) await setSetting(key, input[key] as never);
  clearSettingsCache();
  const recomputed = changed.some((k) => k.startsWith('priority.')) ? await recomputeOpen() : 0;
  if (changed.length) {
    await audit(req, 'settings.update', 'Setting', null,
      Object.fromEntries(changed.map((k) => [k, before[k]])), Object.fromEntries(changed.map((k) => [k, input[k]])));
  }
  res.json({ settings: await getSettings(), changed, reportsRecomputed: recomputed });
});

// ───────── Contact messages (from the public contact page) ─────────
adminRouter.get('/messages', async (req, res) => {
  const q = z.object({ page, unread: z.coerce.boolean().optional() }).parse(req.query);
  const where = q.unread ? { readAt: null } : {};
  const [total, messages, unread] = await Promise.all([
    prisma.contactMessage.count({ where }),
    prisma.contactMessage.findMany({ where, orderBy: { id: 'desc' }, skip: (q.page - 1) * 20, take: 20 }),
    prisma.contactMessage.count({ where: { readAt: null } }),
  ]);
  res.json({ messages, total, unread, page: q.page, pageSize: 20 });
});

adminRouter.post('/messages/:id/read', async (req, res) => {
  await prisma.contactMessage.updateMany({ where: { id: idParam.parse(req.params.id), readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});

// ───────── Analytics & export (page 40) ─────────
const scopeQuery = z.object({ orgId: z.coerce.number().int().positive().optional() });
const orgScope = (orgId?: number): Prisma.ReportWhereInput => (orgId ? { area: { organizationId: orgId } } : {});

// Weekly AI briefing for the whole platform (organizationId null).
adminRouter.get('/briefing', async (_req, res) => {
  res.json({ briefing: await latestBriefing(null) });
});

adminRouter.post('/briefing', async (req, res) => {
  res.status(201).json({ briefing: await createBriefing(null, {}, 'المنصة كاملة (كل المنظمات)', req.user!.id) });
});

adminRouter.get('/analytics', async (req, res) => {
  const q = rangeQuery.parse(req.query);
  const { orgId } = scopeQuery.parse(req.query);
  res.json(await analytics(orgScope(orgId), parseRange(q.from, q.to), { ai: true, reviewers: true }));
});

adminRouter.get('/export.csv', async (req, res) => {
  const q = rangeQuery.parse(req.query);
  const { orgId } = scopeQuery.parse(req.query);
  const range = parseRange(q.from, q.to);
  const { csv, count } = await reportsCsv(orgScope(orgId), range);
  await audit(req, 'export.csv', 'Report', null, null, { orgId: orgId ?? null, from: range.from, to: range.to, rows: count });

adminRouter.get('/export.xlsx', async (req, res) => {
  const q = rangeQuery.parse(req.query);
  const { orgId } = scopeQuery.parse(req.query);
  const range = parseRange(q.from, q.to);
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }) : null;
  if (orgId && !org) throw HttpError.notFound();
  const { buffer, rows } = await reportWorkbook(orgScope(orgId), range, org?.name ?? 'منصة بلّغ (كل الجهات)');
  await audit(req, 'export.xlsx', 'Report', null, null, { orgId: orgId ?? null, from: range.from, to: range.to, rows });
  sendXlsx(res, `balligh-reports-${range.from.toISOString().slice(0, 10)}_${range.to.toISOString().slice(0, 10)}.xlsx`, buffer);
});
  sendCsv(res, `balligh-reports-${range.from.toISOString().slice(0, 10)}_${range.to.toISOString().slice(0, 10)}.csv`, csv);
});
