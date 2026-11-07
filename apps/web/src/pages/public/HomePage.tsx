import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft, BellRing, Camera, CopyCheck, Gauge, Layers, MapPinned, ShieldCheck, Sparkles, WifiOff, type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { buttonClass } from '../../components/ui';
import { get } from '../../lib/api';
import { numberFormat, t } from '../../i18n';

type Summary = { reports: number; verified: number; closed: number; organizations: number; areas: number };
type Category = { id: number; code: string; nameAr: string; color: string };

const steps = [
  { Icon: Camera, title: 'صوّر وصِف', text: 'التقط صورة للمشكلة واكتب وصفاً قصيراً بكلماتك.' },
  { Icon: MapPinned, title: 'حدّد الموقع', text: 'من GPS هاتفك أو بالنقر على الخريطة.' },
  { Icon: Sparkles, title: 'تحليل ذكي', text: 'يقترح Gemini التصنيف ودرجة الخطورة ويلخّص البلاغ.' },
  { Icon: BellRing, title: 'تابِع الحالة', text: 'يُراجَع البلاغ ويُوثّق، وتصلك إشعارات بكل تغيير.' },
];

const features: { Icon: LucideIcon; title: string; text: string }[] = [
  { Icon: Sparkles, title: 'تصنيف بالذكاء الاصطناعي', text: 'تحليل الصورة والوصف معاً لاقتراح نوع المشكلة وخطورتها، مع مراجعة بشرية قبل الاعتماد.' },
  { Icon: Layers, title: 'خريطة تفاعلية', text: 'كل البلاغات على خريطة واحدة مع التصفية حسب الفئة والحالة والتاريخ والمنطقة.' },
  { Icon: CopyCheck, title: 'كشف التكرار', text: 'مقارنة البلاغ الجديد بما سبقه حسب المسافة والزمن والنص والصورة، لتجميع البلاغات عن المشكلة نفسها.' },
  { Icon: Gauge, title: 'ترتيب الأولويات', text: 'درجة أولوية واضحة المعايير تساعد المنظمات على البدء بالأخطر والأحدث والأكثر تأكيداً.' },
  { Icon: ShieldCheck, title: 'خصوصية أولاً', text: 'لا تُعرض هوية المُبلّغ ولا موقعه الدقيق للعامة، وتُزال بيانات الموقع من الصور.' },
  { Icon: WifiOff, title: 'يعمل مع اتصال ضعيف', text: 'احفظ البلاغ على جهازك عند انقطاع الإنترنت، ويُرسل تلقائياً عند عودة الاتصال.' },
];

