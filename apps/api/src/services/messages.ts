/**
 * One place that writes every notification, in words people understand. Each channel then renders the
 * same composed message in its own shape: a rich email card, a Telegram message with a button, a short
 * push notification, a two-segment SMS. Changing a sentence here changes it everywhere.
 */
import { DEFAULT_CATEGORIES } from '@balligh/shared';
import { config } from '../config.ts';

export type NotificationType =
  | 'report.received'           // data: { reportId, reference, category? } — to the reporter, right after sending
  | 'report.analysisDone'       // data: { reportId, reference, category, severity }
  | 'report.statusChanged'      // data: { reportId, reference, from, to, reason?, category? }
  | 'report.categoryChanged'    // data: { reportId, reference, category }
  | 'report.confirmed'          // data: { reportId, reference, count }
  | 'report.markedDuplicate'    // data: { reportId, reference, original }
  | 'chat.message'              // data: { reportId, reference, team }
  | 'report.urgentInArea'       // data: { reportId, reference, category, severity, area } — to the responsible team
  | 'report.reopened'           // data: { reportId, reference, comment } — to the responsible team
  | 'org.added'                 // data: { organizationId, organization, role }
  | 'health.alert'              // data: { alertId, areaId, area, level, score, hazards[], signals "CODE:n,…", escalated } — early warning to the area's team
  | 'test';                     // data: {} — "send me a test" from the profile

/** info: the bell, email, push, Telegram · important: also SMS · urgent: also SMS, for the team. */
export type Level = 'info' | 'important' | 'urgent';
export type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'info';

export type Composed = {
  level: Level;
  tone: Tone;
  emoji: string;
  /** Email subject and push title. */
  subject: string;
  title: string;
  lines: string[];
  facts: [string, string][];
  link: string;
  linkLabel: string;
  /** The text message: short (Arabic SMS segments are 70 characters). */
  sms: string;
};

export const STATUS_AR: Record<string, string> = {
  NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق ومنشور', IN_PROGRESS: 'قيد المعالجة', CLOSED: 'تم الحل', REJECTED: 'مرفوض', DUPLICATE: 'مكرر',
};
export const SEVERITY_AR: Record<string, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', CRITICAL: 'حرجة' };
const SEVERITY_EMOJI: Record<string, string> = { LOW: '🟢', MEDIUM: '🟡', HIGH: '🟠', CRITICAL: '🔴' };
const ROLE_AR: Record<string, string> = { ORG_ADMIN: 'مدير الجهة', REVIEWER: 'مراجع' };

const CATEGORY_AR: Record<string, string> = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.code, c.nameAr]));
export const HEALTH_LEVEL_AR: Record<string, string> = { WATCH: 'مراقبة', WARNING: 'تحذير', ALERT: 'إنذار' };
const HAZARD_AR: Record<string, string> = { WATERBORNE: 'الأمراض المنقولة بالمياه (الإسهال، الكوليرا، التهاب الكبد أ)', VECTOR: 'الأمراض المنقولة بالحشرات والقوارض' };
const HAZARD_ACTION_AR: Record<string, string> = {
  WATERBORNE: 'إصلاح تسرّب الصرف وعزله عن مصادر المياه، تعقيم مياه الشرب بالكلور وفحصها، وتوزيع أدوات النظافة وأملاح الإماهة.',
  VECTOR: 'تجفيف المياه الراكدة، جمع النفايات بانتظام، ورش المبيدات ووضع مصائد القوارض حول الخيام.',
};

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const severityFact = (sev: unknown): [string, string][] => (sev ? [['الخطورة', `${SEVERITY_EMOJI[s(sev)] ?? ''} ${SEVERITY_AR[s(sev)] ?? s(sev)}`.trim()]] : []);

