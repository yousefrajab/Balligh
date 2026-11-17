/**
 * The home page below the map: live numbers with charts, how a report travels (illustrated), the
 * problem types people report, why it can be trusted, and an invitation to organizations.
 */
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft, BellRing, Building2, Camera, CheckCircle2, ClipboardCheck, HeartHandshake, Lock, MapPinned, ShieldCheck, Sparkles, UserCheck, WifiOff,
} from 'lucide-react';
import { Link } from 'react-router';
import type { Analytics } from '../../components/analytics';
import { CategoryIcon } from '../../components/categoryIcon';
import { DonutChart, Sparkline } from '../../components/charts';
import { HeroIllustration } from '../../components/illustrations';
import { buttonClass, cx } from '../../components/ui';
import { get } from '../../lib/api';
import type { Category } from '../../lib/reports';
import { categoryName, numberFormat, tr } from '../../i18n';

type Summary = { reports: number; verified: number; closed: number; organizations: number; areas: number };

export function HomeSections({ summary }: { summary?: Summary }) {
  const stats = useQuery({ queryKey: ['public', 'stats', 'home'], queryFn: () => get<Analytics & { received: number }>('/public/stats'), staleTime: 60_000 });
  const cats = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories'), staleTime: 5 * 60_000 });
  const icons = new Map((cats.data?.categories ?? []).map((c) => [c.code, c.icon]));

  return (
    <>
      <ImpactBand summary={summary} stats={stats.data} icons={icons} />
      <Journey />
      <CategoriesGallery categories={cats.data?.categories ?? []} counts={new Map((stats.data?.byCategory ?? []).map((c) => [c.code, c.count]))} />
      <Trust />
      <JoinCta />
    </>
  );
}

// ───────── Live numbers ─────────

