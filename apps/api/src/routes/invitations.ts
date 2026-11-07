import { tokenSchema } from '@balligh/shared';
import { Router } from 'express';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import { requireAuth, sha256 } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';

/** Accepting an organization invitation from the emailed link (page /invite). */
export const invitationsRouter = Router();

async function findOpen(token: string) {
  const inv = await prisma.organizationInvitation.findUnique({ where: { tokenHash: sha256(token) }, include: { organization: true } });
  if (!inv || inv.revokedAt || inv.organization.status !== 'ACTIVE') throw HttpError.notFound('invitations.invalid');
  if (inv.acceptedAt) throw HttpError.conflict('invitations.used');
  if (inv.expiresAt < new Date()) throw HttpError.conflict('invitations.expired');
  return inv;
}

/** What the invitation is for (shown before signing in). The address is partly hidden. */
invitationsRouter.get('/:token', async (req, res) => {
  const inv = await findOpen(tokenSchema.parse({ token: req.params.token }).token);
  const [name, domain] = inv.email.split('@');
  res.json({
    organization: { name: inv.organization.name, type: inv.organization.type },
    role: inv.role,
    emailHint: `${name.slice(0, 2)}${'•'.repeat(Math.max(1, name.length - 2))}@${domain}`,
    hasAccount: !!(await prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } })),
  });
});

invitationsRouter.post('/:token/accept', requireAuth, async (req, res) => {
  const inv = await findOpen(tokenSchema.parse({ token: req.params.token }).token);
  const user = req.user!;
  if (user.email.toLowerCase() !== inv.email.toLowerCase()) throw HttpError.forbidden('invitations.wrongAccount');
  await prisma.$transaction([
    prisma.organizationMember.upsert({
      where: { organizationId_userId: { organizationId: inv.organizationId, userId: user.id } },
      update: { role: inv.role, status: 'ACTIVE' },
      create: { organizationId: inv.organizationId, userId: user.id, role: inv.role },
    }),
    prisma.organizationInvitation.update({ where: { id: inv.id }, data: { acceptedAt: new Date() } }),
    // The link reached this inbox, so the address is confirmed.
    prisma.user.updateMany({ where: { id: user.id, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } }),
  ]);
  await audit(req, 'member.join', 'Organization', inv.organizationId, null, { userId: user.id, role: inv.role });
  res.json({ organizationId: inv.organizationId, organization: inv.organization.name, role: inv.role });
});
