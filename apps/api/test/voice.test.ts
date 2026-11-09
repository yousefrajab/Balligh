import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();

/** One second of a quiet tone as 16 kHz mono 16-bit WAV, like the browser sends. */
function wav(seconds = 1) {
  const rate = 16000;
  const samples = rate * seconds;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * 2000), 44 + i * 2);
  return b;
}

describe('voice reporting', () => {
  it('turns a spoken description into text and a report draft (offline mock in tests)', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const res = await request(app).post('/api/v1/reports/voice').set('Cookie', cookie)
      .attach('audio', wav(), { filename: 'voice.wav', contentType: 'audio/wav' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, notAProblem: false, categoryCode: 'SEWAGE_LEAK', severity: 'HIGH' });
    expect(res.body.transcript.length).toBeGreaterThan(10);
    expect(res.body.description.length).toBeGreaterThan(10);
  });

  it("the phone's own transcript is enough (fast path: no audio upload)", async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const res = await request(app).post('/api/v1/reports/voice').set('Cookie', cookie)
      .field('transcript', 'في مي مجاري طافحة جنب الخيام من امبارح');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, transcript: 'في مي مجاري طافحة جنب الخيام من امبارح' });
    expect(res.body.description.length).toBeGreaterThan(10);
  });

  it('accepts only real WAV audio, and needs an account on this route', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const fake = await request(app).post('/api/v1/reports/voice').set('Cookie', cookie)
      .attach('audio', Buffer.from('not audio at all, just text'), { filename: 'x.wav', contentType: 'audio/wav' });
    expect(fake.status).toBe(400);
    expect(fake.body.error).toBe('reports.voiceInvalid');
    const missing = await request(app).post('/api/v1/reports/voice').set('Cookie', cookie);
    expect(missing.status).toBe(400);
    expect((await request(app).post('/api/v1/reports/voice').attach('audio', wav(), 'v.wav')).status).toBe(401);
  });

  it('visitors can use it too (public route)', async () => {
    const res = await request(app).post('/api/v1/public/reports/voice').attach('audio', wav(), { filename: 'v.wav', contentType: 'audio/wav' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('a report described by voice keeps that origin, and counts as the reporter’s own account for the research', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const sent = await request(app).post('/api/v1/reports').set('Cookie', cookie)
      .field('description', 'مياه صرف صحي طافحة بجانب الخيام منذ أمس، والرائحة قوية جداً.')
      .field('descriptionOrigin', 'VOICE').field('latitude', 31.4502).field('longitude', 34.4101)
      .attach('images', await photoWithGps(41), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(sent.status).toBe(201);
    const report = await prisma.report.findUniqueOrThrow({ where: { id: sent.body.report.id } });
    expect(report.descriptionOrigin).toBe('VOICE');
  });
});
