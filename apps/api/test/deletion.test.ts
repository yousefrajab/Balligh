/**
 * Deleting: a reporter removes a report (kept in the admin trash, restorable), the admin restores or
 * purges it, and the admin deletes accounts (their reports stay, anonymous).
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { cookieOf, loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
const BUREIJ = { latitude: 31.4502, longitude: 34.4101 };

async function sendReport(cookie: string, seed: number) {
  const res = await request(app).post('/api/v1/reports').set('Cookie', cookie)
    .field('description', 'نفايات متراكمة قرب المدرسة منذ أسبوع').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
    .attach('images', await photoWithGps(seed), { filename: 'p.jpg', contentType: 'image/jpeg' });
  expect(res.status).toBe(201);
  return res.body.report as { id: number; reference: string };
}

describe('deleting a report', () => {
  it('the reporter deletes it: gone from their list, the queue and the map, kept in the admin trash', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const admin = await loginAs(app, 'admin@balligh.test');
    const r = await sendReport(citizen, 81);
    // Published first, so it is on the public map.
    for (const status of ['UNDER_REVIEW', 'VERIFIED']) await request(app).post(`/api/v1/review/reports/${r.id}/status`).set('Cookie', reviewer).send({ status });
    expect((await request(app).get('/api/v1/public/reports')).body.reports.some((x: { reference: string }) => x.reference === r.reference)).toBe(true);

    // Nobody else can delete it.
    expect((await request(app).delete(`/api/v1/reports/${r.id}`).set('Cookie', reviewer)).status).toBe(404);
    expect((await request(app).delete(`/api/v1/reports/${r.id}`).set('Cookie', citizen)).status).toBe(200);

    const mine = await request(app).get('/api/v1/reports/mine').set('Cookie', citizen);
    expect(mine.body.reports.some((x: { id: number }) => x.id === r.id)).toBe(false);
    expect((await request(app).get(`/api/v1/reports/${r.id}`).set('Cookie', citizen)).status).toBe(404);
    expect((await request(app).get('/api/v1/public/reports')).body.reports.some((x: { reference: string }) => x.reference === r.reference)).toBe(false);
    expect((await request(app).get(`/api/v1/public/reports/${r.reference}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/review/reports/${r.id}`).set('Cookie', reviewer)).status).toBe(404);

    // Still stored: the admin sees it in the trash, marked as removed by its author.
    const trash = await request(app).get('/api/v1/admin/trash').set('Cookie', admin);
    expect(trash.body.reports.find((x: { id: number }) => x.id === r.id)).toMatchObject({ reference: r.reference, deletedBy: 'AUTHOR' });
    expect((await request(app).get('/api/v1/admin/trash').set('Cookie', citizen)).status).toBe(403);

    // Restore: it is back for its author.
    expect((await request(app).post(`/api/v1/admin/trash/${r.id}/restore`).set('Cookie', admin)).status).toBe(200);
    expect((await request(app).get(`/api/v1/reports/${r.id}`).set('Cookie', citizen)).status).toBe(200);
  });

  it('the admin deletes a report, then removes it for good (with its photo files)', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const admin = await loginAs(app, 'admin@balligh.test');
    const r = await sendReport(citizen, 82);
    // Purging needs the trash first.
    expect((await request(app).delete(`/api/v1/admin/trash/${r.id}`).set('Cookie', admin)).status).toBe(404);
    expect((await request(app).delete(`/api/v1/admin/reports/${r.id}`).set('Cookie', admin)).status).toBe(200);
    expect((await request(app).get('/api/v1/admin/trash').set('Cookie', admin)).body.reports[0]).toMatchObject({ id: r.id, deletedBy: 'ADMIN' });
    expect((await request(app).delete(`/api/v1/admin/trash/${r.id}`).set('Cookie', admin)).status).toBe(200);
    expect(await prisma.report.findFirst({ where: { id: r.id, deletedAt: { not: null } } })).toBeNull();
    expect(await prisma.reportImage.count({ where: { reportId: r.id } })).toBe(0);
  });
});

describe('the admin deletes an account', () => {
  it('removes the person, keeps their reports anonymously, and refuses unsafe cases', async () => {
    const admin = await loginAs(app, 'admin@balligh.test');
    const reg = await request(app).post('/api/v1/auth/register').send({ name: 'سيُحذف', email: 'to.delete@balligh.test', password: 'ToDelete123', phone: '' });
    const r = await sendReport(cookieOf(reg), 83);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'to.delete@balligh.test' } });

    expect((await request(app).delete(`/api/v1/admin/users/${user.id}`).set('Cookie', await loginAs(app, 'citizen@balligh.test'))).status).toBe(403);
    expect((await request(app).delete(`/api/v1/admin/users/${user.id}`).set('Cookie', admin)).status).toBe(200);
    expect(await prisma.user.findUnique({ where: { email: 'to.delete@balligh.test' } })).toBeNull();
    expect(await prisma.report.findUnique({ where: { id: r.id }, select: { authorId: true } })).toEqual({ authorId: null });
    // Their old session is dead.
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookieOf(reg))).body.user).toBeNull();

    const self = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@balligh.test' } });
    expect((await request(app).delete(`/api/v1/admin/users/${self.id}`).set('Cookie', admin)).body.error).toBe('admin.notYourself');
    const orgAdmin = await prisma.user.findUniqueOrThrow({ where: { email: 'org@balligh.test' } });
    expect((await request(app).delete(`/api/v1/admin/users/${orgAdmin.id}`).set('Cookie', admin)).body.error).toBe('auth.lastOrgAdmin');
  });
});

describe('links in emails follow the device', () => {
  it('a sign-up from a phone on the local network gets a link that opens on that phone; a forged address never does', async () => {
    const { outbox } = await import('../src/lib/mailer.ts');
    const phone = 'https://192.168.1.34:5174';
    const res = await request(app).post('/api/v1/auth/register')
      .set('Origin', phone).set('X-Forwarded-Host', '192.168.1.34:5174') // as the dev proxy passes it on
      .send({ name: 'من الجوال', email: 'from.phone@balligh.test', password: 'FromPhone123', phone: '' });
    expect(res.status).toBe(201);
    expect(outbox.findLast((m) => m.to === 'from.phone@balligh.test')?.link).toMatch(/^https:\/\/192\.168\.1\.34:5174\/verify-email\?token=/);

    // A request claiming another site's address (if it got past the same-site check) still gets the real address.
    const { linkOrigin } = await import('../src/lib/origin.ts');
    const fake = (origin: string) => ({ get: (h: string) => (h === 'origin' ? origin : undefined) }) as never;
    expect(linkOrigin(fake('https://evil.example'))).toBe('http://localhost:5173');
    expect(linkOrigin(fake('https://192.168.1.34:5174'))).toBe('https://192.168.1.34:5174');
  });
});
