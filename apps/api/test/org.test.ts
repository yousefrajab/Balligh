import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { areaKm2, selfIntersects } from '../src/services/areas.ts';
import { cookieOf, loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let orgAdmin = '';
let reviewer = '';
let citizen = '';
let admin = '';
let orgId = 0;
let reliefId = 0;

const square = (lat: number, lng: number, d: number) => ({
  type: 'Polygon' as const,
  coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]],
});

beforeAll(async () => {
  orgAdmin = await loginAs(app, 'org@balligh.test');
  reviewer = await loginAs(app, 'reviewer@balligh.test');
  citizen = await loginAs(app, 'citizen@balligh.test');
  admin = await loginAs(app, 'admin@balligh.test');
  orgId = (await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-municipality' } })).id;
  reliefId = (await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-relief' } })).id;
});

describe('access', () => {
  it('is for the organization admins and system admins only', async () => {
    expect((await request(app).get(`/api/v1/org/${orgId}`).set('Cookie', orgAdmin)).status).toBe(200);
    expect((await request(app).get(`/api/v1/org/${orgId}`).set('Cookie', admin)).status).toBe(200);
    expect((await request(app).get(`/api/v1/org/${orgId}`).set('Cookie', reviewer)).status).toBe(403);
    expect((await request(app).get(`/api/v1/org/${reliefId}`).set('Cookie', orgAdmin)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/stats').set('Cookie', orgAdmin)).status).toBe(403);
  });

  it('shows the organization dashboard', async () => {
    const res = await request(app).get(`/api/v1/org/${orgId}`).set('Cookie', orgAdmin);
    expect(res.body.organization.name).toBe('بلدية تجريبية');
    expect(res.body.areas.map((a: { name: string }) => a.name)).toContain('مخيم البريج');
    expect(res.body.team.map((m: { name: string }) => m.name)).toEqual(expect.arrayContaining(['المراجع', 'مدير المنظمة']));
  });
});

describe('members and invitations', () => {
  it('adds an existing account at once and notifies them', async () => {
    const res = await request(app).post(`/api/v1/org/${orgId}/invitations`).set('Cookie', orgAdmin).send({ email: 'citizen@balligh.test', role: 'REVIEWER' });
    expect(res.body).toMatchObject({ added: true });
    const citizenId = (await prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } })).id;
    expect(await prisma.notification.count({ where: { userId: citizenId, type: 'org.added' } })).toBe(1);
    // the new reviewer can now open the review queue
    expect((await request(app).get('/api/v1/review/reports').set('Cookie', citizen)).status).toBe(200);
    expect((await request(app).post(`/api/v1/org/${orgId}/invitations`).set('Cookie', orgAdmin).send({ email: 'citizen@balligh.test' })).body.error).toBe('org.alreadyMember');
  });

  it('emails a link to someone without an account; only that address can accept it', async () => {
    const res = await request(app).post(`/api/v1/org/${orgId}/invitations`).set('Cookie', orgAdmin).send({ email: 'New.Volunteer@example.org', role: 'REVIEWER' });
    expect(res.body).toMatchObject({ added: false });
    const token = new URL(outbox.at(-1)!.link!).searchParams.get('token')!;

    const info = await request(app).get(`/api/v1/invitations/${token}`);
    expect(info.body).toMatchObject({ organization: { name: 'بلدية تجريبية' }, role: 'REVIEWER', hasAccount: false });
    expect(info.body.emailHint).toBe('ne•••••••••••@example.org');

    // someone else signed in cannot use it
    expect((await request(app).post(`/api/v1/invitations/${token}/accept`).set('Cookie', citizen)).body.error).toBe('invitations.wrongAccount');

    const reg = await request(app).post('/api/v1/auth/register').send({ name: 'متطوع جديد', email: 'new.volunteer@example.org', password: 'Volunteer1' });
    const volunteer = cookieOf(reg);
    const accept = await request(app).post(`/api/v1/invitations/${token}/accept`).set('Cookie', volunteer);
    expect(accept.body).toMatchObject({ organization: 'بلدية تجريبية', role: 'REVIEWER' });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'new.volunteer@example.org' } });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect((await request(app).post(`/api/v1/invitations/${token}/accept`).set('Cookie', volunteer)).body.error).toBe('invitations.used');
  });

  it('a revoked invitation no longer works', async () => {
    const res = await request(app).post(`/api/v1/org/${orgId}/invitations`).set('Cookie', orgAdmin).send({ email: 'later@example.org' });
    const token = new URL(outbox.at(-1)!.link!).searchParams.get('token')!;
    await request(app).delete(`/api/v1/org/${orgId}/invitations/${res.body.invitationId}`).set('Cookie', orgAdmin);
    expect((await request(app).get(`/api/v1/invitations/${token}`)).status).toBe(404);
  });

  it('suspending a member removes their access; the last admin is protected', async () => {
    const list = await request(app).get(`/api/v1/org/${orgId}/members`).set('Cookie', orgAdmin);
    const rev = list.body.members.find((m: { user: { email: string } }) => m.user.email === 'reviewer@balligh.test');
    const me = list.body.members.find((m: { isMe: boolean }) => m.isMe);

    await request(app).patch(`/api/v1/org/${orgId}/members/${rev.id}`).set('Cookie', orgAdmin).send({ status: 'SUSPENDED' });
    expect((await request(app).get('/api/v1/review/reports').set('Cookie', reviewer)).status).toBe(403);
    await request(app).patch(`/api/v1/org/${orgId}/members/${rev.id}`).set('Cookie', orgAdmin).send({ status: 'ACTIVE' });
    expect((await request(app).get('/api/v1/review/reports').set('Cookie', reviewer)).status).toBe(200);

    expect((await request(app).patch(`/api/v1/org/${orgId}/members/${me.id}`).set('Cookie', orgAdmin).send({ role: 'REVIEWER' })).body.error).toBe('org.notYourself');
    // the system admin can't demote the only organization admin either
    expect((await request(app).patch(`/api/v1/org/${orgId}/members/${me.id}`).set('Cookie', admin).send({ role: 'REVIEWER' })).body.error).toBe('org.lastAdmin');
    expect(await prisma.auditLog.count({ where: { action: 'member.update' } })).toBe(2);
  });
});

