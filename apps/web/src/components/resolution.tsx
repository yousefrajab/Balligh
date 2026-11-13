import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, MessageSquareWarning, Sparkles, Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { post } from '../lib/api';
import type { Feedback, ReportImage, ResolutionCheck } from '../lib/reports';
import { dateFormat, errorText, numberFormat, tr } from '../i18n';
import { Alert, Button, Card, cx } from './ui';

/** "Before" (the report) next to "after" (the fixed place), with what the AI saw when comparing them. */
export function BeforeAfter({ before, after, check }: { before: ReportImage[]; after: ReportImage[]; check: ResolutionCheck | null }) {
  if (!after.length) return null;
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><CheckCircle2 className="size-5 text-emerald-600" /> {tr('قبل وبعد المعالجة')}</h2>
      <div className="grid grid-cols-2 gap-3">
        <Shot label={tr('قبل')} image={before[0]} tone="bg-red-600" />
        <Shot label={tr('بعد')} image={after[0]} tone="bg-emerald-600" />
      </div>
      {after.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {after.slice(1).map((im) => (
            <a key={im.url} href={im.url} target="_blank" rel="noreferrer"><img src={im.thumbUrl} alt={tr('صورة بعد المعالجة')} className="size-16 rounded-lg object-cover" /></a>
          ))}
        </div>
      )}
      {check && (
        <div className={cx('mt-3 rounded-xl p-3 text-sm', check.samePlace && check.resolved
          ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
          : 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100')}>
          <p className="flex items-center gap-1.5 font-semibold">
            <Sparkles className="size-4" aria-hidden />
            {check.samePlace && check.resolved ? tr('قارن الذكاء الاصطناعي الصورتين: المكان نفسه، والمشكلة لم تعد ظاهرة.')
              : !check.samePlace ? tr('قارن الذكاء الاصطناعي الصورتين: قد لا يكون المكان نفسه.')
                : tr('قارن الذكاء الاصطناعي الصورتين: قد تكون المشكلة ما زالت ظاهرة.')}
          </p>
          {check.note && <p className="mt-1">{check.note}</p>}
          <p className="mt-1 text-xs opacity-80">{tr('ثقة {0}% · تقدير آلي يساعد ولا يحسم.', numberFormat.format(Math.round(check.confidence * 100)))}</p>
        </div>
      )}
    </Card>
  );
}

function Shot({ label, image, tone }: { label: string; image?: ReportImage; tone: string }) {
  return (
    <figure className="relative overflow-hidden rounded-xl bg-surface-2">
      {image ? <img src={image.url} alt={label} className="aspect-[4/3] w-full object-cover" loading="lazy" /> : <div className="aspect-[4/3]" />}
      <figcaption className={cx('absolute top-2 start-2 rounded-full px-2.5 py-0.5 text-xs font-bold text-white shadow', tone)}>{label}</figcaption>
    </figure>
  );
}

export function Stars({ value, size = 'size-4' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex" aria-label={tr('{0} من 5', value)} role="img">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cx(size, n <= value ? 'fill-amber-400 text-amber-400' : 'text-line')} aria-hidden />)}
    </span>
  );
}

/** What the reporter answered after each closing. */
export function FeedbackList({ feedback }: { feedback: Feedback[] }) {
  if (!feedback.length) return null;
  return (
    <ul className="space-y-2">
      {feedback.map((f, i) => (
        <li key={i} className={cx('rounded-xl p-3 text-sm', f.resolved ? 'bg-emerald-50 dark:bg-emerald-950/30' : 'bg-amber-50 dark:bg-amber-950/30')}>
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {f.resolved ? <><ThumbsUp className="size-4 text-emerald-600" /> {tr('أكّد المُبلّغ أن المشكلة حُلّت')}</> : <><ThumbsDown className="size-4 text-amber-600" /> {tr('قال المُبلّغ إن المشكلة لم تُحل، فأُعيد فتح البلاغ')}</>}
            {f.rating ? <Stars value={f.rating} /> : null}
            <span className="text-xs text-muted">{dateFormat.format(new Date(f.createdAt))}</span>
          </p>
          {f.comment && <p className="mt-1 text-ink-2">«{f.comment}»</p>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Asked of the reporter once the report is closed: was it really fixed? Yes → stars (and a word of thanks);
 * no → what is still wrong, which reopens the report for the team.
 */
export function FeedbackCard({ endpoint, onDone }: { endpoint: string; onDone: () => void }) {
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const send = useMutation({
    mutationFn: () => post(endpoint, answer === 'yes'
      ? { resolved: true, ...(rating ? { rating } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}) }
      : { resolved: false, comment: comment.trim() }),
    onSuccess: onDone,
    meta: { success: tr('شكراً لك! وصل ردّك.') },
  });

  return (
    <Card className="border-brand-300 dark:border-brand-800">
      <h2 className="text-lg font-semibold">{tr('هل حُلّت المشكلة فعلاً؟')}</h2>
      <p className="mt-1 text-sm text-ink-2">{tr('أغلقت الجهة البلاغ. رأيك يؤكد الحل أو يعيد فتح البلاغ إن لم تُحل.')}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant={answer === 'yes' ? 'primary' : 'secondary'} onClick={() => setAnswer('yes')}><ThumbsUp className="size-4" /> {tr('نعم، حُلّت')}</Button>
        <Button variant={answer === 'no' ? 'danger' : 'secondary'} onClick={() => setAnswer('no')}><MessageSquareWarning className="size-4" /> {tr('لا، ما زالت موجودة')}</Button>
      </div>
      {answer && (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          {answer === 'yes' && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-ink-2">{tr('قيّم المعالجة')}</legend>
              <div className="flex gap-1" role="radiogroup" aria-label={tr('قيّم المعالجة')}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={tr('{0} من 5', n)} onClick={() => setRating(n)}
                    className="rounded-lg p-1 hover:bg-surface-2">
                    <Star className={cx('size-8', n <= rating ? 'fill-amber-400 text-amber-400' : 'text-line')} aria-hidden />
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-2">{answer === 'yes' ? tr('كلمة للفريق (اختياري)') : tr('ما الذي لم يُحل؟')}</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={1000} required={answer === 'no'}
              className="w-full rounded-xl border border-line bg-surface p-3 text-sm" placeholder={answer === 'no' ? tr('مثال: النفايات عادت في المكان نفسه بعد يومين.') : ''} />
          </label>
          {send.isError && <Alert tone="error">{errorText(send.error)}</Alert>}
          <Button type="submit" loading={send.isPending} disabled={answer === 'no' && comment.trim().length < 5}>
            {answer === 'yes' ? tr('أرسل التقييم') : tr('أعد فتح البلاغ')}
          </Button>
        </form>
      )}
    </Card>
  );
}
