/**
 * Small, dependency-free charts drawn in SVG/HTML, following the data-viz rules used across the app:
 * one axis, thin 2px lines, recessive grid, legend + direct labels, hover crosshair with a tooltip,
 * a table view for every chart, text in ink colours (series colours only on marks).
 * Series colours come from --chart-1 / --chart-2 (validated for colour-blind separation, light & dark).
 */
import { Table2, TrendingUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { numberFormat, LOCALE, tr } from '../i18n';
import { cx } from './ui';

// ───────── Line chart ─────────

export type LineSeries = { key: string; label: string; color: string };

const fmtDay = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const fmtMonth = new Intl.DateTimeFormat(LOCALE, { month: 'short', year: 'numeric' });

export function bucketLabel(start: string, bucket: 'day' | 'week' | 'month') {
  const d = new Date(`${start}T00:00:00`);
  if (bucket === 'month') return fmtMonth.format(d);
  return bucket === 'week' ? tr('أسبوع {0}', fmtDay.format(d)) : fmtDay.format(d);
}

/** Shorter text for the axis; the tooltip and table use the full bucketLabel. */
function axisLabel(start: string, bucket: 'day' | 'week' | 'month') {
  const d = new Date(`${start}T00:00:00`);
  return bucket === 'month' ? fmtMonth.format(d) : fmtDay.format(d);
}

/** Top of the y axis: four equal whole-number steps (1, 2, 3, 5 × 10ⁿ), so every tick is an exact count. */
function niceMax(v: number) {
  const raw = Math.max(1, v / 4);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 5 ? 5 : 10) * pow;
  return Math.max(4, Math.ceil(step) * 4);
}

/**
 * A smooth path through the points that never overshoots them (monotone cubic, Fritsch–Carlson):
 * a day with 0 reports stays on 0, no curve dips below the axis or peaks above the real value.
 */
