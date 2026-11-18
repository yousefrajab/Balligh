import sharp from 'sharp';
import request from 'supertest';
import type { Express } from 'express';
import { DEV_PASSWORD } from '../prisma/seed.ts';

export function cookieOf(res: request.Response) {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith('balligh_session='))?.split(';')[0] ?? '';
}

export async function loginAs(app: Express, email: string, password = DEV_PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return cookieOf(res);
}

/** A JPEG with camera GPS coordinates in its EXIF, to prove they are stripped on upload. */
export async function photoWithGps(seed = 0) {
  const pixels = Buffer.alloc(320 * 240 * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7 + seed * 31 + (i % 320)) % 256;
  return sharp(pixels, { raw: { width: 320, height: 240, channels: 3 } })
    .jpeg()
    .withExif({ IFD0: { Make: 'TestCam', Model: 'Phone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '31/1 31/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '34/1 27/1 0/1' } })
    .toBuffer();
}

/**
 * A reviewer of the relief organization (Mawasi), created on demand: the seed has none, and since
 * system admins only oversee, someone from the responsible team must act on Mawasi's reports.
 */
export async function reliefReviewer(app: Express) {
  const { prisma } = await import('../src/db.ts');
  const { hashPassword } = await import('../src/lib/auth.ts');
  const email = 'relief.reviewer@balligh.test';
  const org = await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-relief' } });
  const user = await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: 'مراجع الإغاثة', passwordHash: await hashPassword(DEV_PASSWORD), emailVerifiedAt: new Date() } });
  await prisma.organizationMember.upsert({ where: { organizationId_userId: { organizationId: org.id, userId: user.id } }, update: {}, create: { organizationId: org.id, userId: user.id, role: 'REVIEWER' } });
  return loginAs(app, email);
}
