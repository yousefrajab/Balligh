/** Help for reviewers in conversations: a drafted reply and a summary of the thread. */
import { z } from 'zod';
import type { } from '../../generated/prisma/client.ts';
import { geminiJson } from './gemini';

export type ChatContext = {
  team: string;
  report: { reference: string; status: string; category: string | null; summary: string | null; description: string; area: string | null };
  messages: { side: 'REPORTER' | 'STAFF' | 'SYSTEM'; body: string }[];
};

export const STATUS_AR: Record<string, string> = {
  NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', IN_PROGRESS: 'قيد المعالجة', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر',
};

export function chatTranscript(ctx: ChatContext) {
  const who = { REPORTER: 'المُبلّغ', STAFF: 'الفريق', SYSTEM: 'النظام' } as const;
  return [
    `البلاغ ${ctx.report.reference} · الحالة: ${STATUS_AR[ctx.report.status] ?? ctx.report.status} · الفئة: ${ctx.report.category ?? 'غير محددة'} · المنطقة: ${ctx.report.area ?? 'غير محددة'}`,
    `وصف المُبلّغ: ${ctx.report.description}`,
    ctx.report.summary ? `ملخص: ${ctx.report.summary}` : '',
    '',
    'المحادثة (الأقدم أولاً):',
    ...ctx.messages.slice(-30).map((m) => `${who[m.side]}: ${m.body}`),
  ].filter((l) => l !== '').join('\n');
}

/**
 * A draft reply for the reviewer to edit and send. It must stay factual: no promised dates or actions
 * that are not in the conversation, polite Modern Standard Arabic, short. The reviewer is always the sender.
 */
export async function suggestReply(ctx: ChatContext): Promise<{ reply: string; model: string }> {
  const live = await geminiJson(
    `أنت تساعد موظفاً في «${ctx.team}» على الرد على مواطن أرسل بلاغاً عن مشكلة في حيّه أو مخيمه عبر منصة بلّغ.
اكتب رداً واحداً قصيراً (جملتان إلى أربع) بالعربية الفصحى البسيطة، مهذباً ومتعاطفاً وعملياً.
- اعتمد فقط على المعلومات الموجودة. لا تعد بمواعيد أو إجراءات غير مذكورة.
- إن كان ينقصك شيء لمتابعة البلاغ (مكان أدق، صورة أوضح، وقت حدوث المشكلة) فاطلبه بوضوح.
- لا تطلب رقم هاتف أو هوية أو أي بيانات شخصية.
- لا تذكر أنك ذكاء اصطناعي.`,
    chatTranscript(ctx),
    { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] },
    (v) => z.object({ reply: z.string().min(2).max(1200) }).parse(v).reply.trim(),
  );
  if (live) return { reply: live.value, model: live.model };
  return { reply: mockReply(ctx), model: 'mock' };
}

export function mockReply(ctx: ChatContext) {
  const last = [...ctx.messages].reverse().find((m) => m.side === 'REPORTER')?.body ?? '';
  const asksWhen = /متى|موعد|كم يوم|إمتى|امتى/.test(last);
  const byStatus: Record<string, string> = {
    NEW: 'وصلنا بلاغك وسنبدأ مراجعته قريباً.',
    UNDER_REVIEW: 'بلاغك قيد المراجعة الآن لدى الفريق.',
    VERIFIED: 'تحققنا من البلاغ وأُحيل للمتابعة الميدانية.',
    IN_PROGRESS: 'بدأ الفريق العمل على معالجة المشكلة، وسنبلغك عند الانتهاء.',
    CLOSED: 'سُجّلت المشكلة كمعالجة. إن كانت ما زالت قائمة فأخبرنا لنعيد فتح البلاغ.',
    REJECTED: 'لم نتمكن من اعتماد البلاغ بصيغته الحالية، ويمكنك إرسال صورة أوضح للمشكلة.',
    DUPLICATE: 'هذا البلاغ مرتبط ببلاغ سابق عن المشكلة نفسها، وتأكيدك يرفع أولويتها.',
  };
  return `شكراً لتواصلك بخصوص البلاغ ${ctx.report.reference}. ${byStatus[ctx.report.status] ?? ''}${asksWhen ? ' لا يمكننا تحديد موعد دقيق الآن، وسنبلغك فور أي تحديث.' : ''}`.trim();
}

/** A few lines a reviewer can read instead of the whole thread, plus what is still pending. */
export async function summarizeConversation(ctx: ChatContext): Promise<{ summary: string; pending: string[]; model: string }> {
  const live = await geminiJson(
    `لخّص محادثة بين مواطن وفريق «${ctx.team}» حول بلاغ. اكتب ملخصاً في سطرين أو ثلاثة بالعربية، ثم قائمة قصيرة بما ينتظر رداً أو إجراءً (فارغة إن لم يوجد). لا تضف معلومات غير موجودة.`,
    chatTranscript(ctx),
    { type: 'object', properties: { summary: { type: 'string' }, pending: { type: 'array', items: { type: 'string' } } }, required: ['summary', 'pending'] },
    (v) => z.object({ summary: z.string(), pending: z.array(z.string()).max(6) }).parse(v),
  );
  if (live) return { ...live.value, model: live.model };
  const fromReporter = ctx.messages.filter((m) => m.side === 'REPORTER');
  const lastSide = ctx.messages.filter((m) => m.side !== 'SYSTEM').at(-1)?.side;
  return {
    summary: `${ctx.messages.length} رسالة حول البلاغ ${ctx.report.reference} (${STATUS_AR[ctx.report.status] ?? ''}). كتب المُبلّغ ${fromReporter.length} رسالة${fromReporter.length ? `، آخرها: «${fromReporter.at(-1)!.body.slice(0, 120)}»` : ''}.`,
    pending: lastSide === 'REPORTER' ? ['رسالة المُبلّغ الأخيرة بلا رد'] : [],
    model: 'mock',
  };
}

// ───────────────────────── Image-first reporting: a draft before submitting ─────────────────────────
