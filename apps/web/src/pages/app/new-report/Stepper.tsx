/** Progress across the four steps of the wizard. */
import { Check } from 'lucide-react';
import { cx } from '../../../components/ui';
import { numberFormat } from '../../../i18n';
import { STEPS } from './types';

export function Stepper({ current }: { current: number }) {
  return (
    <ol className="grid grid-cols-4 gap-2">
      {STEPS.map((label, i) => (
        <li key={label} className="flex flex-col gap-2">
          <span className={cx('h-1.5 rounded-full', i <= current ? 'bg-brand-500' : 'bg-line')} />
          <span className={cx('flex items-center gap-1.5 text-xs font-medium sm:text-sm', i === current ? 'text-ink' : 'text-muted')}>
            <span className={cx('flex size-5 items-center justify-center rounded-full text-[11px]', i < current ? 'bg-brand-600 text-white' : i === current ? 'bg-brand-100 text-brand-800' : 'bg-surface-2')}>
              {i < current ? <Check className="size-3" /> : numberFormat.format(i + 1)}
            </span>
            <span className="hidden sm:inline">{label}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
