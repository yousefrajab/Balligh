import { Camera, Map, ScanSearch, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { BrandMark } from '../components/brand';
import { Logo, LanguageToggle, ThemeToggle } from '../components/ui';
import { PageOutlet } from '../components/PageOutlet';
import { BackButton } from '../components/BackButton';
import { HeroIllustration } from '../components/illustrations';
import { t, tr } from '../i18n';

const points = [
  { Icon: Camera, text: tr('صوّر المشكلة وصِفها بكلماتك') },
  { Icon: ScanSearch, text: tr('يُصنَّف البلاغ ويراجعه مختص من المنظمة المسؤولة') },
  { Icon: Map, text: tr('يظهر البلاغ على الخريطة لتتابعه المنظمات') },
  { Icon: ShieldCheck, text: tr('هويتك وموقعك الدقيق لا يظهران للعامة') },
];

/** Sign-in, sign-up and password pages: brand panel + form. */
export function AuthLayout() {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      <aside className="relative hidden overflow-hidden bg-brand-800 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        {/* soft light, not shapes: two blurred glows and a faint dot grid */}
        <div className="pointer-events-none absolute -top-40 -start-24 size-[34rem] rounded-full bg-brand-500/40 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-48 -end-32 size-[30rem] rounded-full bg-signal-500/20 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1.2px)] [background-size:22px_22px]" aria-hidden />

        <div className="relative flex flex-1 flex-col px-10 py-8 xl:px-14">
          <Link to="/" className="inline-flex w-fit items-center gap-2.5 rounded-2xl bg-white py-1.5 ps-1.5 pe-4 font-bold text-brand-800 shadow-lg" aria-label={t('app.name')}>
            <BrandMark className="size-8" />
            <span className="text-lg">{t('app.name')}</span>
          </Link>

          <div className="my-auto py-6">
            <div className="relative mx-auto max-w-[19rem] [@media(min-height:820px)]:max-w-sm">
              <div className="absolute inset-x-6 -bottom-4 top-6 rounded-[2rem] bg-white/10" aria-hidden />
              <div className="relative rounded-[2rem] bg-[#f6f3ea] p-4 dark:bg-surface shadow-2xl ring-1 ring-white/20">
                <HeroIllustration />
              </div>
            </div>

            <h2 className="mx-auto mt-9 max-w-lg text-center text-3xl leading-snug font-bold text-balance">{t('app.tagline')}</h2>
            <ul className="mx-auto mt-6 grid max-w-lg grid-cols-2 gap-2.5">
              {points.map(({ Icon, text }) => (
                <li key={text} className="flex items-center gap-2.5 rounded-2xl bg-white/[0.07] p-2.5 text-sm leading-snug text-white/90 ring-1 ring-white/10 backdrop-blur-sm">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/15"><Icon className="size-[18px]" /></span>
                  {text}
                </li>
              ))}
            </ul>
          </div>

          <p className="text-center text-sm text-white/60">{tr('مجاني للجميع')} · {tr('للسكان والبلديات والجمعيات ولجان المخيمات.')}</p>
        </div>
      </aside>

      <main className="relative flex flex-col p-4 sm:p-8">
        <div className="flex items-center justify-between gap-2">
          <BackButton className="-ms-2.5" />
          <div className="lg:hidden"><Logo /></div>
          <div className="ms-auto flex items-center gap-1"><LanguageToggle /><ThemeToggle /></div>
        </div>
        <div className="mx-auto my-auto w-full max-w-md py-10">
          <PageOutlet />
        </div>
      </main>
    </div>
  );
}
