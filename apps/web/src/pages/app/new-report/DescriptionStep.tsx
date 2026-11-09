/** Step 2: description, time and (optional) category. */
import { LIMITS } from '@balligh/shared';
import { ScanSearch } from 'lucide-react';
import { cx, TextArea } from '../../../components/ui';
import type { Category } from '../../../lib/reports';
import { numberFormat, t, tr, categoryName } from '../../../i18n';
import { toLocalInput } from './types';

// ───────── Step 2: description ─────────
export function DescriptionStep(props: {
  description: string; setDescription: (v: string) => void; observedAt: string; setObservedAt: (v: string) => void;
  categoryCode: string; setCategoryCode: (v: string) => void; categories: Category[];
  /** "Describe it by voice", shown above the text box. */
  voice?: React.ReactNode;
}) {
  const len = props.description.trim().length;
  return (
    <div className="space-y-6">
      {props.voice}
      <div>
        <TextArea label={tr('صِف المشكلة')} rows={5} value={props.description} onChange={(e) => props.setDescription(e.target.value)}
          placeholder={tr('مثال: أكياس نفايات متراكمة بجانب الخيام عند المدخل الشمالي للمخيم منذ أسبوع، والأطفال يلعبون حولها.')}
          hint={tr('ماذا ترى؟ منذ متى؟ هل هناك خطر على أحد؟ لا تكتب أسماء أشخاص أو أرقام هواتف.')} maxLength={LIMITS.descriptionMax} />
        <p className={cx('mt-1 text-end text-xs', len < LIMITS.descriptionMin ? 'text-amber-600' : 'text-muted')}>
          {numberFormat.format(len)} / {numberFormat.format(LIMITS.descriptionMax)}
        </p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="observedAt" className="block text-sm font-medium text-ink-2">{tr('متى لاحظت المشكلة؟')}</label>
          <input id="observedAt" type="datetime-local" value={props.observedAt} max={toLocalInput(new Date())}
            onChange={(e) => props.setObservedAt(e.target.value)}
            className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-ink focus:border-brand-500 focus:outline-none" />
        </div>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink-2">{tr('نوع المشكلة')}{' '}<span className="text-muted">({t('common.optional')})</span></legend>
        <div className="flex flex-wrap gap-2">
          <ChoiceChip active={props.categoryCode === ''} onClick={() => props.setCategoryCode('')}>
            <ScanSearch className="size-4" />{' '}{tr('لست متأكداً، صنّفه تلقائياً')}
          </ChoiceChip>
          {props.categories.map((c) => (
            <ChoiceChip key={c.code} active={props.categoryCode === c.code} onClick={() => props.setCategoryCode(c.code)}>
              <span className="size-2.5 rounded-full" style={{ background: c.color }} /> {categoryName(c)}
            </ChoiceChip>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function ChoiceChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx('inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition',
        active ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'border-line bg-surface text-ink-2 hover:border-brand-300')}>
      {children}
    </button>
  );
}