export function HomePage() {
  const summary = useQuery({ queryKey: ['public', 'summary'], queryFn: () => get<Summary>('/public/stats/summary') });
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });

  const stats = [
    { label: 'بلاغ منشور', value: summary.data?.reports },
    { label: 'بلاغ موثّق', value: summary.data?.verified },
    { label: 'مشكلة أُغلقت', value: summary.data?.closed },
    { label: 'منظمة مشاركة', value: summary.data?.organizations },
  ];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_var(--color-brand-100),_transparent_60%)] dark:bg-[radial-gradient(ellipse_at_top,_rgba(20,184,166,.18),_transparent_60%)]" />
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-sm font-medium text-brand-800 dark:border-brand-800 dark:bg-brand-900/40 dark:text-brand-200">
              <Sparkles className="size-4" /> مدعوم بالذكاء الاصطناعي
            </span>
            <h1 className="text-4xl leading-tight font-bold sm:text-5xl">
              شاهدت مشكلة في حيّك أو مخيمك؟ <span className="text-brand-600 dark:text-brand-400">بلّغ عنها</span> في دقيقة.
            </h1>
            <p className="max-w-xl text-lg text-ink-2">
              تراكم النفايات، تجمّع المياه، انسداد المصارف، تضرّر الممرات… صوّرها وحدّد موقعها، ونحن ننظّمها ونحلّلها ونعرضها
              لتتابعها المنظمات المسؤولة.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/app/reports/new" className={buttonClass('primary', 'lg')}>{t('nav.report')}</Link>
              <Link to="/how-it-works" className={buttonClass('secondary', 'lg')}>
                {t('nav.how')} <ArrowLeft className="size-5" />
              </Link>
            </div>
          </div>
          <HeroIllustration />
        </div>
      </section>

      {/* Live numbers */}
      <section className="border-y border-line bg-surface">
        <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-10 sm:px-6 md:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="text-center">
              <dd className="text-3xl font-bold text-brand-700 tabular-nums dark:text-brand-300">
                {s.value === undefined ? '—' : numberFormat.format(s.value)}
              </dd>
              <dt className="mt-1 text-sm text-ink-2">{s.label}</dt>
            </div>
          ))}
        </dl>
      </section>

      {/* Steps */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <SectionTitle title="كيف يعمل بلّغ؟" subtitle="أربع خطوات من رؤية المشكلة إلى متابعتها." />
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ Icon, title, text }, i) => (
            <li key={title} className="relative rounded-card border border-line bg-surface p-6">
              <span className="absolute top-5 end-5 text-4xl font-bold text-surface-2 dark:text-line" aria-hidden>{numberFormat.format(i + 1)}</span>
              <span className="mb-4 flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
                <Icon className="size-6" />
              </span>
              <h3 className="text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Categories */}
      <section className="bg-surface py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionTitle title="ماذا يمكنك أن تبلّغ عنه؟" subtitle="فئات المشكلات التي يتعرّف عليها النظام، ويمكن للإدارة إضافة غيرها." />
          <ul className="flex flex-wrap justify-center gap-3">
            {(categories.data?.categories ?? []).map((c) => (
              <li key={c.id} className="flex items-center gap-2 rounded-full border border-line bg-canvas px-4 py-2">
                <span className="size-3 rounded-full" style={{ background: c.color }} aria-hidden />
                {c.nameAr}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <SectionTitle title="أكثر من مجرد نموذج شكوى" subtitle="منصة تجمع التوثيق الجغرافي والتحليل الذكي والمتابعة في مكان واحد." />
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {features.map(({ Icon, title, text }) => (
            <article key={title} className="rounded-card border border-line bg-surface p-6 transition hover:border-brand-300 hover:shadow-md">
              <Icon className="mb-4 size-8 text-brand-600 dark:text-brand-400" />
              <h3 className="text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Organizations CTA */}
      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
        <div className="flex flex-col items-start gap-6 rounded-3xl bg-gradient-to-br from-brand-800 to-brand-600 p-8 text-white sm:p-12 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <h2 className="text-3xl font-bold">هل تمثّل بلدية أو جمعية أو لجنة مخيم؟</h2>
            <p className="text-lg text-white/85">
              انضم إلى بلّغ لتستقبل بلاغات مناطقك مرتبة حسب الأولوية، وتراجعها وتوثّقها، وتحصل على تقارير واضحة عن احتياجات الناس.
            </p>
          </div>
          <Link to="/contact" className="inline-flex h-12 items-center rounded-xl bg-white px-6 font-semibold text-brand-800 hover:bg-brand-50">
            تواصل معنا
          </Link>
        </div>
      </section>
    </>
  );
}

export function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mx-auto mb-12 max-w-2xl text-center">
      <h2 className="text-3xl font-bold">{title}</h2>
      {subtitle && <p className="mt-3 text-lg text-ink-2">{subtitle}</p>}
    </div>
  );
}

/** Decorative mock of a report card on a map (pure CSS, no image files). */
function HeroIllustration() {
  const pins = [
    { top: '22%', start: '18%', color: '#b45309' }, { top: '48%', start: '62%', color: '#0284c7' },
    { top: '70%', start: '30%', color: '#dc2626' }, { top: '30%', start: '75%', color: '#ca8a04' },
  ];
  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-lg" aria-hidden>
      <div className="absolute inset-0 overflow-hidden rounded-3xl border border-line bg-surface shadow-xl">
        <div className="absolute inset-0 opacity-60 [background-image:linear-gradient(var(--line)_1px,transparent_1px),linear-gradient(90deg,var(--line)_1px,transparent_1px)] [background-size:32px_32px]" />
        <div className="absolute inset-x-0 top-1/2 h-6 -rotate-6 bg-surface-2" />
        <div className="absolute inset-y-0 start-1/3 w-5 rotate-3 bg-surface-2" />
        {pins.map((p, i) => (
          <span key={i} className="absolute flex size-8 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full border-4 border-white text-white shadow-lg"
            style={{ top: p.top, insetInlineStart: p.start, background: p.color }}>
            <span className="size-2 rounded-full bg-white" />
          </span>
        ))}
      </div>
      <div className="absolute -bottom-6 end-4 w-64 max-w-[85%] rounded-2xl border border-line bg-surface p-4 shadow-xl">
        <div className="mb-2 flex items-center justify-between">
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">تراكم النفايات</span>
          <span className="text-xs text-muted">منذ ساعتين</span>
        </div>
        <p className="text-sm font-medium">نفايات متراكمة قرب مدخل المخيم الشمالي</p>
        <div className="mt-3 flex items-center gap-2 text-xs text-ink-2">
          <Sparkles className="size-4 text-brand-600" /> ثقة التصنيف 92% · خطورة عالية
        </div>
      </div>
    </div>
  );
}
