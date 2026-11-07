import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { getSettings } from '../src/services/settings.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let admin = '';
let citizen = '';

beforeAll(async () => {
  admin = await loginAs(app, 'admin@balligh.test');
  citizen = await loginAs(app, 'citizen@balligh.test');
});

describe('system dashboard and users', () => {
  it('summarises the platform', async () => {
    const res = await request(app).get('/api/v1/admin/stats').set('Cookie', admin);
    expect(res.body).toMatchObject({ users: 4, organizations: 2, aiMode: 'mock' });
  });

  it('finds users by name or role', async () => {
    const byName = await request(app).get('/api/v1/admin/users?search=المراجع').set('Cookie', admin);
    expect(byName.body.users.map((u: { email: string }) => u.email)).toEqual(['reviewer@balligh.test']);
    const orgAdmins = await request(app).get('/api/v1/admin/users?role=ORG_ADMIN').set('Cookie', admin);
    expect(orgAdmins.body.users.map((u: { email: string }) => u.email)).toEqual(['org@balligh.test']);
  });

  it('suspending a user signs them out everywhere; admins cannot lock themselves out', async () => {
    const id = (await prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } })).id;
    await request(app).patch(`/api/v1/admin/users/${id}`).set('Cookie', admin).send({ status: 'SUSPENDED' });
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', citizen)).body.user).toBeNull();
    expect((await request(app).get('/api/v1/reports/mine').set('Cookie', citizen)).status).toBe(401);
    await request(app).patch(`/api/v1/admin/users/${id}`).set('Cookie', admin).send({ status: 'ACTIVE' });

    const me = (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@balligh.test' } })).id;
    expect((await request(app).patch(`/api/v1/admin/users/${me}`).set('Cookie', admin).send({ role: 'USER' })).body.error).toBe('admin.notYourself');
  });
});

describe('organizations', () => {
  it('creates an organization and invites its first admin', async () => {
    const res = await request(app).post('/api/v1/admin/organizations').set('Cookie', admin)
      .send({ name: 'لجنة مخيم المغازي', type: 'CAMP_COMMITTEE', description: 'لجنة شعبية', adminEmail: 'head@maghazi.example' });
    expect(res.status).toBe(201);
    expect(res.body.firstAdmin).toBe('invited');
    expect(outbox.at(-1)).toMatchObject({ to: 'head@maghazi.example' });
    expect(res.body.organization.slug).toMatch(/^org-/);

    const list = await request(app).get('/api/v1/admin/organizations').set('Cookie', admin);
    expect(list.body.organizations).toHaveLength(3);
  });

  it('a suspended organization disappears from the public directory and its reviewers lose access', async () => {
    const org = await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-municipality' } });
    await request(app).patch(`/api/v1/admin/organizations/${org.id}`).set('Cookie', admin).send({ status: 'SUSPENDED' });
    const pub = await request(app).get('/api/v1/public/organizations');
    expect(pub.body.organizations.map((o: { slug: string }) => o.slug)).not.toContain('demo-municipality');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    expect((await request(app).get('/api/v1/review/reports').set('Cookie', reviewer)).status).toBe(403);
    await request(app).patch(`/api/v1/admin/organizations/${org.id}`).set('Cookie', admin).send({ status: 'ACTIVE' });
  });
});

describe('categories', () => {
  it('adds a category; codes are unique and fixed', async () => {
    const body = { code: 'shelter_damage', nameAr: 'خيام متضررة', nameEn: 'Damaged shelters', color: '#7c3aed', severityWeight: 0.7, icon: 'tent' };
    const res = await request(app).post('/api/v1/admin/categories').set('Cookie', admin).send(body);
    expect(res.body.category.code).toBe('SHELTER_DAMAGE');
    expect((await request(app).post('/api/v1/admin/categories').set('Cookie', admin).send(body)).body.error).toBe('admin.codeTaken');
    const edit = await request(app).patch(`/api/v1/admin/categories/${res.body.category.id}`).set('Cookie', admin).send({ code: 'X', nameAr: 'خيام تالفة' });
    expect(edit.body.category).toMatchObject({ code: 'SHELTER_DAMAGE', nameAr: 'خيام تالفة' });
  });

  it('changing a weight recomputes the priority of open reports in that category', async () => {
    const sub = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'نفايات متراكمة في الشارع').field('latitude', 31.51).field('longitude', 34.45)
      .attach('images', await photoWithGps(9), { filename: 'p.jpg', contentType: 'image/jpeg' });
    const before = await prisma.report.findUniqueOrThrow({ where: { id: sub.body.report.id }, include: { category: true } });
    const res = await request(app).patch(`/api/v1/admin/categories/${before.categoryId}`).set('Cookie', admin).send({ severityWeight: 1 });
    expect(res.body.reportsRecomputed).toBeGreaterThanOrEqual(1);
    expect((await prisma.report.findUniqueOrThrow({ where: { id: before.id } })).priorityScore).toBeGreaterThan(before.priorityScore);
  });

  it('the OTHER category cannot be switched off', async () => {
    const other = await prisma.category.findUniqueOrThrow({ where: { code: 'OTHER' } });
    expect((await request(app).patch(`/api/v1/admin/categories/${other.id}`).set('Cookie', admin).send({ isActive: false })).body.error).toBe('admin.otherRequired');
  });
});

describe('settings and audit log', () => {
  it('validates and saves settings, recording the old and new values', async () => {
    const bad = await request(app).put('/api/v1/admin/settings').set('Cookie', admin).send({ 'duplicates.threshold': 5 });
    expect(bad.status).toBe(422);
    const res = await request(app).put('/api/v1/admin/settings').set('Cookie', admin).send({ 'duplicates.threshold': 0.7, 'reports.maxPerHour': 10 });
    expect(res.body.changed).toEqual(['duplicates.threshold']); // maxPerHour was already 10
    expect((await getSettings())['duplicates.threshold']).toBe(0.7);

    const log = await request(app).get('/api/v1/admin/audit?action=settings').set('Cookie', admin);
    expect(log.body.entries[0]).toMatchObject({ action: 'settings.update', before: { 'duplicates.threshold': 0.65 }, after: { 'duplicates.threshold': 0.7 } });
    expect(log.body.actions).toEqual(expect.arrayContaining(['settings.update', 'user.update', 'category.create']));
  });

  it('shows contact messages from the public page', async () => {
    await request(app).post('/api/v1/public/contact').send({ name: 'زائر', email: 'v@example.org', subject: 'انضمام منظمتنا', body: 'نرغب بالانضمام إلى المنصة كجمعية.' });
    const res = await request(app).get('/api/v1/admin/messages').set('Cookie', admin);
    expect(res.body.unread).toBe(1);
    await request(app).post(`/api/v1/admin/messages/${res.body.messages[0].id}/read`).set('Cookie', admin);
    expect((await request(app).get('/api/v1/admin/messages').set('Cookie', admin)).body.unread).toBe(0);
  });
});
