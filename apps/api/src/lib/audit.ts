import type { Request } from 'express';
import { prisma } from '../db.ts';
import type { Prisma } from '../generated/prisma/client.ts';

/** Records who did what (admin and reviewer actions, sign-ins). Failures never break the request. */
export async function audit(
  req: Request,
  action: string,
  entityType: string,
  entityId?: number | null,
  before?: unknown,
  after?: unknown,
) {
  try {
    await prisma.auditLog.create({
      data: {
        userId: req.user?.id ?? null,
        action,
        entityType,
        entityId: entityId ?? null,
        before: (before ?? undefined) as Prisma.InputJsonValue | undefined,
        after: (after ?? undefined) as Prisma.InputJsonValue | undefined,
        ip: req.ip?.slice(0, 45) ?? null,
      },
    });
  } catch (err) {
    console.error('audit log failed', err);
  }
}
