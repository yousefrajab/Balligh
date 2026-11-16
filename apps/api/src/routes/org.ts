import { areaSchema, inviteSchema, ORG_ROLES, organizationSchema } from '@balligh/shared';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { audit } from '../lib/audit.ts';
import { createOneTimeToken, requireAuth } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { sendMail } from '../lib/mailer.ts';
import { analytics, parseRange, rangeQuery, reportsCsv } from '../services/analytics.ts';
import { boxOf, checkPolygon, reassignReports } from '../services/areas.ts';
import { createBriefing, latestBriefing } from '../services/briefing.ts';
import { notify } from '../services/notifications.ts';
import { recomputePriority } from '../services/reports.ts';
import { reportWorkbook, sendXlsx } from '../services/reportWorkbook.ts';

/**
 * Organization admin workspace (SPEC pages 29–31): dashboard, members and invitations, areas.
 * Open to the organization's ORG_ADMIN members and to system admins.
 */
export const orgRouter = Router({ mergeParams: true });
orgRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive();
const INVITE_DAYS = 7;

function requireOrgAdmin(req: Request, _res: Response, next: NextFunction) {
  const orgId = Number(req.params.orgId);
  const user = req.user!;
  const ok = user.role === 'ADMIN' || user.memberships.some((m) => m.organizationId === orgId && m.role === 'ORG_ADMIN');
  next(ok ? undefined : HttpError.forbidden());
}
orgRouter.use(requireOrgAdmin);

const orgId = (req: Request) => idParam.parse(req.params.orgId);
const orgReports = (id: number): Prisma.ReportWhereInput => ({ area: { organizationId: id } });

