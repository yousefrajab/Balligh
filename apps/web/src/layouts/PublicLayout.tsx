import { Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useSession } from '../auth/session';
import { buttonClass, cx, Logo, LanguageToggle, ThemeToggle } from '../components/ui';
import { InstallAppButton, InstallBanner } from '../components/install';
import { PageOutlet } from '../components/PageOutlet';
import { BackButton } from '../components/BackButton';
import { t } from '../i18n';

const links = [
  { to: '/', label: 'nav.home', end: true },
  { to: '/map', label: 'nav.map' },
  { to: '/stats', label: 'nav.stats' },
  { to: '/how-it-works', label: 'nav.how' },
  { to: '/organizations', label: 'nav.organizations' },
  { to: '/about', label: 'nav.about' },
  { to: '/faq', label: 'nav.faq' },
  { to: '/contact', label: 'nav.contact' },
];

/** Visitor-facing pages: top navigation, page content, footer. */
export function PublicLayout() {
  const { user } = useSession();
  // The menu belongs to the page it was opened on: navigating closes it without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const location = useLocation();
  const open = openOn === location.pathname;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenOn((typeof v === 'function' ? v(open) : v) ? location.pathname : null);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  const navCls = ({ isActive }: { isActive: boolean }) =>
    cx('rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300' : 'text-ink-2 hover:text-ink');

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3">{t('nav.skip')}</a>
      <header className="sticky top-0 z-40 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <BackButton className="-ms-2.5 max-sm:px-2" />
          <Logo narrow={location.pathname !== '/'} />
          <nav className="ms-6 hidden items-center gap-1 whitespace-nowrap xl:flex" aria-label={t('nav.menu')}>
            {links.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={navCls}>{t(l.label)}</NavLink>)}
          </nav>
          <div className="ms-auto flex items-center gap-1 sm:gap-2">
            {/* On phones the install offer is the banner at the bottom: the header keeps room for "back". */}
            <span className="contents max-sm:hidden"><InstallAppButton label={false} /></span>
            <LanguageToggle />
            <ThemeToggle />
            {user ? (
              <Link to="/app" className={buttonClass('primary', 'sm')}>{t('nav.dashboard')}</Link>
            ) : (
              <>
                <Link to="/login" className={cx(buttonClass('ghost', 'sm'), 'max-sm:hidden')}>{t('nav.login')}</Link>
                <Link to="/report" className={cx(buttonClass('primary', 'sm'), 'whitespace-nowrap')}>{t('nav.report')}</Link>
              </>
            )}
            <button type="button" className="flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2 xl:hidden"
              aria-label={t('nav.menu')} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>
        {open && (
          <nav className="border-t border-line px-4 py-3 xl:hidden" aria-label={t('nav.menu')}>
            <div className="flex flex-col gap-1">
              {links.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={navCls}>{t(l.label)}</NavLink>)}
              {!user && <NavLink to="/login" className={navCls}>{t('nav.login')}</NavLink>}
            </div>
          </nav>
        )}
      </header>

      <main id="main" className="flex-1">
        <PageOutlet />
      </main>
      <InstallBanner />

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[2fr_1fr_1fr]">
          <div className="space-y-3">
            <Logo />
            <p className="max-w-sm text-sm text-ink-2">{t('app.tagline')}</p>
          </div>
          <FooterGroup title={t('nav.about')} links={[['/about', 'nav.about'], ['/how-it-works', 'nav.how'], ['/organizations', 'nav.organizations'], ['/open-data', 'nav.openData'], ['/faq', 'nav.faq']]} />
          <FooterGroup title={t('nav.contact')} links={[['/contact', 'nav.contact'], ['/privacy', 'nav.privacy'], ['/terms', 'nav.terms']]} />
        </div>
        <div className="border-t border-line py-4 text-center text-sm text-muted">
          © {new Date().getFullYear()} {t('app.name')}
        </div>
      </footer>
    </div>
  );
}

function FooterGroup({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      <ul className="space-y-2 text-sm">
        {links.map(([to, label]) => (
          <li key={to}><Link to={to} className="text-ink-2 hover:text-brand-700 dark:hover:text-brand-300">{t(label)}</Link></li>
        ))}
      </ul>
    </div>
  );
}
