import { Camera, Map, ScanSearch, ShieldCheck } from 'lucide-react';
import { Logo, LanguageToggle, ThemeToggle } from '../components/ui';
import { PageOutlet } from '../components/PageOutlet';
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
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -bottom-32 -end-32 size-96 rounded-full border-[56px] border-white/10" aria-hidden />
        <div className="[&_a]:text-white [&_span:first-child]:bg-white [&_span:first-child]:text-brand-700"><Logo /></div>
        <div className="my-auto max-w-md space-y-6">
          <h2 className="text-4xl leading-tight font-bold">{t('app.tagline')}</h2>
          <ul className="space-y-4">
            {points.map(({ Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-lg text-white/90">
                <span className="flex size-10 items-center justify-center rounded-xl bg-white/15"><Icon className="size-5" /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="flex flex-col p-4 sm:p-8">
        <div className="flex items-center justify-between">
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