// ───────── Dashboard (page 29) ─────────
orgRouter.get('/', async (req, res) => {
  const id = orgId(req);
  const org = await prisma.organization.findUnique({ where: { id } });
  if (!org) throw HttpError.notFound();
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [byStatus, urgent, members, areas, invitations, activity, reviewed, byCategory] = await Promise.all([
    prisma.report.groupBy({ by: ['status'], where: orgReports(id), _count: true }),
    prisma.report.count({ where: { ...orgReports(id), status: { in: ['NEW', 'UNDER_REVIEW'] }, priorityLevel: { in: ['HIGH', 'URGENT'] } } }),
    prisma.organizationMember.findMany({ where: { organizationId: id }, include: { user: { select: { id: true, name: true } } } }),
    prisma.area.findMany({ where: { organizationId: id }, select: { id: true, name: true, type: true, _count: { select: { reports: true } } }, orderBy: { name: 'asc' } }),
    prisma.organizationInvitation.count({ where: { organizationId: id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.reportStatusHistory.groupBy({
      by: ['userId'],
      where: { createdAt: { gte: since }, fromStatus: { not: null }, report: orgReports(id) },
      _count: true,
    }),
    prisma.report.findMany({ where: { ...orgReports(id), reviewedAt: { not: null }, createdAt: { gte: since } }, select: { createdAt: true, reviewedAt: true } }),
    prisma.report.groupBy({ by: ['categoryId'], where: { ...orgReports(id), status: { in: ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'] } }, _count: true }),
  ]);
  const categories = await prisma.category.findMany({ where: { id: { in: byCategory.map((c) => c.categoryId).filter((x): x is number => x !== null) } } });
  const hours = reviewed.map((r) => (r.reviewedAt!.getTime() - r.createdAt.getTime()) / 3_600_000);
  const actions = new Map(activity.map((a) => [a.userId, a._count]));
  res.json({
    organization: org,
    countsByStatus: Object.fromEntries(byStatus.map((c) => [c.status, c._count])),
    urgentOpen: urgent,
    pendingInvitations: invitations,
    avgHoursToReview: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    areas: areas.map(({ _count, ...a }) => ({ ...a, reportsCount: _count.reports })),
    openByCategory: byCategory
      .map((c) => ({ category: categories.find((x) => x.id === c.categoryId) ?? null, count: c._count }))
      .sort((a, b) => b.count - a.count),
    team: members
      .filter((m) => m.status === 'ACTIVE')
      .map((m) => ({ userId: m.user.id, name: m.user.name, role: m.role, actions30d: actions.get(m.user.id) ?? 0 }))
      .sort((a, b) => b.actions30d - a.actions30d),
  });
});

// Organization admins edit their profile; status and visibility changes stay with system admins.
orgRouter.patch('/', async (req, res) => {
  const id = orgId(req);
  const input = organizationSchema.omit({ isPublic: true }).partial().parse(req.body);
  const before = await prisma.organization.findUniqueOrThrow({ where: { id } });
  const org = await prisma.organization.update({ where: { id }, data: input });
  await audit(req, 'organization.update', 'Organization', id, before, org);
  res.json({ organization: org });
});

// ───────── Members & invitations (page 30) ─────────
orgRouter.get('/members', async (req, res) => {
  const id = orgId(req);
  const [members, invitations] = await Promise.all([
    prisma.organizationMember.findMany({
      where: { organizationId: id },
      include: { user: { select: { id: true, name: true, email: true, phone: true, lastLoginAt: true, status: true } } },
      orderBy: [{ role: 'desc' }, { createdAt: 'asc' }],
    }),
    prisma.organizationInvitation.findMany({
      where: { organizationId: id, acceptedAt: null, revokedAt: null },
      include: { invitedBy: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  res.json({
    members: members.map((m) => ({ id: m.id, role: m.role, status: m.status, joinedAt: m.createdAt, user: m.user, isMe: m.userId === req.user!.id })),
    invitations: invitations.map(({ tokenHash: _t, invitedBy, ...i }) => ({ ...i, invitedBy: invitedBy?.name ?? null, expired: i.expiresAt < new Date() })),
  });
});

/**
 * Invite by email. Someone who already has an account is added at once (and notified);
 * otherwise an invitation link is emailed, valid for a week. Clicking it proves they own the address.
 */
orgRouter.post('/invitations', async (req, res) => {
  const id = orgId(req);
  const { email, role } = inviteSchema.parse(req.body);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id } });
  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: id, userId: existing.id } } });
    if (member) throw HttpError.conflict('org.alreadyMember');
    if (existing.status !== 'ACTIVE') throw HttpError.conflict('org.userSuspended');
    const created = await prisma.organizationMember.create({ data: { organizationId: id, userId: existing.id, role } });
    await audit(req, 'member.add', 'Organization', id, null, { userId: existing.id, role });
    await notify(existing.id, 'org.added', { organizationId: id, organization: org.name, role });
    res.status(201).json({ added: true, memberId: created.id });
    return;
  }

  // A fresh invitation replaces any earlier open one for the same address.
  await prisma.organizationInvitation.updateMany({ where: { organizationId: id, email, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  const { token, tokenHash } = createOneTimeToken();
  const invitation = await prisma.organizationInvitation.create({
    data: { organizationId: id, email, role, tokenHash, invitedById: req.user!.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) },
  });
  await sendMail({
    to: email,
    subject: `دعوة للانضمام إلى ${org.name} في بلّغ`,
    text: `دعاك ${req.user!.name} للانضمام إلى «${org.name}» على منصة بلّغ. افتح الرابط خلال ${INVITE_DAYS} أيام لقبول الدعوة.`,
    link: `${config.WEB_ORIGIN}/invite?token=${token}`,
  });
  await audit(req, 'member.invite', 'Organization', id, null, { email, role });
  res.status(201).json({ added: false, invitationId: invitation.id });
});

orgRouter.delete('/invitations/:invitationId', async (req, res) => {
  const id = orgId(req);
  const r = await prisma.organizationInvitation.updateMany({
    where: { id: idParam.parse(req.params.invitationId), organizationId: id, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!r.count) throw HttpError.notFound();
  await audit(req, 'member.inviteRevoke', 'Organization', id, null, { invitationId: Number(req.params.invitationId) });
  res.status(204).end();
});

/** An organization must always keep at least one active admin, and nobody changes their own access here. */
async function guardMemberChange(req: Request, memberId: number, change: { role?: string; status?: string; remove?: boolean }) {
  const id = orgId(req);
  const member = await prisma.organizationMember.findFirst({ where: { id: memberId, organizationId: id } });
  if (!member) throw HttpError.notFound();
  if (member.userId === req.user!.id) throw HttpError.conflict('org.notYourself');
  const losesAdmin = member.role === 'ORG_ADMIN' && member.status === 'ACTIVE' &&
    (change.remove || change.status === 'SUSPENDED' || (change.role && change.role !== 'ORG_ADMIN'));
  if (losesAdmin) {
    const admins = await prisma.organizationMember.count({ where: { organizationId: id, role: 'ORG_ADMIN', status: 'ACTIVE' } });
    if (admins <= 1) throw HttpError.conflict('org.lastAdmin');
  }
  return member;
}

orgRouter.patch('/members/:memberId', async (req, res) => {
  const memberId = idParam.parse(req.params.memberId);
  const input = z.object({ role: z.enum(ORG_ROLES).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() }).parse(req.body);
  const before = await guardMemberChange(req, memberId, input);
  const after = await prisma.organizationMember.update({ where: { id: memberId }, data: input });
  await audit(req, 'member.update', 'OrganizationMember', memberId, { role: before.role, status: before.status }, { role: after.role, status: after.status });
  res.json({ member: after });
});

orgRouter.delete('/members/:memberId', async (req, res) => {
  const memberId = idParam.parse(req.params.memberId);
  const member = await guardMemberChange(req, memberId, { remove: true });
  await prisma.organizationMember.delete({ where: { id: memberId } });
  await audit(req, 'member.remove', 'OrganizationMember', memberId, { userId: member.userId, role: member.role }, null);
  res.status(204).end();
});

// ───────── Areas (page 31) ─────────
orgRouter.get('/areas', async (req, res) => {
  const id = orgId(req);
  const areas = await prisma.area.findMany({
    where: { organizationId: id },
    include: { _count: { select: { reports: true } } },
    orderBy: { name: 'asc' },
  });
  // Other organizations' areas, outline only, so overlaps are visible while drawing.
  const others = await prisma.area.findMany({
    where: { OR: [{ organizationId: { not: id } }, { organizationId: null }] },
    select: { id: true, name: true, polygon: true, organization: { select: { name: true } } },
  });
  res.json({
    areas: areas.map(({ _count, minLat: _minLat, maxLat: _maxLat, minLng: _minLng, maxLng: _maxLng, ...a }) => ({ ...a, reportsCount: _count.reports })),
    others,
  });
});

async function loadArea(req: Request) {
  const area = await prisma.area.findFirst({ where: { id: idParam.parse(req.params.areaId), organizationId: orgId(req) } });
  if (!area) throw HttpError.notFound();
  return area;
}

orgRouter.post('/areas', async (req, res) => {
  const id = orgId(req);
  const input = areaSchema.parse(req.body);
  const box = checkPolygon(input.polygon);
  const area = await prisma.area.create({
    data: { name: input.name, type: input.type, polygon: input.polygon, ...box, organizationId: id },
  });
  const moved = await reassignReports([box]);
  await audit(req, 'area.create', 'Area', area.id, null, { name: area.name, type: area.type, organizationId: id });
  res.status(201).json({ area, reportsReassigned: moved });
});

orgRouter.patch('/areas/:areaId', async (req, res) => {
  const before = await loadArea(req);
  const input = areaSchema.partial().parse(req.body);
  // Only system admins may hand an area to another organization (or leave it unassigned).
  if (input.organizationId !== undefined && req.user!.role !== 'ADMIN') throw HttpError.forbidden();
  const box = input.polygon ? checkPolygon(input.polygon) : null;
  const area = await prisma.area.update({
    where: { id: before.id },
    data: {
      ...(input.name ? { name: input.name } : {}),
      ...(input.type ? { type: input.type } : {}),
      ...(input.polygon && box ? { polygon: input.polygon, ...box } : {}),
      ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
    },
  });
  // A new type changes the location weight of every report in it, even if nothing moves.
  const moved = await reassignReports(box ? [boxOf(before), box] : []);
  if (input.type && input.type !== before.type) {
    const inside = await prisma.report.findMany({ where: { areaId: area.id }, select: { id: true } });
    for (const r of inside) await recomputePriority(r.id);
  }
  await audit(req, 'area.update', 'Area', area.id, { name: before.name, type: before.type, organizationId: before.organizationId }, { name: area.name, type: area.type, organizationId: area.organizationId, reshaped: !!box });
  res.json({ area, reportsReassigned: moved });
});

orgRouter.delete('/areas/:areaId', async (req, res) => {
  const area = await loadArea(req);
  await prisma.area.delete({ where: { id: area.id } }); // reports keep existing; their areaId becomes null
  const moved = await reassignReports([boxOf(area)]);
  await audit(req, 'area.delete', 'Area', area.id, { name: area.name, type: area.type }, null);
  res.json({ reportsReassigned: moved });
});

// ───────── Weekly AI briefing ─────────
orgRouter.get('/briefing', async (req, res) => {
  res.json({ briefing: await latestBriefing(orgId(req)) });
});

orgRouter.post('/briefing', async (req, res) => {
  const id = orgId(req);
  const org = await prisma.organization.findUnique({ where: { id }, select: { name: true } });
  if (!org) throw HttpError.notFound();
  res.status(201).json({ briefing: await createBriefing(id, orgReports(id), org.name, req.user!.id) });
});

// ───────── Reports & export (page 32) ─────────
orgRouter.get('/analytics', async (req, res) => {
  const q = rangeQuery.parse(req.query);
  res.json(await analytics(orgReports(orgId(req)), parseRange(q.from, q.to), { ai: true, reviewers: true }));
});

orgRouter.get('/export.csv', async (req, res) => {
  const id = orgId(req);
  const q = rangeQuery.parse(req.query);
  const range = parseRange(q.from, q.to);
  const { csv, count } = await reportsCsv(orgReports(id), range);
  await audit(req, 'export.csv', 'Organization', id, null, { from: range.from, to: range.to, rows: count });
  sendCsv(res, `balligh-org-${id}-${range.from.toISOString().slice(0, 10)}_${range.to.toISOString().slice(0, 10)}.csv`, csv);
});

/** The illustrated Excel report: summary, charts, tables and every report (no reporter identity). */
orgRouter.get('/export.xlsx', async (req, res) => {
  const id = orgId(req);
  const q = rangeQuery.parse(req.query);
  const range = parseRange(q.from, q.to);
  const org = await prisma.organization.findUnique({ where: { id }, select: { name: true } });
  if (!org) throw HttpError.notFound();
  const { buffer, rows } = await reportWorkbook(orgReports(id), range, org.name);
  await audit(req, 'export.xlsx', 'Organization', id, null, { from: range.from, to: range.to, rows });
  sendXlsx(res, `balligh-org-${id}-${range.from.toISOString().slice(0, 10)}_${range.to.toISOString().slice(0, 10)}.xlsx`, buffer);
});

export function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}
