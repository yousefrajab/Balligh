/**
 * Classification metrics for the research experiment (docs/SPEC.md §10). Pure functions, no I/O,
 * so every number in the report can be checked by hand (see test/metrics.test.ts).
 */

export type Pair = { truth: string; predicted: string | null };

/** Predictions that failed (API error, invalid answer) are counted as wrong, under this label. */
export const FAILED = 'FAILED';

export type ClassMetrics = { label: string; support: number; predicted: number; tp: number; precision: number | null; recall: number | null; f1: number | null };

export type Metrics = {
  n: number;
  correct: number;
  failed: number;
  accuracy: number;
  perClass: ClassMetrics[];
  macro: { precision: number; recall: number; f1: number };
  weightedF1: number;
  labels: string[];
  /** matrix[i][j] = number of samples whose truth is labels[i] and prediction labels[j]. */
  matrix: number[][];
};

const r4 = (x: number) => Math.round(x * 10_000) / 10_000;

export function classificationMetrics(pairs: Pair[], labelOrder: string[] = []): Metrics {
  const pred = (p: Pair) => p.predicted ?? FAILED;
  // Rows/columns: known labels first (in the given order), then anything else that appeared.
  const seen = new Set<string>();
  for (const p of pairs) { seen.add(p.truth); seen.add(pred(p)); }
  const labels = [...labelOrder.filter((l) => seen.has(l)), ...[...seen].filter((l) => !labelOrder.includes(l)).sort()];
  const index = new Map(labels.map((l, i) => [l, i]));
  const matrix = labels.map(() => labels.map(() => 0));
  for (const p of pairs) matrix[index.get(p.truth)!][index.get(pred(p))!]++;

  const truthLabels = labels.filter((l) => pairs.some((p) => p.truth === l));
  const perClass: ClassMetrics[] = truthLabels.map((label) => {
    const i = index.get(label)!;
    const tp = matrix[i][i];
    const support = matrix[i].reduce((a, b) => a + b, 0);
    const predicted = matrix.reduce((a, row) => a + row[i], 0);
    const precision = predicted ? tp / predicted : null;
    const recall = support ? tp / support : null;
    const f1 = precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : precision === null && recall === null ? null : 0;
    return { label, support, predicted, tp, precision: precision === null ? null : r4(precision), recall: recall === null ? null : r4(recall), f1: f1 === null ? null : r4(f1) };
  });

  // Macro averages over the true classes; a class never predicted has precision 0 (sklearn's zero_division=0).
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const correct = pairs.filter((p) => pred(p) === p.truth).length;
  const total = pairs.length;
  return {
    n: total,
    correct,
    failed: pairs.filter((p) => p.predicted === null).length,
    accuracy: total ? r4(correct / total) : 0,
    perClass,
    macro: {
      precision: r4(avg(perClass.map((c) => c.precision ?? 0))),
      recall: r4(avg(perClass.map((c) => c.recall ?? 0))),
      f1: r4(avg(perClass.map((c) => c.f1 ?? 0))),
    },
    weightedF1: total ? r4(perClass.reduce((a, c) => a + (c.f1 ?? 0) * c.support, 0) / total) : 0,
    labels,
    matrix,
  };
}

// ───────── Comparing two methods on the same samples ─────────

/** log of n choose k (stable for large n). */
function logChoose(n: number, k: number) {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** Complementary error function (Abramowitz–Stegun 7.1.26, |error| < 1.5e-7). */
function erfc(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return x >= 0 ? y : 2 - y;
}

export type McNemar = {
  /** A right, B wrong. */ onlyA: number;
  /** A wrong, B right. */ onlyB: number;
  bothRight: number;
  bothWrong: number;
  test: 'exact' | 'chi2';
  statistic: number | null;
  pValue: number;
  significant: boolean;
};

/**
 * McNemar's test for paired predictions: does method B get a different share right than method A, beyond
 * chance? Only the discordant pairs matter. Exact binomial test when they are few (< 25), otherwise the
 * chi-square approximation with continuity correction.
 */
export function mcnemar(aCorrect: boolean[], bCorrect: boolean[], alpha = 0.05): McNemar {
  if (aCorrect.length !== bCorrect.length) throw new Error('mcnemar: lists differ in length');
  let onlyA = 0, onlyB = 0, bothRight = 0, bothWrong = 0;
  aCorrect.forEach((a, i) => {
    const b = bCorrect[i];
    if (a && b) bothRight++; else if (!a && !b) bothWrong++; else if (a) onlyA++; else onlyB++;
  });
  const n = onlyA + onlyB;
  let pValue: number;
  let statistic: number | null = null;
  let test: McNemar['test'];
  if (n === 0) {
    pValue = 1;
    test = 'exact';
  } else if (n < 25) {
    test = 'exact';
    const k = Math.min(onlyA, onlyB);
    let tail = 0;
    for (let i = 0; i <= k; i++) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
    pValue = Math.min(1, 2 * tail);
  } else {
    test = 'chi2';
    statistic = (Math.abs(onlyA - onlyB) - 1) ** 2 / n;
    pValue = erfc(Math.sqrt(statistic / 2)); // chi-square, 1 degree of freedom
  }
  return { onlyA, onlyB, bothRight, bothWrong, test, statistic: statistic === null ? null : r4(statistic), pValue: r4(pValue), significant: pValue < alpha };
}

/** Share of samples whose prediction was identical in every repeat (consistency, §10 step 4). */
export function agreement(repeats: (string | null)[][]): number | null {
  if (!repeats.length || repeats[0].length === 0) return null;
  const n = repeats[0].length;
  let same = 0;
  for (let i = 0; i < n; i++) if (repeats.every((r) => r[i] === repeats[0][i])) same++;
  return r4(same / n);
}

export function meanStd(xs: number[]) {
  if (!xs.length) return { mean: null, std: null };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const std = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)) : 0;
  return { mean: r4(mean), std: r4(std) };
}

export function percentileOf(xs: number[], p: number) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  return Math.round(s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i)));
}
