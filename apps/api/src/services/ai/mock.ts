/** Offline stand-in for Gemini (AI_MODE=mock): deterministic, keyword-based, used in tests and demos. */
import type { } from '../../generated/prisma/client.ts';
import { AnalyzeInput, Analysis, NOT_A_PROBLEM } from './classify';

/** Arabic keywords per default category, for the offline mock. */
export const MOCK_KEYWORDS: Record<string, string[]> = {
  WASTE: ['نفايات', 'قمامة', 'زبالة', 'أكياس', 'مخلفات'],
  WATER_POOLING: ['تجمع', 'تجمّع', 'بركة', 'مياه أمطار', 'مستنقع', 'غرق'],
  BLOCKED_DRAIN: ['مصرف', 'مصارف', 'منهل', 'انسداد', 'مسدود', 'بالوعة'],
  SEWAGE_LEAK: ['صرف صحي', 'مجاري', 'عادمة', 'رائحة كريهة'],
  DAMAGED_WALKWAY: ['حفرة', 'حفر', 'رصيف', 'ممر', 'طريق مكسور', 'متضرر'],
  ELECTRICAL_HAZARD: ['كهرباء', 'أسلاك', 'سلك', 'عمود كهرباء', 'صعقة'],
  WATER_SUPPLY: ['خزان', 'مياه الشرب', 'حنفية', 'انقطاع المياه'],
  PEST: ['فئران', 'جرذان', 'حشرات', 'بعوض', 'ذباب', 'صراصير'],
};

/** Deterministic stand-in for Gemini: keyword matching on the description, a stable guess from image bytes otherwise. */
export function mockAnalysis(input: AnalyzeInput): Analysis {
  const codes = input.categories.map((c) => c.code);
  const text = input.method === 'IMAGE' ? '' : (input.description ?? '');
  let category = codes.includes('OTHER') ? 'OTHER' : codes[0] ?? NOT_A_PROBLEM;
  let confidence = 0.4;

  const hit = Object.entries(MOCK_KEYWORDS).find(([code, words]) => codes.includes(code) && words.some((w) => text.includes(w)));
  if (hit) {
    category = hit[0];
    confidence = 0.86;
  } else if (input.images.length && input.method !== 'TEXT') {
    const sum = input.images[0].data.subarray(0, 4096).reduce((a, b) => a + b, 0);
    category = codes[sum % codes.length] ?? category;
    confidence = 0.55;
  }

  const severity = category === 'ELECTRICAL_HAZARD' || category === 'SEWAGE_LEAK' ? 'HIGH' : /أطفال|خطر|خطير/.test(text) ? 'HIGH' : 'MEDIUM';
  const name = input.categories.find((c) => c.code === category)?.nameAr ?? 'مشكلة';
  return {
    category,
    confidence,
    severity,
    summary_ar: `${name}${text ? `: ${text.trim().split(/\s+/).slice(0, 18).join(' ')}` : ' ظاهرة في الصورة.'}`,
    hazards: /أطفال/.test(text) ? ['خطر على الأطفال'] : [],
    keywords: [name],
    image_text_consistent: input.method === 'IMAGE_TEXT' ? true : null,
    contains_people_or_faces: false,
  };
}

// ───────────────────────── Text similarity (duplicate detection) ─────────────────────────
