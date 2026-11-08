import { describe, expect, it } from 'vitest';
import { agreement, classificationMetrics, FAILED, mcnemar, meanStd } from '../src/services/metrics.ts';

// A worked example, computed by hand:
//   truth:     A A A A B B B C C C
//   predicted: A A A B B B A C C null(failed)
// Confusion (rows truth, cols predicted: A B C FAILED):
//   A: 3 1 0 0
//   B: 1 2 0 0
//   C: 0 0 2 1
// A: P = 3/4, R = 3/4, F1 = 0.75
// B: P = 2/3, R = 2/3, F1 = 0.6667
// C: P = 2/2, R = 2/3, F1 = 0.8
// accuracy = 7/10; macro F1 = (0.75 + 0.6667 + 0.8)/3 = 0.7389; weighted F1 = (0.75*4 + 0.6667*3 + 0.8*3)/10 = 0.74
const pairs = [
  ['A', 'A'], ['A', 'A'], ['A', 'A'], ['A', 'B'],
  ['B', 'B'], ['B', 'B'], ['B', 'A'],
  ['C', 'C'], ['C', 'C'], ['C', null],
].map(([truth, predicted]) => ({ truth: truth!, predicted }));

describe('classification metrics', () => {
  const m = classificationMetrics(pairs, ['A', 'B', 'C']);

  it('matches the hand-computed example', () => {
    expect(m).toMatchObject({ n: 10, correct: 7, failed: 1, accuracy: 0.7 });
    expect(m.labels).toEqual(['A', 'B', 'C', FAILED]);
    expect(m.matrix).toEqual([[3, 1, 0, 0], [1, 2, 0, 0], [0, 0, 2, 1], [0, 0, 0, 0]]);
    const byLabel = Object.fromEntries(m.perClass.map((c) => [c.label, c]));
    expect(byLabel.A).toMatchObject({ precision: 0.75, recall: 0.75, f1: 0.75, support: 4 });
    expect(byLabel.B).toMatchObject({ precision: 0.6667, recall: 0.6667, f1: 0.6667 });
    expect(byLabel.C).toMatchObject({ precision: 1, recall: 0.6667, f1: 0.8 });
    expect(m.macro.f1).toBe(0.7389);
    expect(m.weightedF1).toBe(0.74);
  });

  it('a class that is never predicted gets precision 0, not a crash', () => {
    const x = classificationMetrics([{ truth: 'A', predicted: 'B' }, { truth: 'B', predicted: 'B' }]);
    expect(x.perClass.find((c) => c.label === 'A')).toMatchObject({ precision: null, recall: 0, f1: 0 });
    expect(x.macro.precision).toBe(0.25); // (0 + 0.5)/2
  });
});

describe('McNemar', () => {
  it('uses the exact binomial test for few discordant pairs', () => {
    // 1 sample only A right, 7 only B right: n=8, p = 2 * (C(8,0)+C(8,1)) / 2^8 = 2*9/256 = 0.0703
    const a = [true, false, false, false, false, false, false, false, true, true];
    const b = [false, true, true, true, true, true, true, true, true, true];
    expect(mcnemar(a, b)).toMatchObject({ onlyA: 1, onlyB: 7, bothRight: 2, bothWrong: 0, test: 'exact', pValue: 0.0703, significant: false });
  });

  it('uses chi-square with continuity correction for many', () => {
    // onlyA = 10, onlyB = 30: chi2 = (|10-30|-1)^2 / 40 = 9.025, p = 0.0027
    const a = [...Array(10).fill(true), ...Array(30).fill(false)];
    const b = [...Array(10).fill(false), ...Array(30).fill(true)];
    const r = mcnemar(a, b);
    expect(r).toMatchObject({ test: 'chi2', statistic: 9.025, significant: true });
    expect(r.pValue).toBeCloseTo(0.0027, 4);
  });

  it('is 1 when the methods never disagree', () => {
    expect(mcnemar([true, false], [true, false]).pValue).toBe(1);
  });
});

describe('consistency and spread', () => {
  it('measures how often repeats agree', () => {
    expect(agreement([['A', 'B', 'C'], ['A', 'B', 'A'], ['A', 'B', 'C']])).toBe(0.6667);
  });
  it('mean and sample standard deviation', () => {
    expect(meanStd([0.7, 0.8, 0.9])).toEqual({ mean: 0.8, std: 0.1 });
  });
});
