/** Paired comparison of two methods (McNemar) and the cases the description changed. */
import { Card, cx } from '../../../components/ui';
import {
  CONDITION_LABEL, type Comparison } from '../../../lib/experiments';
import type { } from '../../../lib/reports';
import { numberFormat, tr } from '../../../i18n';
import { Stat } from './ResultsView';

export function ComparisonCard({ c, name }: { c: Comparison; name: (code: string) => string }) {
  const m = c.mcnemar;
  const better = m.onlyB > m.onlyA ? c.bLabel : m.onlyA > m.onlyB ? c.aLabel : null;
  const fixed = c.changed.filter((x) => x.effect === 'fixed');
  const broke = c.changed.filter((x) => x.effect === 'broke');
  return (
    <Card className="print-avoid-break">
      <h2 className="text-lg font-semibold">{c.aLabel}{' '}{tr('مقابل')}{' '}{c.bLabel}</h2>
      <p className="mt-1 text-sm text-muted">{tr('اختبار McNemar على العينات نفسها: يقيس هل الفرق بين الطريقتين حقيقي أم صدفة.')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        <Stat label={tr('أصابت {0} فقط', c.bLabel)} value={m.onlyB} tone="emerald" />
        <Stat label={tr('أصابت {0} فقط', c.aLabel)} value={m.onlyA} tone="red" />
        <Stat label={tr('أصابتا معاً')} value={m.bothRight} />
        <Stat label={tr('أخطأتا معاً')} value={m.bothWrong} />
      </div>
      <p className={cx('mt-4 rounded-xl p-3 text-sm', m.significant ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100' : 'bg-surface-2 text-ink-2')}>
        {m.test === 'exact' ? tr('اختبار ذو حدين دقيق') : <>{tr('كاي تربيع =')}{' '}<bdi dir="ltr">{m.statistic}</bdi></>}{' '}{tr('· قيمة p =')}{' '}<bdi dir="ltr">{m.pValue}</bdi>.{' '}
        {m.significant
          ? <>{tr('الفرق')}{' '}<b>{tr('دال إحصائياً')}</b> (p &lt; 0.05){better ? tr('، لصالح «{0}».', better) : '.'}</>
          : <>{tr('الفرق')}{' '}<b>{tr('غير دال إحصائياً')}</b>{' '}{tr('عند 0.05')}{m.onlyA + m.onlyB < 10 ? tr('؛ عدد الحالات المختلفة قليل، وزيادة العينات قد تحسم النتيجة.') : '.'}</>}
      </p>
      {(fixed.length > 0 || broke.length > 0) && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <CaseList title={tr('صحّحها الوصف ({0})', numberFormat.format(fixed.length))} tone="emerald" cases={fixed} c={c} name={name} />
          <CaseList title={tr('أفسدها الوصف ({0})', numberFormat.format(broke.length))} tone="red" cases={broke} c={c} name={name} />
        </div>
      )}
    </Card>
  );
}

export function CaseList({ title, tone, cases, c, name }: { title: string; tone: 'emerald' | 'red'; cases: Comparison['changed']; c: Comparison; name: (code: string) => string }) {
  return (
    <div>
      <h3 className={cx('mb-2 text-sm font-semibold', tone === 'emerald' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300')}>{title}</h3>
      {cases.length === 0 ? <p className="text-sm text-muted">{tr('لا حالات.')}</p> : (
        <ul className="space-y-2">
          {cases.slice(0, 8).map((x) => (
            <li key={x.sampleId} className="flex gap-3 rounded-xl bg-surface-2 p-2 text-xs">
              <img src={x.imageUrl} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0">
                <p className="line-clamp-2 text-ink-2">{x.description}</p>
                <p className="mt-1">{tr('الصحيح:')}{' '}<b>{name(x.truth)}</b> · {c.aLabel}: {name(x.a)} · {c.bLabel}: {name(x.b)}</p>
                {x.condition !== 'NORMAL' && <p className="text-muted">{CONDITION_LABEL[x.condition]}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
