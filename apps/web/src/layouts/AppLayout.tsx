import { BarChart3, Bell, ChevronDown, Building2, ClipboardCheck, Copy, FileText, FlaskConical, HeartPulse, Home, Inbox, LayoutDashboard, ListChecks, LogOut, Map, Menu, MessagesSquare, PlusCircle, ScrollText, Settings, ShieldAlert, Tags, Trash2, type LucideIcon, User, Users, X } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useSession } from '../auth/session';
import { cx, Logo, LanguageToggle, ThemeToggle } from '../components/ui';
import { PageOutlet } from '../components/PageOutlet';
import { BackButton } from '../components/BackButton';
import { OutboxBanner } from '../components/outbox';
import { InstallAppButton } from '../components/install';
import { t, tr } from '../i18n';
import { NotificationBell } from '../pages/app/NotificationsPage';
import { useChatUnread, unreadLabel } from '../components/chat';
import { useLiveEvents } from '../lib/chat';

type Item = { to: string; label: string; Icon: LucideIcon; ready?: boolean; badge?: number };
type Group = { key: string; title: string; Icon: LucideIcon; items: Item[] };

/** Signed-in area: sidebar with the sections each role can use (items not built yet are shown as "soon"). */
export function AppLayout() {
  const session = useSession();
  const location = useLocation();
  // The menu belongs to the page it was opened on: navigating closes it without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === location.pathname;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenOn((typeof v === 'function' ? v(open) : v) ? location.pathname : null);
  useLiveEvents(!!session.user);
  const chatUnread = useChatUnread(!!session.user);

  const account: Group = {
      key: 'account', title: tr('حسابي'), Icon: User,
      items: [
        { to: '/app', label: tr('لوحتي'), Icon: LayoutDashboard, ready: true },
        { to: '/app/reports/new', label: tr('بلاغ جديد'), Icon: PlusCircle, ready: true },
        { to: '/app/reports', label: tr('بلاغاتي'), Icon: FileText, ready: true },
        { to: '/map', label: tr('الخريطة العامة'), Icon: Map, ready: true },
        { to: '/app/messages', label: tr('المحادثات'), Icon: MessagesSquare, ready: true, badge: chatUnread.data?.total },
        { to: '/app/notifications', label: tr('الإشعارات'), Icon: Bell, ready: true },
        { to: '/app/profile', label: tr('الملف الشخصي'), Icon: User, ready: true },
      ],
  };
  const groups: Group[] = [];
  if (session.isReviewer) {
    groups.push({
      key: 'review',
      // A system admin with no organization oversees the reports; the teams do the reviewing.
      title: session.isAdmin && !session.user!.memberships.length ? tr('الإشراف على البلاغات') : tr('المراجعة'),
      Icon: ClipboardCheck,
      items: [
        { to: '/app/review', label: tr('قائمة المراجعة'), Icon: ClipboardCheck, ready: true },
        { to: '/app/review/duplicates', label: tr('البلاغات المكررة'), Icon: Copy, ready: true },
        { to: '/app/review/map', label: tr('خريطة العمليات'), Icon: Map, ready: true },
        { to: '/app/review/health', label: tr('الإنذار المبكر'), Icon: HeartPulse, ready: true },
      ],
    });
  }
  for (const org of session.adminOrgs) {
    groups.push({
      key: `org-${org.organizationId}`,
      title: session.adminOrgs.length > 1 ? org.organizationName : tr('المنظمة'),
      Icon: Building2,
      items: [
        { to: `/app/org/${org.organizationId}`, label: tr('لوحة المنظمة'), Icon: Building2, ready: true },
        { to: `/app/org/${org.organizationId}/members`, label: tr('الأعضاء'), Icon: Users, ready: true },
        { to: `/app/org/${org.organizationId}/areas`, label: tr('المناطق'), Icon: Map, ready: true },
        { to: `/app/org/${org.organizationId}/reports`, label: tr('تقارير المنظمة'), Icon: BarChart3, ready: true },
      ],
    });
  }
  if (session.isAdmin) {
    groups.unshift({
      key: 'admin',
      title: tr('إدارة النظام'),
      Icon: Settings,
      items: [
        { to: '/app/admin', label: tr('لوحة النظام'), Icon: LayoutDashboard, ready: true },
        { to: '/app/admin/users', label: tr('المستخدمون'), Icon: Users, ready: true },
        { to: '/app/admin/organizations', label: tr('المنظمات'), Icon: Building2, ready: true },
        { to: '/app/admin/categories', label: tr('فئات المشكلات'), Icon: Tags, ready: true },
        { to: '/app/admin/reports', label: tr('كل البلاغات'), Icon: ListChecks, ready: true },
        { to: '/app/admin/trash', label: tr('سلة المحذوفات'), Icon: Trash2, ready: true },
        { to: '/app/admin/audit', label: tr('سجل العمليات'), Icon: ScrollText, ready: true },
        { to: '/app/admin/analytics', label: tr('التقارير والإحصاءات'), Icon: BarChart3, ready: true },
        { to: '/app/admin/experiments', label: tr('التجربة البحثية'), Icon: FlaskConical, ready: true },
        { to: '/app/admin/messages', label: tr('رسائل التواصل'), Icon: Inbox, ready: true },
        { to: '/app/admin/settings', label: tr('الإعدادات'), Icon: Settings, ready: true },
      ],
    });
  }

  groups.push(account);

  const user = session.user!;
  const roleLabel = session.isAdmin
    ? t('roles.ADMIN')
    : user.memberships.length
      ? `${t(`roles.${user.memberships[0].role}`)} · ${user.memberships[0].organizationName}`
      : t('roles.USER');

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-line px-5">
        <Logo to="/" />
        <button className="flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 lg:hidden" onClick={() => setOpen(false)} aria-label={t('nav.menu')}>
          <X className="size-5" />
        </button>
      </div>
      <Link to="/app/profile" className="m-4 flex items-center gap-3 rounded-xl bg-surface-2 p-3 hover:bg-brand-50 dark:hover:bg-brand-900/30">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-600 font-semibold text-white">{user.name.trim().charAt(0)}</span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{user.name}</span>
          <span className="block truncate text-xs text-brand-700 dark:text-brand-300">{roleLabel}</span>
        </span>
      </Link>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-6" aria-label={t('nav.menu')}>
        {groups.map((g) => <NavGroup key={g.key} group={g} single={groups.length === 1} pathname={location.pathname} />)}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen lg:ps-72">
      <aside className="fixed inset-y-0 start-0 z-40 hidden w-72 border-e border-line bg-surface lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 start-0 w-72 bg-surface shadow-xl">{sidebar}</aside>
        </div>
      )}

      <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line bg-surface/85 px-4 backdrop-blur sm:px-6">
        <button className="flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2 lg:hidden" onClick={() => setOpen(true)} aria-label={t('nav.menu')}>
          <Menu className="size-5" />
        </button>
        <BackButton />
        <Link to="/" className="flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2" title={t('nav.home')} aria-label={t('nav.home')}>
          <Home className="size-5" />
        </Link>
        <div className="ms-auto flex items-center gap-1">
          <InstallAppButton />
          <NotificationBell />
          <LanguageToggle />
          <ThemeToggle />
          <button
            onClick={async () => { await session.logout(); window.location.replace('/'); }} // a fresh page load: nothing of the session survives in memory
            className="flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <LogOut className="size-5" /> <span className="hidden sm:inline">{t('nav.logout')}</span>
          </button>
        </div>
      </header>
      <OutboxBanner />
      {session.user?.twoFactorSetupRequired && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100" role="status">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1">
            <ShieldAlert className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">{tr('لحماية بلاغات الناس، أدوات فريق العمل تحتاج التحقق بخطوتين. فعّله مرة واحدة ويعود كل شيء.')}</span>
            <Link to="/app/profile#two-factor" className="font-semibold underline">{tr('فعّله الآن')}</Link>
          </div>
        </div>
      )}

      <main id="main" className="mx-auto max-w-6xl p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8">
        <PageOutlet />
      </main>

      <BottomNav chatUnread={chatUnread.data?.total ?? 0} />
    </div>
  );
}