/** `origin`: the site address the links point to (the recipient's own — see notify). */
export function compose(type: NotificationType, d: Record<string, unknown>, origin = config.WEB_ORIGIN): Composed {
  const ref = s(d.reference);
  const mine = `${origin}/app/reports/${s(d.reportId)}`;
  const review = `${origin}/app/review/${s(d.reportId)}`;
  const refFact: [string, string] = ['رقم البلاغ', ref];
  const base = { facts: [refFact] as [string, string][], link: mine, linkLabel: 'تابع بلاغك' };

  switch (type) {
    case 'report.received':
      return {
        ...base, level: 'info', tone: 'brand', emoji: '📨',
        subject: `وصل بلاغك ${ref} — شكراً لك`,
        title: 'وصل بلاغك، شكراً لتعاونك!',
        lines: [
          'بلاغك الآن عند الجهة المسؤولة عن المنطقة. سيحلّله الذكاء الاصطناعي، ثم يراجعه فريق مختص.',
          'سنخبرك بكل خطوة: المراجعة، والتوثيق، وبدء العمل، والحل.',
        ],
        facts: [refFact, ['الحالة', STATUS_AR.NEW], ...(d.category ? [['النوع', s(d.category)] as [string, string]] : [])],
        sms: `بلّغ: وصل بلاغك ${ref}. شكراً لتعاونك، سنخبرك بكل خطوة.`,
      };

    case 'report.analysisDone': {
      const serious = d.severity === 'HIGH' || d.severity === 'CRITICAL';
      return {
        ...base, level: serious ? 'important' : 'info', tone: serious ? 'warning' : 'info', emoji: serious ? '⚠️' : '🔎',
        subject: `صُنّف بلاغك ${ref}${d.severity ? ` · خطورة ${SEVERITY_AR[s(d.severity)]}` : ''}`,
        title: serious ? 'بلاغك مصنّف عالي الخطورة' : 'اكتمل تحليل بلاغك',
        lines: [
          d.category ? `يبدو أن المشكلة «${s(d.category)}».` : 'اكتمل التحليل التلقائي للصور والوصف.',
          serious ? 'لذلك رُفعت أولويته عند الفريق. إن كان هناك خطر مباشر على الناس فابتعد عن المكان.' : 'سيراجع الفريق هذا التقدير ويعتمده أو يصححه.',
        ],
        facts: [refFact, ...(d.category ? [['النوع', s(d.category)] as [string, string]] : []), ...severityFact(d.severity)],
        sms: `بلّغ: صُنّف بلاغك ${ref}${d.category ? ` «${s(d.category)}»` : ''}${d.severity ? ` - خطورة ${SEVERITY_AR[s(d.severity)]}` : ''}.`,
      };
    }

    case 'report.statusChanged': {
      const reason = d.reason ? s(d.reason) : '';
      const facts: [string, string][] = [refFact, ['الحالة الجديدة', STATUS_AR[s(d.to)] ?? s(d.to)]];
      switch (d.to) {
        case 'UNDER_REVIEW':
          return { ...base, facts, level: 'info', tone: 'info', emoji: '👀', subject: `بدأت مراجعة بلاغك ${ref}`, title: 'بدأت مراجعة بلاغك',
            lines: ['يتحقق مراجع من الجهة المسؤولة الآن من الصور والموقع والتصنيف.'], sms: `بلّغ: بدأت مراجعة بلاغك ${ref}.` };
        case 'VERIFIED':
          return { ...base, facts, level: 'important', tone: 'success', emoji: '✅', subject: `وُثّق بلاغك ${ref} ونُشر على الخريطة`, title: 'تم التحقق من بلاغك ونشره',
            lines: ['تأكد الفريق من المشكلة، وأصبحت ظاهرة على الخريطة العامة (بموقع تقريبي ودون اسمك).', 'الخطوة التالية: بدء العمل على حلها.'],
            sms: `بلّغ: تم التحقق من بلاغك ${ref} ونشره على الخريطة. شكراً لك!` };
        case 'IN_PROGRESS':
          return { ...base, facts, level: 'important', tone: 'info', emoji: '🛠️', subject: `بدأ العمل على حل بلاغك ${ref}`, title: 'بدأ الفريق العمل على حل المشكلة',
            lines: ['الفريق الميداني يعمل الآن على المشكلة التي أبلغت عنها.', 'سنخبرك فور الانتهاء.'],
            sms: `بلّغ: بدأ الفريق العمل على حل المشكلة في بلاغك ${ref}.` };
        case 'CLOSED':
          return { ...base, facts, level: 'important', tone: 'success', emoji: '🎉', subject: `تم حل مشكلتك! ${ref}`, title: 'تم حل مشكلتك، شكراً لتعاونك!',
            lines: [
              'أغلقت الجهة بلاغك بعد معالجة المشكلة.' + (reason ? ` ما قاله الفريق: «${reason}».` : ''),
              'صوتك صنع الفرق. هل حُلّت فعلاً؟ قيّم الحل خلال 30 يوماً، وإن لم تُحل نُعيد فتح البلاغ.',
            ],
            link: mine, linkLabel: 'قيّم الحل',
            sms: `بلّغ: تم حل مشكلتك في البلاغ ${ref}! شكراً لتعاونك. قيّم الحل: ${mine}` };
        case 'REJECTED':
          return { ...base, facts: reason ? [...facts, ['السبب', reason]] : facts, level: 'important', tone: 'danger', emoji: '📝', subject: `لم يُقبل بلاغك ${ref}`, title: 'لم يُقبل بلاغك',
            lines: [reason ? `السبب: ${reason}` : 'لم يذكر الفريق سبباً.', 'إن كانت المشكلة ما زالت قائمة، أرسل بلاغاً جديداً بصورة أوضح ووصف أدق.'],
            sms: `بلّغ: لم يُقبل بلاغك ${ref}.${reason ? ` السبب: ${reason.slice(0, 60)}` : ''}` };
        default:
          return { ...base, facts, level: 'info', tone: 'info', emoji: '🔄', subject: `تحديث على بلاغك ${ref}`, title: 'تغيّرت حالة بلاغك',
            lines: [`أصبحت حالة بلاغك «${STATUS_AR[s(d.to)] ?? s(d.to)}».${reason ? ` ${reason}` : ''}`], sms: `بلّغ: أصبحت حالة بلاغك ${ref} «${STATUS_AR[s(d.to)] ?? s(d.to)}».` };
      }
    }

    case 'report.categoryChanged':
      return { ...base, level: 'info', tone: 'info', emoji: '🏷️', subject: `صُحّح تصنيف بلاغك ${ref}`, title: 'صحّح المراجع تصنيف بلاغك',
        lines: [`أصبح نوع المشكلة «${s(d.category)}». هذا يساعد على وصوله إلى الفريق الصحيح.`], facts: [refFact, ['النوع', s(d.category)]],
        sms: `بلّغ: صُحّح تصنيف بلاغك ${ref} إلى «${s(d.category)}».` };

    case 'report.confirmed':
      return { ...base, level: 'info', tone: 'brand', emoji: '🤝', subject: `أكّد آخرون بلاغك ${ref}`, title: 'جيرانك يرون المشكلة نفسها',
        lines: [`أكّد ${s(d.count)} شخص وجود المشكلة التي أبلغت عنها، فارتفعت أولويتها.`], facts: [refFact, ['التأكيدات', s(d.count)]],
        sms: `بلّغ: أكّد ${s(d.count)} شخص بلاغك ${ref}.` };

    case 'report.markedDuplicate':
      return { ...base, level: 'info', tone: 'info', emoji: '🔗', subject: `بلاغك ${ref} عن مشكلة مُبلّغ عنها`, title: 'سبقك أحد للإبلاغ، وصوتك أُضيف',
        lines: [`بلاغك عن المشكلة نفسها في البلاغ ${s(d.original)}، فأُضيف إليه كتأكيد يرفع أولويته. تابع البلاغ الأصلي.`],
        facts: [refFact, ['البلاغ الأصلي', s(d.original)]], sms: `بلّغ: بلاغك ${ref} أُضيف كتأكيد للبلاغ ${s(d.original)}. شكراً لك.` };

    case 'chat.message':
      return { ...base, level: 'info', tone: 'brand', emoji: '💬', subject: `رسالة جديدة بخصوص بلاغك ${ref}`, title: `رسالة من ${s(d.team) || 'الجهة المختصة'}`,
        lines: ['ردّ الفريق في محادثة بلاغك. قد يحتاجون معلومة منك لإكمال العمل.'], link: `${origin}/app/messages/${s(d.reportId)}`, linkLabel: 'اقرأ الرسالة وردّ',
        sms: `بلّغ: رسالة جديدة من ${s(d.team) || 'الجهة المختصة'} بخصوص بلاغك ${ref}.` };

    case 'report.urgentInArea':
      return { level: 'urgent', tone: 'danger', emoji: '🚨', subject: `بلاغ ${SEVERITY_AR[s(d.severity)] ?? ''} الخطورة في ${s(d.area)}: ${ref}`, title: 'بلاغ عاجل في منطقتكم',
        lines: [`وصل بلاغ «${s(d.category) || 'غير مصنّف'}» خطورته ${SEVERITY_AR[s(d.severity)] ?? ''} في ${s(d.area)}.`, 'راجعه في أقرب وقت: قد يكون هناك خطر على السكان.'],
        facts: [refFact, ['المنطقة', s(d.area)], ['النوع', s(d.category) || '—'], ...severityFact(d.severity)], link: review, linkLabel: 'افتح البلاغ للمراجعة',
        sms: `بلّغ - عاجل: بلاغ خطورته ${SEVERITY_AR[s(d.severity)] ?? ''} في ${s(d.area)} (${ref}). راجعه الآن.` };

    case 'report.reopened':
      return { level: 'urgent', tone: 'warning', emoji: '↩️', subject: `أُعيد فتح البلاغ ${ref}: المشكلة لم تُحل`, title: 'المُبلّغ يقول إن المشكلة لم تُحل',
        lines: [`قال صاحب البلاغ: «${s(d.comment)}».`, 'عاد البلاغ إلى «قيد المعالجة». تحقق من المكان، وأضف صور «بعد» جديدة عند الحل.'],
        facts: [refFact, ['الحالة', STATUS_AR.IN_PROGRESS]], link: review, linkLabel: 'افتح البلاغ',
        sms: `بلّغ: أُعيد فتح البلاغ ${ref} - المُبلّغ يقول إن المشكلة لم تُحل.` };

    case 'health.alert': {
      const level = s(d.level);
      const hazards = (Array.isArray(d.hazards) ? d.hazards : []) as string[];
      const signals = s(d.signals).split(',').filter(Boolean).map((x) => {
        const [code, n] = x.split(':');
        return `${CATEGORY_AR[code] ?? code} (${n})`;
      });
      const what = hazards.map((h) => HAZARD_AR[h]).filter(Boolean).join(' و');
      return {
        level: 'urgent', tone: level === 'ALERT' ? 'danger' : 'warning', emoji: level === 'ALERT' ? '🦠' : '⚠️',
        subject: `${d.escalated ? 'تصاعد ' : ''}${HEALTH_LEVEL_AR[level] ?? level} صحي في ${s(d.area)}`,
        title: `${HEALTH_LEVEL_AR[level] ?? level}: خطر ${what || 'صحي'} في ${s(d.area)}`,
        lines: [
          `تجمّعت خلال الأيام السبعة الماضية بلاغات تزيد خطر ${what || 'انتشار الأمراض'}: ${signals.join('، ')}.`,
          ...hazards.map((h) => `المطلوب: ${HAZARD_ACTION_AR[h]}`),
          'هذا مؤشر بيئي مبكر وليس تشخيصاً طبياً. نسّقوا مع الجهات الصحية في المنطقة.',
        ],
        facts: [['المنطقة', s(d.area)], ['المستوى', HEALTH_LEVEL_AR[level] ?? level], ['مؤشر الخطر', s(d.score)]],
        link: `${origin}/app/review/health`, linkLabel: 'افتح الإنذار المبكر',
        sms: `بلّغ - ${HEALTH_LEVEL_AR[level] ?? level} صحي في ${s(d.area)}: ${what}. افتح الإنذار المبكر.`,
      };
    }

    case 'org.added':
      return { level: 'info', tone: 'brand', emoji: '🏢', subject: `أُضفت إلى ${s(d.organization)}`, title: `مرحباً بك في فريق ${s(d.organization)}`,
        lines: [`أُضفت بدور «${ROLE_AR[s(d.role)] ?? s(d.role)}». ستجد قائمة المراجعة وأدوات الفريق في القائمة الجانبية.`],
        facts: [['الجهة', s(d.organization)], ['الدور', ROLE_AR[s(d.role)] ?? s(d.role)]], link: `${origin}/app`, linkLabel: 'افتح لوحتك',
        sms: `بلّغ: أُضفت إلى ${s(d.organization)} بدور ${ROLE_AR[s(d.role)] ?? s(d.role)}.` };

    case 'test':
      return { level: 'important', tone: 'success', emoji: '🔔', subject: 'رسالة تجريبية من بلّغ', title: 'الإشعارات تعمل!',
        lines: ['هذه رسالة تجريبية طلبتها من ملفك الشخصي. إن وصلتك، فهذه القناة جاهزة لتخبرك بكل جديد عن بلاغاتك.'],
        facts: [], link: `${origin}/app/profile`, linkLabel: 'إعدادات الإشعارات', sms: 'بلّغ: رسالة تجريبية. الإشعارات على جوالك تعمل!' };
  }
}
