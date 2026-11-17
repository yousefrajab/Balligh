/**
 * بلّغ's own illustrations: flat SVG drawn in the design tokens (sand, field green, terracotta), so they
 * follow light and dark mode and need no image files. Decorative: hidden from screen readers.
 */
import type { LucideIcon } from 'lucide-react';
import { cx } from './ui';

/**
 * The idea of the app in one scene: a neighbourhood of houses and tents, a problem spotted (terracotta
 * pin), a phone sending it, and the answer coming back (green check).
 */
export function HeroIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 520 400" className={cx('h-auto w-full', className)} aria-hidden>
      {/* soft backdrop */}
      <path d="M60 210c0-96 78-170 196-170 112 0 214 62 214 168 0 108-92 160-212 160C136 368 60 312 60 210Z" className="fill-brand-50 dark:fill-brand-900/40" />
      <circle cx="122" cy="96" r="30" className="fill-amber-100 dark:fill-amber-900/30" />
      <circle cx="430" cy="70" r="5" className="fill-signal-500/60" />
      <circle cx="470" cy="150" r="3" className="fill-brand-400/70" />
      <circle cx="70" cy="300" r="4" className="fill-brand-400/60" />
      {/* hills */}
      <path d="M20 300c70-40 150-46 230-20s150 26 250-6v126H20Z" className="fill-brand-100 dark:fill-brand-800/50" />
      <path d="M20 330c90-26 170-22 250-4s150 16 230-6v80H20Z" className="fill-brand-200/80 dark:fill-brand-700/40" />
      {/* houses */}
      <g className="fill-surface stroke-line" strokeWidth="2">
        <rect x="70" y="232" width="56" height="56" rx="3" />
        <rect x="132" y="216" width="44" height="72" rx="3" />
      </g>
      <path d="M64 236l34-26 34 26Z" className="fill-signal-500/80" />
      <path d="M128 220l26-20 26 20Z" className="fill-brand-500/80" />
      <g className="fill-brand-200 dark:fill-brand-700">
        <rect x="82" y="248" width="12" height="12" rx="2" /><rect x="102" y="248" width="12" height="12" rx="2" />
        <rect x="144" y="232" width="9" height="11" rx="2" /><rect x="157" y="232" width="9" height="11" rx="2" />
        <rect x="144" y="252" width="9" height="11" rx="2" /><rect x="157" y="252" width="9" height="11" rx="2" />
      </g>
      <rect x="92" y="266" width="12" height="22" rx="2" className="fill-brand-600/70" />
      {/* tents */}
      <path d="M196 288l30-52 30 52Z" className="fill-[#e7dcc3] stroke-[#cdbf9f] dark:fill-[#3a3428] dark:stroke-[#4d4535]" strokeWidth="2" />
      <path d="M220 288l6-14 6 14Z" className="fill-brand-700/70" />
      <path d="M244 290l22-38 22 38Z" className="fill-[#efe6d2] stroke-[#cdbf9f] dark:fill-[#433c2f] dark:stroke-[#4d4535]" strokeWidth="2" />
      {/* the problem spotted, on the ground */}
      <g className="animate-[float_4s_ease-in-out_infinite] motion-reduce:animate-none">
        <path d="M258 196c-15 0-26 11-26 25 0 19 26 41 26 41s26-22 26-41c0-14-11-25-26-25Z" className="fill-signal-500" />
        <circle cx="258" cy="221" r="9" className="fill-white" />
        <rect x="256.5" y="213" width="3" height="9" rx="1.5" className="fill-signal-600" />
        <circle cx="258" cy="227" r="1.8" className="fill-signal-600" />
      </g>
      {/* phone */}
      <g>
        <rect x="318" y="72" width="150" height="270" rx="22" className="fill-ink/90 dark:fill-black" />
        <rect x="327" y="84" width="132" height="246" rx="15" className="fill-surface" />
        <rect x="372" y="90" width="42" height="6" rx="3" className="fill-ink/80 dark:fill-black" />
        {/* map on the screen */}
        <rect x="335" y="104" width="116" height="120" rx="10" className="fill-brand-50 dark:fill-brand-900/50" />
        <path d="M335 150c30-12 60 10 116-8M380 104c-6 40 10 80 0 120M335 196c40 6 70-14 116 0" fill="none" className="stroke-brand-200 dark:stroke-brand-700" strokeWidth="5" strokeLinecap="round" />
        <path d="M406 132c-9 0-15 6-15 14 0 11 15 23 15 23s15-12 15-23c0-8-6-14-15-14Z" className="fill-signal-500" />
        <circle cx="406" cy="146" r="5" className="fill-white" />
        <circle cx="366" cy="178" r="7" className="fill-brand-500" />
        <path d="M362.5 178l2.5 2.5 4.5-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {/* photo + text lines */}
        <rect x="335" y="234" width="38" height="30" rx="6" className="fill-amber-100 dark:fill-amber-900/40" />
        <path d="M339 258l9-10 7 7 5-5 9 8" fill="none" className="stroke-amber-500" strokeWidth="2" strokeLinejoin="round" />
        <rect x="380" y="238" width="70" height="7" rx="3.5" className="fill-line" />
        <rect x="380" y="252" width="48" height="7" rx="3.5" className="fill-line" />
        {/* send button */}
        <rect x="335" y="282" width="116" height="30" rx="10" className="fill-brand-600" />
        <path d="M380 297h22m-7-7 7 7-7 7" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* the answer: a floating "fixed" card */}
      <g className="animate-[float_5s_ease-in-out_infinite_0.6s] motion-reduce:animate-none">
        <rect x="204" y="110" width="132" height="54" rx="14" className="fill-surface stroke-line" strokeWidth="1.5" />
        <circle cx="228" cy="137" r="13" className="fill-brand-500" />
        <path d="M222 137l4 4 8-8" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="248" y="127" width="72" height="7" rx="3.5" className="fill-brand-200 dark:fill-brand-700" />
        <rect x="248" y="141" width="48" height="7" rx="3.5" className="fill-line" />
      </g>
      {/* a bell */}
      <g className="animate-[float_4.5s_ease-in-out_infinite_1.2s] motion-reduce:animate-none">
        <circle cx="476" cy="236" r="24" className="fill-amber-400" />
        <path d="M468 241h16c-2-2-3-4-3-8v-2a5 5 0 0 0-10 0v2c0 4-1 6-3 8Zm6 3h4" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/**
 * The picture for an empty list: the page's own icon in layered circles, with a few floating dots.
 * Friendlier than a blank area, and it tells at a glance what would be here.
 */
