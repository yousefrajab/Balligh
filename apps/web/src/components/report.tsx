import { CategoryIcon } from './categoryIcon';
/** Small pieces for showing reports: badges, card, timeline. */
import type { PriorityLevel, ReportStatus, Severity } from '@balligh/shared';
import { Clock, ImageOff, MapPin, Users } from 'lucide-react';
import { Link } from 'react-router';
import { dateTimeFormat, numberFormat, t, tr, categoryName } from '../i18n';
import { PRIORITY_COLOR, SEVERITY_STYLE, STATUS_STYLE, timeAgo, type Category, type HistoryEntry, type Report } from '../lib/reports';
import { cx } from './ui';

export function StatusBadge({ status }: { status: ReportStatus }) {
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[status])}>{t(`status.${status}`)}</span>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', SEVERITY_STYLE[severity])}>{tr('خطورة')}{' '}{t(`severity.${severity}`)}</span>;
}

export function PriorityBadge({ level, score }: { level: PriorityLevel; score?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold" title={tr('درجة الأولوية')}>
      <span className="size-2 rounded-full" style={{ background: PRIORITY_COLOR[level] }} aria-hidden />
      {tr('أولوية')}{' '}{t(`priority.${level}`)}{score !== undefined && ` · ${numberFormat.format(score)}`}
    </span>
  );
}

export function CategoryChip({ category }: { category: (Pick<Category, 'nameAr' | 'color'> & { nameEn?: string | null; icon?: string | null }) | null }) {
  if (!category) return <span className="text-sm text-muted">{tr('بانتظار التصنيف')}</span>;
  return (
    <span className="inline-flex items-center gap-2 text-sm font-medium">
      <CategoryIcon icon={category.icon} color={category.color} size="sm" />
      {categoryName(category)}
    </span>
  );
}

export function ReportCard({ report, to }: { report: Report; to: string }) {
  const img = report.images[0];
  return (
    <Link to={to} className="group flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <div className="relative aspect-[16/10] overflow-hidden bg-surface-2">
        {img ? <img src={img.thumbUrl} alt="" loading="lazy" className="size-full object-cover transition duration-500 group-hover:scale-[1.04]" /> : <ImageOff className="m-auto mt-[18%] size-8 text-muted" />}
        <span className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/25 to-transparent" aria-hidden />
        <span className="absolute top-3 start-3 shadow-sm"><StatusBadge status={report.status} /></span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <CategoryChip category={report.category} />
          <span className="text-xs text-muted" dir="ltr">{report.reference}</span>
        </div>
        <p className="line-clamp-2 text-ink-2">{report.summary ?? report.description}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><Clock className="size-3.5" /> {timeAgo(report.createdAt)}</span>
          {report.area && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" /> {report.area.name}</span>}
          {report.confirmationsCount > 0 && <span className="inline-flex items-center gap-1"><Users className="size-3.5" /> {numberFormat.format(report.confirmationsCount)}</span>}
        </div>
      </div>
    </Link>
  );
}

export function Timeline({ history }: { history: HistoryEntry[] }) {
  return (
    <ol className="relative space-y-5 border-s-2 border-line ps-6">
      {history.map((h, i) => (
        <li key={i} className="relative">
          <span className="absolute -start-[31px] top-1 size-3.5 rounded-full border-2 border-surface bg-brand-500" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={h.toStatus} />
            <time className="text-xs text-muted">{dateTimeFormat.format(new Date(h.createdAt))}</time>
          </div>
          <p className="mt-1 text-sm text-ink-2">
            {h.fromStatus ? `${t(`status.${h.fromStatus}`)} ← ${t(`status.${h.toStatus}`)}` : tr('أُرسل البلاغ')}
            {h.by ? ` · ${h.by}` : h.fromStatus ? tr(' · مراجع') : ''}
          </p>
          {h.reason && <p className="mt-1 rounded-lg bg-surface-2 p-2 text-sm">{h.reason}</p>}
        </li>
      ))}
    </ol>
  );
}
