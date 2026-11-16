/**
 * The visitor's map of the whole platform: every step a report goes through, laid out in three lanes
 * (the reporter, Balligh's automatic steps, the responsible organization) so it is clear who does what.
 * On phones the lanes collapse into one column and each card names its lane.
 */
import type { ReportStatus } from '@balligh/shared';
import {
  ArrowLeft, Bell, Building2, Camera, ChevronDown, ClipboardCheck, Cpu, Eye, HardHat, Images, Layers, Link2, type LucideIcon,
  Repeat, Route, ShieldCheck, Sparkles, Star, User, WifiOff,
} from 'lucide-react';
import { StatusBadge } from '../../components/report';
import { numberFormat, tr } from '../../i18n';

type Lane = 0 | 1 | 2;

const LANES: { name: string; hint: string; Icon: LucideIcon; tint: string; chip: string; dot: string }[] = [
  {
    name: tr('المُبلّغ'), hint: tr('مواطن بحساب أو زائر بلا حساب'), Icon: User,
    tint: 'bg-sky-50/70 dark:bg-sky-950/20', chip: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200', dot: 'bg-sky-600',
  },
  {
    name: tr('بلّغ تلقائياً'), hint: tr('الذكاء الاصطناعي وقواعد النظام'), Icon: Cpu,
    tint: 'bg-violet-50/70 dark:bg-violet-950/20', chip: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200', dot: 'bg-violet-600',
  },
  {
    name: tr('الجهة المسؤولة'), hint: tr('البلدية أو الجمعية: المراجعون ومديرهم'), Icon: Building2,
    tint: 'bg-brand-50/70 dark:bg-brand-900/20', chip: 'bg-brand-100 text-brand-800 dark:bg-brand-800/60 dark:text-brand-100', dot: 'bg-brand-600',
  },
];

type Step = {
  lane: Lane; Icon: LucideIcon; title: string; points: string[];
  status?: ReportStatus[]; branches?: { label: string; note: string }[];
};

const STEPS: Step[] = [
  {
    lane: 0, Icon: Eye, title: tr('ترى مشكلة وتفتح بلّغ'),
    points: [
      tr('نفايات، أو تجمّع مياه، أو مصرف مسدود، أو ممر متضرر.'),
      tr('بحساب مجاني، أو كزائر دون تسجيل.'),
      tr('من الجوال أو الحاسوب، بالعربية أو الإنجليزية.'),
    ],
  },
  {
    lane: 0, Icon: Camera, title: tr('تصوّرها وتحدد مكانها'),
    points: [
      tr('حتى 4 صور ووصف قصير، أو تتحدث بصوتك فيُكتب الوصف عنك.'),
      tr('الموقع من GPS جوالك بدقة أمتار، أو تختاره على الخريطة.'),
      tr('إن انقطع الإنترنت يُحفظ البلاغ على جهازك ويُرسل وحده لاحقاً.'),
    ],
  },
  {
    lane: 1, Icon: Sparkles, title: tr('يحلّله الذكاء الاصطناعي'),
    points: [
      tr('يقرأ Gemini الصورة والوصف معاً.'),
      tr('يقترح نوع المشكلة وخطورتها ويكتب ملخصاً.'),
      tr('تؤكد الاقتراح أو تصححه قبل الإرسال.'),
    ],
  },
  {
    lane: 1, Icon: Layers, title: tr('يبحث عن بلاغ مشابه'),
    points: [
      tr('يقارن ببلاغات ضمن 150 متراً وآخر 14 يوماً.'),
      tr('إن وُجد مشابه يقترح عليك تأكيده بدل بلاغ جديد.'),
      tr('كل تأكيد يرفع أولوية المشكلة.'),
    ],
  },
  {
    lane: 1, Icon: Route, title: tr('يرتّبه ويوجّهه للجهة المسؤولة'),
    points: [
      tr('يحسب أولوية من 100: الخطورة، والتأكيدات، والحداثة، وحساسية المكان.'),
      tr('يصل إلى الجهة التي يقع المكان داخل حدود منطقتها.'),
      tr('تأخذ رقم بلاغ، والزائر يأخذ رابط متابعة سرياً.'),
    ],
    status: ['NEW'],
  },
  {
    lane: 2, Icon: ClipboardCheck, title: tr('يراجعه مراجع من الجهة'),
    points: [
      tr('يتحقق من الصور والموقع ويصحح التصنيف إن لزم.'),
      tr('يستطيع مراسلتك داخل البلاغ ليسأل عن التفاصيل.'),
      tr('ثم يقرر واحداً من ثلاثة:'),
    ],
    status: ['UNDER_REVIEW'],
    branches: [
      { label: tr('موثّق'), note: tr('يُنشر على الخريطة العامة بموقع تقريبي') },
      { label: tr('مكرر'), note: tr('يُربط ببلاغ أصلي عن المشكلة نفسها') },
      { label: tr('مرفوض'), note: tr('مع ذكر السبب لك') },
    ],
  },
  {
    lane: 2, Icon: HardHat, title: tr('تعالج الجهة المشكلة على الأرض'),
    points: [
      tr('يبدأ الفريق الميداني العمل، ويبقى البلاغ منشوراً.'),
      tr('يصلك إشعار بأن المعالجة جارية.'),
    ],
    status: ['VERIFIED', 'IN_PROGRESS'],
  },
  {
    lane: 2, Icon: Images, title: tr('تُثبت الحل وتُغلق البلاغ'),
    points: [
      tr('يصوّر المراجع المكان بعد الحل من الزاوية نفسها.'),
      tr('يقارن الذكاء الاصطناعي صورتي «قبل» و«بعد».'),
      tr('يُغلق البلاغ مع سبب واضح، ويبقى في السجل والتقارير.'),
    ],
    status: ['CLOSED'],
  },
  {
    lane: 0, Icon: Star, title: tr('تقيّم الحل'),
    points: [
      tr('خلال 30 يوماً من الإغلاق: هل حُلّت فعلاً؟'),
      tr('تعطي تقييماً من 5 نجوم وكلمة للفريق.'),
    ],
    branches: [
      { label: tr('لم تُحل؟'), note: tr('يُعاد فتح البلاغ ويرجع إلى الخطوة 7') },
    ],
  },
];