function smoothPath(pts: [number, number][]) {
  const n = pts.length;
  if (n < 3) return pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join('');
  const dx: number[] = []; const m: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); m.push((pts[i + 1][1] - pts[i][1]) / dx[i]); }
  const t = [m[0], ...m.slice(1).map((mi, i) => (m[i] * mi <= 0 ? 0 : (3 * (dx[i] + dx[i + 1])) / ((2 * dx[i + 1] + dx[i]) / m[i] + (dx[i + 1] + 2 * dx[i]) / mi))), m[n - 2]];
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h3 = dx[i] / 3;
    d += `C${pts[i][0] + h3},${pts[i][1] + t[i] * h3} ${pts[i + 1][0] - h3},${pts[i + 1][1] - t[i + 1] * h3} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

/** Hook: width of an element, kept up to date. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function LineChart<T extends { start: string }>({ data, series, bucket, height = 240, title }: {
  data: T[]; series: LineSeries[]; bucket: 'day' | 'week' | 'month'; height?: number; title: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const pad = { top: 16, right: 16, bottom: 28, left: 36 };
  const w = width - pad.left - pad.right;
  const h = height - pad.top - pad.bottom;
  const value = (row: T, key: string) => Number((row as Record<string, unknown>)[key] ?? 0);
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => value(d, s.key)))));
  const x = (i: number) => pad.left + (data.length <= 1 ? w / 2 : (i / (data.length - 1)) * w);
  const y = (v: number) => pad.top + h - (v / max) * h;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.floor(w / 78)));
  // Axis labels counted back from the newest bucket, so the latest is always labelled and none collide.
  const showLabel = (i: number) => (data.length - 1 - i) % labelEvery === 0;
  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const rel = (e.clientX - box.left) / box.width;
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(rel * (data.length - 1)))));
  }

  return (
    <figure className="m-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <figcaption className="font-semibold">{title}</figcaption>
        <div className="flex items-center gap-4">
          {/* A single series needs no legend: the title names it. */}
          {series.length > 1 && <ul className="flex flex-wrap gap-3 text-xs text-ink-2" aria-label={tr('مفتاح الألوان')}>
            {series.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: s.color }} /> {s.label}</li>
            ))}
          </ul>}
          <ViewToggle asTable={asTable} onChange={setAsTable} />
        </div>
      </div>

      {asTable ? (
        <DataTable head={[tr('الفترة'), ...series.map((s) => s.label)]}
          rows={data.map((d) => [bucketLabel(d.start, bucket), ...series.map((s) => numberFormat.format(value(d, s.key)))])} />
      ) : (
        <div ref={ref} dir="ltr" className="relative">
          {/* 100% wide (drawn in the measured width): a fixed pixel width would stretch a narrow box instead of fitting it. */}
          <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={title} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={pad.left + w} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
                <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)">{numberFormat.format(Math.round(t))}</text>
              </g>
            ))}
            {data.map((d, i) => showLabel(i) && (
              <text key={d.start} x={x(i)} y={height - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">{axisLabel(d.start, bucket)}</text>
            ))}
            {series.map((s, si) => {
              const pts = data.map((d, i) => [x(i), y(value(d, s.key))] as [number, number]);
              const line = smoothPath(pts);
              const gid = `lc-${s.key}-${si}`;
              return (
                <g key={s.key}>
                  <defs>
                    <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor={s.color} stopOpacity={si === 0 ? 0.18 : 0.1} />
                      <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  {pts.length > 1 && <path d={`${line}L${pts[pts.length - 1][0]},${pad.top + h}L${pts[0][0]},${pad.top + h}Z`} fill={`url(#${gid})`} />}
                  <path d={line} fill="none" stroke={s.color} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
                </g>
              );
            })}
            {hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + h} stroke="var(--muted)" strokeWidth={1} strokeDasharray="3 3" />
                {series.map((s) => (
                  <circle key={s.key} cx={x(hover)} cy={y(value(data[hover], s.key))} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
                ))}
              </g>
            )}
            <rect x={pad.left - 10} y={pad.top} width={w + 20} height={h} fill="transparent"
              onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
          {hover !== null && (
            <div dir="rtl" className="pointer-events-none absolute top-2 z-10 min-w-36 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
              style={{ left: Math.min(Math.max(x(hover) - 72, 0), width - 160) }}>
              <p className="mb-1 font-semibold text-ink">{bucketLabel(data[hover].start, bucket)}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-4 text-ink-2">
                  <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded" style={{ background: s.color }} /> {s.label}</span>
                  <b className="tabular-nums text-ink">{numberFormat.format(value(data[hover], s.key))}</b>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

// ───────── Horizontal bars (magnitude by category / area) ─────────

export type BarRow = { key: string; label: ReactNode; value: number; marker?: string; detail?: string };

/**
 * Sorted horizontal bars in one hue (the job is magnitude; names carry identity).
 * Values are printed, hovering a row shows its detail, and the list doubles as its own table.
 */
export function BarList({ rows, title, color = 'var(--chart-1)', empty = tr('لا بيانات في هذه الفترة.'), max: maxRows = 10 }: {
  rows: BarRow[]; title: string; color?: string; empty?: string; max?: number;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const shown = useMemo(() => {
    const sorted = [...rows].sort((a, b) => b.value - a.value);
    if (sorted.length <= maxRows) return sorted;
    const rest = sorted.slice(maxRows - 1);
    return [...sorted.slice(0, maxRows - 1), { key: '__other', label: tr('أخرى ({0})', numberFormat.format(rest.length)), value: rest.reduce((a, r) => a + r.value, 0) }];
  }, [rows, maxRows]);
  const max = Math.max(1, ...shown.map((r) => r.value));
  return (
    <figure className="m-0">
      <figcaption className="mb-3 font-semibold">{title}</figcaption>
      {shown.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="space-y-1">
          {shown.map((r) => (
            <li key={r.key} onPointerEnter={() => setHover(r.key)} onPointerLeave={() => setHover(null)}
              className={cx('rounded-lg px-2 py-1.5 transition-colors', hover === r.key && 'bg-surface-2')}>
              <div className="flex items-center gap-3 text-sm">
                <span className="flex w-40 min-w-0 shrink-0 items-center gap-2">
                  {r.marker && <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.marker }} aria-hidden />}
                  <span className="truncate">{r.label}</span>
                </span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(r.value / max) * 100}%`, background: r.marker ?? color }} />
                </span>
                <span className="w-10 text-end tabular-nums text-ink">{numberFormat.format(r.value)}</span>
              </div>
              {hover === r.key && r.detail && <p className="mt-0.5 ps-[11.25rem] text-xs text-muted">{r.detail}</p>}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

// ───────── Pieces ─────────

function ViewToggle({ asTable, onChange }: { asTable: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!asTable)} className="no-print inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-2 hover:bg-surface-2"
      aria-pressed={asTable}>
      {asTable ? <><TrendingUp className="size-3.5" />{' '}{tr('رسم')}</> : <><Table2 className="size-3.5" />{' '}{tr('جدول')}</>}
    </button>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="relative max-h-80 overflow-auto rounded-lg border border-line">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={cx('px-3 py-1.5', j > 0 && 'tabular-nums')}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

// ───────── Doughnut (parts of a whole) ─────────

export type DonutSlice = { key: string; label: string; value: number; color: string };

/**
 * Parts of one total (reports by status, by category). A 2px surface gap between slices; the total in
 * the middle; hovering a slice or its legend row shows its count and share. The legend is always shown,
 * so a colour never carries the meaning alone.
 */
export function DonutChart({ slices, title, centerLabel, size = 168 }: { slices: DonutSlice[]; title?: string; centerLabel?: string; size?: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const shown = slices.filter((s) => s.value > 0);
  const total = shown.reduce((a, s) => a + s.value, 0);
  const r = 42; const c = 2 * Math.PI * r; const stroke = 13;
  let offset = 0;
  const active = shown.find((s) => s.key === hover);
  return (
    <figure className="m-0">
      {title && <figcaption className="mb-3 font-semibold">{title}</figcaption>}
      <div className="flex flex-wrap items-center gap-5">
        <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={title ?? centerLabel} className="shrink-0 -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--chart-grid)" strokeWidth={stroke} />
          {total > 0 && shown.map((s) => {
            const len = (s.value / total) * c;
            const el = (
              <circle key={s.key} cx="50" cy="50" r={r} fill="none" stroke={s.color} strokeWidth={hover === s.key ? stroke + 3 : stroke}
                strokeDasharray={`${Math.max(0, len - (shown.length > 1 ? 1.2 : 0))} ${c}`} strokeDashoffset={-offset}
                className="cursor-pointer transition-[stroke-width] duration-150" onPointerEnter={() => setHover(s.key)} onPointerLeave={() => setHover(null)} />
            );
            offset += len;
            return el;
          })}
          <g className="rotate-90" style={{ transformOrigin: '50px 50px' }}>
            <text x="50" y={active ? 47 : 50} textAnchor="middle" dominantBaseline="middle" fontSize="17" fontWeight="700" fill="var(--ink)">
              {numberFormat.format(active ? active.value : total)}
            </text>
            <text x="50" y={active ? 61 : 63} textAnchor="middle" dominantBaseline="middle" fontSize="7" fill="var(--muted)">
              {active ? `${numberFormat.format(Math.round((active.value / total) * 100))}%` : centerLabel ?? ''}
            </text>
          </g>
        </svg>
        <ul className="w-full min-w-52 max-w-md flex-1 space-y-1 text-sm">
          {slices.map((s) => {
            const pct = total ? Math.round((s.value / total) * 100) : 0;
            return (
              <li key={s.key} onPointerEnter={() => setHover(s.key)} onPointerLeave={() => setHover(null)}
                className={cx('grid grid-cols-[auto_6.5rem_1fr_2.25rem_3rem] items-center gap-2.5 rounded-lg px-2 py-1 transition-colors', hover === s.key && 'bg-surface-2', !s.value && 'opacity-50')}>
                <span className="size-2.5 rounded-full" style={{ background: s.color }} aria-hidden />
                <span className="truncate text-ink-2">{s.label}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: s.color }} />
                </span>
                <span className="text-end font-semibold tabular-nums">{numberFormat.format(s.value)}</span>
                <span className="rounded-md bg-surface-2 py-0.5 text-center text-xs text-muted tabular-nums" dir="ltr">{numberFormat.format(pct)}%</span>
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

// ───────── Sparkline (a trend in a tile) ─────────

/** A tiny trend line with a soft area under it; decorative next to a number that says the same. */
export function Sparkline({ values, color = 'var(--chart-1)', className }: { values: number[]; color?: string; className?: string }) {
  if (values.length < 2) return null;
  const W = 120; const H = 36;
  const max = Math.max(1, ...values);
  const x = (i: number) => (i / (values.length - 1)) * W;
  const y = (v: number) => H - 3 - (v / max) * (H - 6);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cx('block h-9 w-full', className)} preserveAspectRatio="none" aria-hidden style={{ direction: 'ltr' }}>
      <path d={`${line}L${W},${H}L0,${H}Z`} fill={color} opacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