export function EmptyArt({ Icon, tone = 'brand', className }: { Icon: LucideIcon; tone?: 'brand' | 'signal' | 'amber' | 'slate'; className?: string }) {
  const t = {
    brand: ['bg-brand-50 dark:bg-brand-900/30', 'bg-brand-100 dark:bg-brand-800/50', 'text-brand-600 dark:text-brand-300', 'bg-brand-300'],
    signal: ['bg-signal-50 dark:bg-signal-700/15', 'bg-signal-100 dark:bg-signal-700/30', 'text-signal-600', 'bg-signal-500/60'],
    amber: ['bg-amber-50 dark:bg-amber-900/20', 'bg-amber-100 dark:bg-amber-900/40', 'text-amber-600 dark:text-amber-300', 'bg-amber-400'],
    slate: ['bg-surface-2', 'bg-line/70', 'text-muted', 'bg-muted/40'],
  }[tone];
  return (
    <div className={cx('relative mx-auto size-36', className)} aria-hidden>
      <span className={cx('absolute inset-0 rounded-full', t[0])} />
      <span className={cx('absolute inset-5 rounded-full', t[1])} />
      <span className="absolute inset-10 flex items-center justify-center rounded-full bg-surface shadow-sm">
        <Icon className={cx('size-9', t[2])} strokeWidth={1.8} />
      </span>
      <span className={cx('absolute end-2 top-3 size-3 rounded-full', t[3])} />
      <span className={cx('absolute bottom-5 start-1 size-2 rounded-full', t[3])} />
      <span className={cx('absolute -start-1 top-12 size-1.5 rounded-full', t[3])} />
    </div>
  );
}

/** A pin that wandered off the map along a dashed path: for "page not found". */
export function LostPinIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 220" className={cx('h-auto w-full', className)} aria-hidden>
      <ellipse cx="160" cy="190" rx="120" ry="16" className="fill-brand-100 dark:fill-brand-900/50" />
      <path d="M40 170c40-60 90-10 120-50s70-70 110-40" fill="none" className="stroke-brand-300 dark:stroke-brand-700" strokeWidth="3" strokeDasharray="2 10" strokeLinecap="round" />
      <circle cx="40" cy="170" r="7" className="fill-brand-500" />
      <g className="animate-[float_4s_ease-in-out_infinite] motion-reduce:animate-none">
        <path d="M262 30c-20 0-35 15-35 33 0 26 35 55 35 55s35-29 35-55c0-18-15-33-35-33Z" className="fill-signal-500" />
        <circle cx="262" cy="63" r="13" className="fill-white" />
        <text x="262" y="69" textAnchor="middle" fontSize="18" fontWeight="700" className="fill-signal-600">?</text>
      </g>
    </svg>
  );
}
