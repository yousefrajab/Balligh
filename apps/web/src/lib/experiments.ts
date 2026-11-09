/** Types for the research experiment pages. */
import { LOCALE, tr } from '../i18n';
export type Method = 'IMAGE' | 'IMAGE_TEXT' | 'TEXT';
export type Condition = 'NORMAL' | 'UNCLEAR_IMAGE' | 'MISLEADING_TEXT';

export const METHOD_LABEL: Record<Method, string> = { IMAGE: tr('الصورة وحدها'), IMAGE_TEXT: tr('الصورة مع الوصف'), TEXT: tr('الوصف وحده') };
export const CONDITION_LABEL: Record<Condition, string> = { NORMAL: tr('عادية'), UNCLEAR_IMAGE: tr('صورة غير واضحة'), MISLEADING_TEXT: tr('وصف مضلّل') };
export const STATUS_LABEL = { DRAFT: tr('مسودة'), RUNNING: tr('قيد التشغيل'), DONE: tr('مكتملة'), FAILED: tr('متوقفة') } as const;

export type Progress = { total: number; done: number; failed: number; running: boolean };

export type Experiment = {
  id: number; name: string; description: string | null; model: string; temperature: number; repeats: number;
  methods: Method[]; thinking: 'default' | 'low'; status: keyof typeof STATUS_LABEL; error: string | null;
  startedAt: string | null; finishedAt: string | null; createdAt: string;
};

export type Sample = {
  id: number; imageUrl: string; description: string; trueCategory: string; condition: Condition; notes: string | null; sourceReportId: number | null;
};

export type ClassMetrics = { label: string; support: number; predicted: number; tp: number; precision: number | null; recall: number | null; f1: number | null };
export type Metrics = {
  n: number; correct: number; failed: number; accuracy: number; perClass: ClassMetrics[];
  macro: { precision: number; recall: number; f1: number }; weightedF1: number; labels: string[]; matrix: number[][];
};
export type Spread = { mean: number | null; std: number | null };

export type MethodResult = {
  method: Method; label: string; repeats: number; metrics: Metrics | null; accuracy: Spread; macroF1: Spread;
  consistency: number | null; latency: { median: number | null; p90: number | null };
  confidence: { whenCorrect: number | null; whenWrong: number | null };
  conditions: Record<Condition, { n: number; accuracy: number } | null>;
};

export type Comparison = {
  a: Method; b: Method; aLabel: string; bLabel: string;
  mcnemar: { onlyA: number; onlyB: number; bothRight: number; bothWrong: number; test: 'exact' | 'chi2'; statistic: number | null; pValue: number; significant: boolean };
  changed: { sampleId: number; imageUrl: string; description: string; condition: Condition; notes: string | null; truth: string; a: string; b: string; effect: 'fixed' | 'broke' | 'changed' }[];
};

export type Results = {
  experiment: Experiment;
  samples: { total: number; byCategory: Record<string, number>; byCondition: Record<string, number> };
  names: Record<string, string>;
  byMethod: MethodResult[];
  comparisons: Comparison[];
  perRun: { id: number; method: Method; repeatIndex: number; complete: boolean; accuracy: number; macroF1: number; n: number; failed: number }[];
};

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? '—' : `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits }).format(x * 100)}%`;
