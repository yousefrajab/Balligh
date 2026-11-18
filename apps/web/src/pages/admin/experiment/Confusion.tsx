/** Confusion matrix as a single-hue heat map. */
import type { ReactNode } from 'react';
import { cx } from '../../../components/ui';
import {
  type MethodResult } from '../../../lib/experiments';
import type { } from '../../../lib/reports';
import { tr } from '../../../i18n';

/** Heat map in one hue (light → dark = share of the row): magnitude, not identity. */
export function Confusion({ m, name }: { m: MethodResult; name: (code: string) => string }): ReactNode {
  const { labels, matrix } = m.metrics!;
  const rows = labels.map((l, i) => ({ label: l, cells: matrix[i], total: matrix[i].reduce((a, b) => a + b, 0) })).filter((r) => r.total > 0);
  return (
    <div className="relative overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr>
            <th className="p-1 text-start text-muted">{tr('الصحيح ↓ / المتوقع ←')}</th>
            {labels.map((l) => <th key={l} className="w-14 p-1 align-bottom font-medium text-ink-2"><span className="block max-w-14 truncate" title={name(l)}>{name(l)}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th className="max-w-36 truncate p-1 text-start font-medium text-ink-2" title={name(r.label)}>{name(r.label)}</th>
              {r.cells.map((v, j) => {
                const share = r.total ? v / r.total : 0;
                const diagonal = labels[j] === r.label;
                return (
                  <td key={j} title={`${name(r.label)} ← ${name(labels[j])}: ${v}`}
                    className={cx('h-10 w-14 rounded text-center tabular-nums', diagonal && v > 0 && 'ring-2 ring-brand-700/40 ring-inset')}
                    style={{ background: v ? `color-mix(in srgb, var(--color-brand-700) ${Math.round(12 + share * 78)}%, var(--color-surface))` : 'var(--color-surface-2)', color: share > 0.5 ? '#fff' : 'var(--color-ink)' }}>
                    {v || ''}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