const RTL = () => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
/** Horizontal centre of a lane, in percent from the physical left edge. */
const laneX = (lane: Lane) => { const x = lane * 100 / 3 + 50 / 3; return RTL() ? 100 - x : x; };

export function JourneyMap() {
  return (
    <div>
      <Legend />
      <div className="relative mt-6 lg:grid lg:grid-cols-3">
        {LANES.map((l, i) => (
          <div key={l.name} aria-hidden
            className={`absolute inset-y-0 hidden w-1/3 rounded-2xl lg:block ${l.tint} ${['start-0', 'start-1/3', 'start-2/3'][i]}`} />
        ))}
        {LANES.map((l) => (
          <div key={l.name} className="relative hidden px-3 pt-4 pb-2 text-center lg:block">
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-bold ${l.chip}`}><l.Icon className="size-4" aria-hidden />{l.name}</span>
            <p className="mt-1 text-xs text-muted">{l.hint}</p>
          </div>
        ))}
        <ol className="relative lg:col-span-3 lg:grid lg:grid-cols-3 lg:pb-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="contents">
              <div className={`lg:px-3 ${['lg:col-start-1', 'lg:col-start-2', 'lg:col-start-3'][s.lane]}`}>
                <StepCard step={s} n={i + 1} />
              </div>
              {i < STEPS.length - 1 && <Connector from={s.lane} to={STEPS[i + 1].lane} />}
            </li>
          ))}
        </ol>
      </div>
      <AlongTheWay />
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm lg:hidden">
      {LANES.map((l) => (
        <span key={l.name} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${l.chip}`}><l.Icon className="size-4" aria-hidden />{l.name}</span>
      ))}
    </div>
  );
}