describe('areas', () => {
  it('rejects outlines that cross themselves', () => {
    expect(selfIntersects([[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]])).toBe(true);
    expect(selfIntersects(square(0, 0, 1).coordinates[0] as [number, number][])).toBe(false);
    expect(areaKm2(square(31.4, 34.4, 0.01).coordinates[0] as [number, number][])).toBeCloseTo(1.03, 1);
  });

  it('a new nested area takes over the reports inside it and changes their priority', async () => {
    // A report in Gaza City, a neighbourhood area.
    const sub = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'نفايات متراكمة قرب الملعب').field('latitude', 31.5005).field('longitude', 34.4305)
      .attach('images', await photoWithGps(5), { filename: 'p.jpg', contentType: 'image/jpeg' });
    const before = await prisma.report.findUniqueOrThrow({ where: { id: sub.body.report.id }, include: { area: true } });
    expect(before.area?.name).toBe('مدينة غزة');

    const bad = await request(app).post(`/api/v1/org/${orgId}/areas`).set('Cookie', orgAdmin)
      .send({ name: 'شكل خاطئ', type: 'CAMP', polygon: { type: 'Polygon', coordinates: [[[34.43, 31.50], [34.431, 31.501], [34.431, 31.50], [34.43, 31.501], [34.43, 31.50]]] } });
    expect(bad.body.error).toBe('areas.selfIntersecting');

    const res = await request(app).post(`/api/v1/org/${orgId}/areas`).set('Cookie', orgAdmin)
      .send({ name: 'مركز إيواء الملعب', type: 'DISPLACEMENT_SITE', polygon: square(31.5, 34.43, 0.002) });
    expect(res.status).toBe(201);
    expect(res.body.reportsReassigned).toBe(1);
    const after = await prisma.report.findUniqueOrThrow({ where: { id: before.id }, include: { area: true } });
    expect(after.area?.name).toBe('مركز إيواء الملعب');
    expect(after.priorityScore).toBeGreaterThan(before.priorityScore); // displacement sites weigh more

    // Deleting it gives the report back to the city.
    await request(app).delete(`/api/v1/org/${orgId}/areas/${res.body.area.id}`).set('Cookie', orgAdmin);
    expect((await prisma.report.findUniqueOrThrow({ where: { id: before.id }, include: { area: true } })).area?.name).toBe('مدينة غزة');
  });

  it('only system admins move an area to another organization', async () => {
    const area = await prisma.area.findFirstOrThrow({ where: { name: 'مخيم النصيرات' } });
    expect((await request(app).patch(`/api/v1/org/${orgId}/areas/${area.id}`).set('Cookie', orgAdmin).send({ organizationId: reliefId })).status).toBe(403);
    const ok = await request(app).patch(`/api/v1/org/${orgId}/areas/${area.id}`).set('Cookie', admin).send({ organizationId: reliefId });
    expect(ok.body.area.organizationId).toBe(reliefId);
  });
});
