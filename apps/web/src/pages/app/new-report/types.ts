import { tr } from '../../../i18n';
/** Shared types and helpers of the new-report wizard. */

export type Photo = { file: File; preview: string };

export type Draft = {
  ok: true; model: string; latencyMs: number; notAProblem: boolean; categoryCode: string | null; confidence: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; description: string; hazards: string[]; containsPeople: boolean; questions: string[];
} | { ok: false };

export const STEPS = [tr('الصور'), tr('الوصف'), tr('الموقع'), tr('المراجعة والإرسال')];

export function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