/**
 * Phones: the five things a reporter does, one thumb away (design direction A, "field tool").
 * The middle button is the main action. Hidden on large screens, where the sidebar is enough.
 */
function BottomNav({ chatUnread }: { chatUnread: number }) {
  const item = ({ isActive }: { isActive: boolean }) =>
    cx('flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-brand-700 dark:text-brand-300' : 'text-muted');
  return (
    <nav aria-label={tr('التنقل السريع')}
      className="no-print fixed inset-x-0 bottom-0 z-40 flex h-16 items-stretch border-t border-line bg-surface/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <NavLink to="/" end className={item}><Map className="size-5" />{' '}{tr('الخريطة')}</NavLink>
      <NavLink to="/app/reports" end className={item}><FileText className="size-5" />{' '}{tr('بلاغاتي')}</NavLink>
      <NavLink to="/app/reports/new" aria-label={tr('بلاغ جديد')} className="-mt-5 flex flex-1 items-start justify-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-brand-700 text-white shadow-lg ring-4 ring-canvas dark:bg-brand-500">
          <PlusCircle className="size-7" />
        </span>
      </NavLink>
      <NavLink to="/app/messages" className={item}>
        <span className="relative"><MessagesSquare className="size-5" />
          {chatUnread > 0 && <span className="absolute -top-1.5 -end-2 rounded-full bg-signal-500 px-1 text-[10px] font-bold leading-4 text-white">{unreadLabel(chatUnread)}</span>}
        </span>{' '}{tr('المحادثات')}
      </NavLink>
      <NavLink to="/app" end className={item}><User className="size-5" />{' '}{tr('حسابي')}</NavLink>
    </nav>
  );
}