function StepCard({ step, n }: { step: Step; n: number }) {
  const lane = LANES[step.lane];
  return (
    <article className="relative rounded-card border border-line bg-surface p-4 shadow-sm">
      <div className="mb-2 flex items-start gap-3">
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${lane.dot}`}>{numberFormat.format(n)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-1.5 font-bold leading-6"><step.Icon className="size-4 shrink-0 text-ink-2" aria-hidden />{step.title}</h3>
          <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold lg:hidden ${lane.chip}`}><lane.Icon className="size-3" aria-hidden />{lane.name}</span>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm leading-6 text-ink-2">
        {step.points.map((p) => <li key={p} className="flex gap-2"><span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-muted" aria-hidden />{p}</li>)}
      </ul>
      {step.branches && (
        <div className="mt-3 space-y-1.5">
          {step.branches.map((b) => (
            <div key={b.label} className="flex items-start gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
              {step.lane === 0 ? <Repeat className="mt-1 size-3.5 shrink-0 text-signal-600" aria-hidden /> : <ArrowLeft className="mt-1 size-3.5 shrink-0 text-muted flip-ltr" aria-hidden />}
              <span><b>{b.label}</b>{' '}<span className="text-ink-2">{b.note}</span></span>
            </div>
          ))}
        </div>
      )}
      {step.status && (
        <p className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3 text-xs text-muted">
          {tr('الحالة التي تراها:')}{step.status.map((st, i) => <span key={st} className="inline-flex items-center gap-1.5">{i > 0 && <span aria-hidden>←</span>}<StatusBadge status={st} /></span>)}
        </p>
      )}
    </article>
  );
}

/** The arrow between two consecutive steps: straight down within a lane, an elbow when the lane changes. */
function Connector({ from, to }: { from: Lane; to: Lane }) {
  const x1 = laneX(from), x2 = laneX(to);
  return (
    <>
      <div className="mx-auto h-6 w-0.5 bg-line lg:hidden" aria-hidden />
      <div className="relative hidden lg:col-span-3 h-10 lg:block" aria-hidden>
        <svg className="absolute inset-0 size-full overflow-visible text-muted" viewBox="0 0 100 40" preserveAspectRatio="none">
          <path d={`M${x1} 0 V20 H${x2} V38`} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={from === to ? undefined : '5 4'} vectorEffect="non-scaling-stroke" />
        </svg>
        <ChevronDown className="absolute -bottom-1.5 size-4 -translate-x-1/2 text-muted" style={{ left: `${x2}%` }} />
      </div>
    </>
  );
}

/** What runs alongside every step, whoever is acting. */
function AlongTheWay() {
  const items: { Icon: LucideIcon; title: string; text: string }[] = [
    { Icon: Bell, title: tr('إشعار بكل تغيير'), text: tr('داخل الموقع، وعلى جوالك حتى لو كان الموقع مغلقاً إن فعّلت الإشعارات.') },
    { Icon: Link2, title: tr('متابعة من مكان واحد'), text: tr('صاحب الحساب من «بلاغاتي»، والزائر من رابط المتابعة السري.') },
    { Icon: ShieldCheck, title: tr('خصوصيتك محمية'), text: tr('لا يظهر اسمك ولا موقعك الدقيق ولا صور فيها أشخاص لغير المراجعين.') },
    { Icon: WifiOff, title: tr('يعمل مع إنترنت ضعيف'), text: tr('يُحفظ البلاغ على جهازك ويُرسل تلقائياً عند عودة الاتصال.') },
  ];
  return (
    <div className="mt-8 rounded-card border border-dashed border-line p-5">
      <h3 className="mb-4 text-center font-bold">{tr('طوال الرحلة')}</h3>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ Icon, title, text }) => (
          <div key={title} className="flex gap-3">
            <Icon className="mt-0.5 size-5 shrink-0 text-brand-600 dark:text-brand-400" aria-hidden />
            <div><p className="font-semibold">{title}</p><p className="mt-0.5 text-sm leading-6 text-ink-2">{text}</p></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Who is who on the platform: the four kinds of account. */
export function RolesGrid() {
  const roles: { Icon: LucideIcon; title: string; who: string; does: string[] }[] = [
    { Icon: User, title: tr('المواطن'), who: tr('أي شخص، بحساب أو دونه'), does: [tr('يُبلّغ ويتابع بلاغاته'), tr('يؤكد بلاغات جيرانه'), tr('يقيّم الحل أو يعيد فتح البلاغ')] },
    { Icon: ClipboardCheck, title: tr('المراجع'), who: tr('موظف في البلدية أو الجمعية'), does: [tr('يراجع بلاغات مناطق جهته فقط'), tr('يوثّق أو يرفض أو يربط المكرر'), tr('يتابع المعالجة ويغلق بصور «بعد»')] },
    { Icon: Building2, title: tr('مدير الجهة'), who: tr('رئيس فريق البلدية أو الجمعية'), does: [tr('كل ما يفعله المراجع'), tr('يدعو المراجعين ويرسم حدود المناطق'), tr('يقرأ الإحصائيات والملخص الأسبوعي')] },
    { Icon: ShieldCheck, title: tr('مدير المنصة'), who: tr('فريق بلّغ'), does: [tr('يضيف الجهات ويدير الحسابات'), tr('يضبط الفئات والإعدادات'), tr('يتولى البلاغات خارج كل المناطق')] },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {roles.map(({ Icon, title, who, does }) => (
        <article key={title} className="rounded-card border border-line bg-surface p-5">
          <Icon className="mb-3 size-7 text-brand-600 dark:text-brand-400" aria-hidden />
          <h3 className="text-lg font-bold">{title}</h3>
          <p className="text-sm text-muted">{who}</p>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
            {does.map((d) => <li key={d} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" aria-hidden />{d}</li>)}
          </ul>
        </article>
      ))}
    </div>
  );
}
