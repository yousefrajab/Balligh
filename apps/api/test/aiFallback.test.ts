/**
 * When the main Gemini model's free quota runs out, the next model answers and the tired one rests
 * until Google says its quota is back. A real error in the request is not hidden by switching.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config.ts';
import { gemini, generate, modelChain, modelCooldowns } from '../src/services/ai/gemini.ts';

const calls: string[] = [];
let behaviour: (model: string) => unknown;
const quotaError = (seconds: number) => Object.assign(new Error(`{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"${seconds}s"}]}}`), { status: 429 });

beforeAll(() => {
  config.GEMINI_API_KEY ||= 'test-key';
  config.GEMINI_MODEL = 'main-model';
  config.GEMINI_FALLBACK_MODELS = 'backup-a,backup-b';
  gemini().models.generateContent = (async (p: { model: string }) => {
    calls.push(p.model);
    const r = behaviour(p.model);
    if (r instanceof Error) throw r;
    return { text: String(r) };
  }) as never;
});
afterEach(() => { calls.length = 0; modelCooldowns.clear(); });

describe('model fallback', () => {
  it('quota used up on the main model: the backup answers at once, and says so', async () => {
    behaviour = (m) => (m === 'main-model' ? quotaError(46230) : `answer from ${m}`);
    const res = await generate({ contents: 'hi' });
    expect(res.text).toBe('answer from backup-a');
    expect(res.usedModel).toBe('backup-a');
    expect(calls[0]).toBe('main-model');
  });

  it('the tired model rests until Google says its quota is back', async () => {
    behaviour = (m) => (m === 'main-model' ? quotaError(3600) : 'ok');
    await generate({ contents: 'hi' });
    calls.length = 0;
    await generate({ contents: 'again' });
    expect(calls).toEqual(['backup-a']); // the main model is not asked again for now
    expect(modelChain()).toEqual(['backup-a', 'backup-b']);
    expect(modelChain(undefined, Date.now() + 3_700_000)).toEqual(['main-model', 'backup-a', 'backup-b']);
  });

  it('a research experiment comparing models never switches', async () => {
    behaviour = () => quotaError(60);
    await expect(generate({ model: 'main-model', contents: 'hi' }, { exact: true })).rejects.toMatchObject({ status: 429 });
    expect(new Set(calls)).toEqual(new Set(['main-model']));
  });

  it('a bad request is reported, not hidden by trying other models', async () => {
    behaviour = () => Object.assign(new Error('bad request'), { status: 400 });
    await expect(generate({ contents: 'hi' })).rejects.toMatchObject({ status: 400 });
    expect(calls).toEqual(['main-model']);
  });

  it('a model too slow to answer (timeout) rests for a few minutes; the backup answers', async () => {
    behaviour = (m) => (m === 'main-model' ? Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }) : `answer from ${m}`);
    const res = await generate({ contents: 'hi' });
    expect(res.usedModel).toBe('backup-a');
    expect(modelCooldowns.get('main-model')! - Date.now()).toBeGreaterThan(4 * 60_000);
  });

  it('every model out of quota: the last error comes back', async () => {
    behaviour = () => quotaError(60);
    await expect(generate({ contents: 'hi' })).rejects.toMatchObject({ status: 429 });
    expect(new Set(calls)).toEqual(new Set(['main-model', 'backup-a', 'backup-b']));
  });
});