function ImpactBand({ summary, stats, icons }: { summary?: Summary; stats?: Analytics; icons: Map<string, string> }) {
  const series = stats?.series.map((p) => p.received) ?? [];
  const closedShare = summary && summary.reports ? Math.round((summary.closed / summary.reports) * 100) : null;
  return (
    <section className="relative overflow-hidden bg-brand-800 text-white dark:bg-brand-900">
      <div className="bg-dots absolute inset-0 opacity-60" aria-hidden />
      <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-brand-200">{tr('أرقام حيّة من الميدان')}</p>
            <h2 className="mt-1 text-3xl font-bold">{tr('ما يحدث في الأحياء ومواقع النزوح الآن')}</h2>
          </div>
          <Link to="/stats" className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15">
            {tr('كل الإحصائيات')}<ArrowLeft className="flip-ltr size-4" />
          </Link>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="grid grid-cols-2 gap-3">
            <Number label={tr('مشكلة منشورة على الخريطة')} value={summary?.reports} Icon={MapPinned} />
            <Number label={tr('تم حلّها')} value={summary?.closed} Icon={CheckCircle2} hint={closedShare !== null ? tr('{0}% من المنشور', numberFormat.format(closedShare)) : undefined} />
            <Number label={tr('منظمة تتابع')} value={summary?.organizations} Icon={Building2} />
            <Number label={tr('منطقة مغطّاة')} value={summary?.areas} Icon={ShieldCheck} />
            <div className="col-span-2 rounded-card bg-white/[0.07] p-4 ring-1 ring-white/10">
              <p className="mb-1 text-sm text-brand-100">{tr('البلاغات المنشورة خلال آخر 90 يوماً')}</p>
              {series.length > 1 ? <Sparkline values={series} color="#9fe1bf" className="h-16" /> : <div className="h-16" />}
            </div>
          </div>
          <div className="rounded-card bg-white p-5 text-ink ring-1 ring-white/10 dark:bg-surface">
            {stats && stats.byCategory.length > 0 ? (
              <DonutChart title={tr('أكثر ما يبلّغ عنه الناس')} centerLabel={tr('بلاغاً')}
                slices={stats.byCategory.slice(0, 6).map((c) => ({ key: c.code, label: categoryName(c) ?? c.code, value: c.count, color: c.color }))} />
            ) : <p className="text-sm text-muted">{tr('لا بيانات بعد.')}</p>}
            {stats && stats.byCategory[0] && (
              <p className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-sm text-ink-2">
                <CategoryIcon icon={icons.get(stats.byCategory[0].code)} color={stats.byCategory[0].color} size="sm" />
                {tr('الأكثر تكراراً: «{0}»', categoryName(stats.byCategory[0]) ?? '')}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function Number({ label, value, Icon, hint }: { label: string; value?: number; Icon: typeof MapPinned; hint?: string }) {
  return (
    <div className="rounded-card bg-white/[0.07] p-4 ring-1 ring-white/10">
      <Icon className="mb-2 size-5 text-brand-200" aria-hidden />
      <p className="text-3xl font-bold tabular-nums">{value === undefined ? '—' : numberFormat.format(value)}</p>
      <p className="text-sm text-brand-100">{label}</p>
      {hint && <p className="mt-0.5 text-xs text-brand-200">{hint}</p>}
    </div>
  );
}

// ───────── How a report travels ─────────

function Journey() {
  const steps = [
    { Icon: Camera, title: tr('صوّر وحدّد المكان'), text: tr('صورة ووصف قصير، أو تحدّث بصوتك، والموقع من GPS جوالك بدقة أمتار.'), tint: 'bg-signal-50 text-signal-600 dark:bg-signal-700/20' },
    { Icon: Sparkles, title: tr('يُصنَّف ويُرتَّب'), text: tr('يقترح الذكاء الاصطناعي النوع والخطورة، ويُجمع ما يتكرر عن المكان نفسه.'), tint: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-300' },
    { Icon: ClipboardCheck, title: tr('تراجعه الجهة المسؤولة'), text: tr('بلدية أو جمعية أو لجنة المخيم، فتوثّقه وتتابعه حتى الحل.'), tint: 'bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-300' },
    { Icon: BellRing, title: tr('تصلك كل خطوة'), text: tr('على الموقع والبريد وتيليجرام: وُثّق، بدأ العمل، تم الحل.'), tint: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300' },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">{tr('كيف يعمل؟')}</p>
          <h2 className="mt-1 text-3xl font-bold leading-tight">{tr('من صورة على جوالك إلى حل على الأرض')}</h2>
          <p className="mt-3 max-w-xl leading-7 text-ink-2">{tr('لا يُنشر شيء دون مراجعة، ولا يظهر اسمك ولا موقعك الدقيق لأحد غير المراجعين.')}</p>
          <ol className="relative mt-8 space-y-6 before:absolute before:inset-y-5 before:start-[1.375rem] before:w-px before:border-s-2 before:border-dashed before:border-line">
            {steps.map(({ Icon, title, text, tint }, i) => (
              <li key={title} className="relative flex gap-4 animate-rise" style={{ animationDelay: `${i * 90}ms` }}>
                <span className={cx('relative flex size-11 shrink-0 items-center justify-center rounded-xl ring-4 ring-canvas', tint)}><Icon className="size-5" /></span>
                <span>
                  <span className="block font-semibold">{numberFormat.format(i + 1)}. {title}</span>
                  <span className="mt-0.5 block text-sm leading-6 text-ink-2">{text}</span>
                </span>
              </li>
            ))}
          </ol>
          <Link to="/how-it-works" className="mt-8 inline-flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-300">{tr('الرحلة كاملة خطوة بخطوة')}{' '}<ArrowLeft className="flip-ltr size-4" /></Link>
        </div>
        <HeroIllustration className="mx-auto max-w-xl" />
      </div>
    </section>
  );
}

// ───────── Problem types ─────────

function CategoriesGallery({ categories, counts }: { categories: Category[]; counts: Map<string, number> }) {
  if (!categories.length) return null;
  return (
    <section className="border-y border-line bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-2xl font-bold">{tr('ماذا يمكنك أن تبلّغ عنه؟')}</h2>
        <p className="mt-1 text-ink-2">{tr('أي مشكلة خدمية أو بيئية في مكان سكنك. اضغط نوعاً لترى بلاغاته على الخريطة.')}</p>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {categories.map((c) => (
            <Link key={c.code} to={`/map?category=${c.code}`}
              className="group flex flex-col gap-3 rounded-card border border-line bg-canvas/40 p-4 transition hover:-translate-y-0.5 hover:border-transparent hover:bg-surface hover:shadow-lift">
              <CategoryIcon icon={c.icon} color={c.color} size="lg" />
              <span className="font-semibold leading-snug">{categoryName(c)}</span>
              <span className="text-xs text-muted">{counts.get(c.code) ? tr('{0} بلاغ منشور', numberFormat.format(counts.get(c.code)!)) : tr('لا بلاغات منشورة بعد')}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

// ───────── Trust ─────────

function Trust() {
  const items = [
    { Icon: Lock, title: tr('خصوصيتك أولاً'), text: tr('موقع تقريبي على الخريطة العامة، ولا اسم ولا وجوه.') },
    { Icon: UserCheck, title: tr('مراجعة بشرية'), text: tr('الذكاء الاصطناعي يقترح، والإنسان يقرر قبل النشر.') },
    { Icon: WifiOff, title: tr('يعمل مع إنترنت ضعيف'), text: tr('يُحفظ البلاغ على جوالك ويُرسل حين يعود الاتصال.') },
    { Icon: HeartHandshake, title: tr('مجاني للجميع'), text: tr('للسكان والبلديات والجمعيات ولجان المخيمات.') },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ Icon, title, text }) => (
          <div key={title} className="rounded-card border border-line bg-surface p-5 shadow-card">
            <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Icon className="size-5" /></span>
            <p className="font-semibold">{title}</p>
            <p className="mt-1 text-sm leading-6 text-ink-2">{text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ───────── For organizations ─────────

function JoinCta() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <div className="relative overflow-hidden rounded-[1.5rem] bg-gradient-to-l from-brand-700 to-brand-600 p-8 text-white sm:p-10">
        <div className="bg-dots absolute inset-0 opacity-50" aria-hidden />
        <Building2 className="absolute -bottom-6 end-6 size-40 text-white/10" aria-hidden />
        <div className="relative max-w-2xl">
          <h2 className="text-2xl font-bold sm:text-3xl">{tr('بلدية أو جمعية أو لجنة مخيم؟')}</h2>
          <p className="mt-2 leading-7 text-brand-50">{tr('استقبل بلاغات مناطقك مرتبة حسب الأولوية، مع صور وموقع دقيق، وتقارير جاهزة للطباعة وExcel، وتنبيهات فورية للبلاغات العاجلة.')}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/contact" className={cx(buttonClass('secondary', 'lg'), 'border-0')}>{tr('انضم كمنظمة')}</Link>
            <Link to="/organizations" className="inline-flex h-12 items-center rounded-xl px-5 font-semibold text-white ring-1 ring-white/40 hover:bg-white/10">{tr('الجهات المشاركة')}</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