const COLLAPSED_KEY = 'balligh:nav-collapsed';
const readCollapsed = (): string[] => { try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]'); } catch { return []; } };

/**
 * One section of the sidebar. Staff menus are long (an admin has four sections), so each section folds;
 * the one holding the current page is always open, and the choice is remembered on this device.
 */
function NavGroup({ group, single, pathname }: { group: Group; single: boolean; pathname: string }) {
  const here = group.items.some((i) => i.to !== '/app' && (pathname === i.to || pathname.startsWith(`${i.to}/`))) || group.items.some((i) => i.to === pathname);
  const [collapsed, setCollapsed] = useState(() => readCollapsed().includes(group.key));
  const open = single || here || !collapsed;
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      const list = readCollapsed().filter((k) => k !== group.key);
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next ? [...list, group.key] : list));
    } catch { /* private mode */ }
  };
  const id = `nav-${group.key}`;
  return (
    <div className="py-1">
      {single ? <p className="mb-1 px-3 text-xs font-semibold text-muted">{group.title}</p> : (
        <button type="button" onClick={toggle} disabled={here} aria-expanded={open} aria-controls={id}
          className="group flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold tracking-wide text-muted hover:bg-surface-2 hover:text-ink disabled:cursor-default disabled:hover:bg-transparent">
          <group.Icon className="size-4" aria-hidden />
          <span className="flex-1 text-start">{group.title}</span>
          {!here && <ChevronDown className={cx('size-4 transition-transform', !open && 'rotate-90 rtl:-rotate-90')} aria-hidden />}
        </button>
      )}
      {open && (
        <ul id={id} className="mt-0.5 space-y-0.5 border-s border-line ms-5 ps-2">
          {group.items.map(({ to, label, Icon, badge }) => (
            <li key={to}>
              <NavLink to={to} end className={({ isActive }) => cx(
                'relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors',
                isActive ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
              )}>
                {({ isActive }) => <>
                  {isActive && <span className="absolute -start-[11px] inset-y-1.5 w-0.5 rounded-full bg-brand-600" aria-hidden />}
                  <Icon className="size-[17px] shrink-0" aria-hidden /> <span className="truncate">{label}</span>
                  {!!badge && <span className="ms-auto rounded-full bg-signal-500 px-1.5 text-xs font-semibold text-white">{unreadLabel(badge)}</span>}
                </>}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
