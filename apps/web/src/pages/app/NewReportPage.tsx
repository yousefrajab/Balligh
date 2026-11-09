import { createReportSchema } from '@balligh/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { PickedLocation } from '../../components/map';
import { Alert, Button, Card, PageHeader } from '../../components/ui';
import { api, get } from '../../lib/api';
import { useSession } from '../../auth/session';
import { isOffline, queueReport } from '../../lib/outbox';
import { rememberGuestReport } from '../../lib/guestReports';
import type { Category, Report } from '../../lib/reports';
import { errorText, t, tr } from '../../i18n';
import { type Photo, toLocalInput, type Draft } from './new-report/types';
import { Stepper } from './new-report/Stepper';
import { PhotosStep } from './new-report/PhotosStep';
import { DraftCard } from './new-report/DraftCard';
import { DescriptionStep } from './new-report/DescriptionStep';
import { VoiceRecorder } from '../../components/VoiceRecorder';
import { LocationStep } from './new-report/LocationStep';
import { ReviewStep } from './new-report/ReviewStep';

/**
 * New report wizard (SPEC page 18): photos → description → location (+ nearby reports) → review → send.
 * The same wizard serves visitors without an account (`/report`, research doc 4.4.1): their report is
 * sent to the public endpoint and followed through a private tracking link.
 */
export function NewReportPage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const guest = !user;
  const [step, setStep] = useState(0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [description, setDescription] = useState('');
  const [observedAt, setObservedAt] = useState(() => toLocalInput(new Date()));
  const [categoryCode, setCategoryCode] = useState('');
  // Whether the category was picked by the AI (photo or voice) rather than by the reporter: the reporter's
  // own choice is never overwritten, an AI guess can be replaced by a better one.
  const [categoryByAi, setCategoryByAi] = useState(false);
  // Coming from "report a problem here" on the home map: start from that GPS fix (still adjustable in step 3).
  const [params] = useSearchParams();
  const [location, setLocation] = useState<PickedLocation | null>(() => {
    const lat = Number(params.get('lat'));
    const lng = Number(params.get('lng'));
    if (!params.get('lat') || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const acc = Number(params.get('acc'));
    return { latitude: lat, longitude: lng, ...(acc > 0 ? { accuracy: acc, source: 'gps' as const } : { source: 'manual' as const }) };
  });
  const [stepError, setStepError] = useState<string | null>(null);
  // Image-first: what the AI drafted from the photos, and whether the description started from it.
  const [draftFor, setDraftFor] = useState<string>('');
  const [usedDraft, setUsedDraft] = useState<string | null>(null);
  // Voice reporting: the description came from the reporter's own spoken account.
  const [fromVoice, setFromVoice] = useState(false);
  const draft = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      photos.slice(0, 3).forEach((p) => fd.append('images', p.file));
      return api<Draft>(guest ? '/public/reports/draft' : '/reports/draft', { method: 'POST', body: fd });
    },
    onSuccess: (d) => {
      // No problem recognised: show the warning only; the AI's note about the photo is not a report description.
      if (!d.ok || d.notAProblem) return;
      // Fill only what the reporter has not written or chosen yet.
      if (!description.trim()) { setDescription(d.description); setUsedDraft(d.description); }
      if (!categoryCode && d.categoryCode && d.confidence >= 0.5) { setCategoryCode(d.categoryCode); setCategoryByAi(true); }
    },
  });

  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), [photos]);
  // Where an offline report lands: fetch that screen's code now, while there is still a connection.
  useEffect(() => { if (!guest) void import('./MyReportsPage'); }, [guest]);

  const submit = useMutation({
    mutationFn: async (): Promise<{ report: Report } | { queued: true } | { reference: string; trackingToken: string }> => {
      const fields: Record<string, string> = {
        description: description.trim(),
        latitude: String(location!.latitude),
        longitude: String(location!.longitude),
        observedAt: new Date(observedAt).toISOString(),
        descriptionOrigin: fromVoice ? 'VOICE' : !usedDraft ? 'USER' : description.trim() === usedDraft.trim() ? 'AI_DRAFT' : 'AI_EDITED',
      };
      if (location!.accuracy) fields.accuracy = String(Math.round(location!.accuracy));
      if (categoryCode) fields.categoryCode = categoryCode;
      // No connection: keep it on the device; it is sent automatically when the network is back.
      // (Visitors have no account to keep it under: they are asked to send it when back online.)
      const keep = async () => { await queueReport(user!.id, fields, photos.map((p) => p.file)); return { queued: true as const }; };
      if (!navigator.onLine && !guest) return keep();
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      photos.forEach((p) => fd.append('images', p.file));
      if (guest) return api<{ reference: string; trackingToken: string }>('/public/reports', { method: 'POST', body: fd });
      try {
        return await api<{ report: Report }>('/reports', { method: 'POST', body: fd });
      } catch (err) {
        if (isOffline(err)) return keep();
        throw err;
      }
    },
    // TanStack Query pauses mutations while offline by default; this one must run to save the report locally.
    networkMode: 'always',
    onSuccess: (r) => {
      if ('trackingToken' in r) {
        rememberGuestReport(r.reference, r.trackingToken);
        return navigate(`/track/${r.reference}?key=${encodeURIComponent(r.trackingToken)}&created=1`, { replace: true });
      }
      navigate('report' in r ? `/app/reports/${r.report.id}?created=1` : '/app/reports?queued=1', { replace: true });
    },
  });

  function next() {
    setStepError(null);
    if (step === 0 && photos.length === 0) return setStepError(tr('أضف صورة واحدة على الأقل.'));
    if (step === 0) {
      const key = photos.map((p) => p.preview).join('|');
      if (key !== draftFor) { setDraftFor(key); draft.mutate(); }
    }
    if (step === 1) {
      const check = createReportSchema.shape.description.safeParse(description);
      if (!check.success) return setStepError(t(check.error.issues[0].message));
    }
    if (step === 2 && !location) return setStepError(tr('حدّد موقع المشكلة على الخريطة.'));
    setStep((s) => s + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <>
      <PageHeader title={tr('بلاغ جديد')} subtitle={tr('صوّر المشكلة، صِفها، وحدّد مكانها. يستغرق ذلك دقيقة واحدة.')} />
      {guest && (
        <div className="mb-4">
          <Alert tone="info">
            {tr('تبلّغ دون حساب: بعد الإرسال تحصل على رابط خاص تتابع منه حالة بلاغك. لمتابعة كل بلاغاتك والتحدث مع الجهة المختصة')}{' '}
            <Link to="/login" className="font-semibold underline">{tr('سجّل الدخول')}</Link>{' '}{tr('أو')}{' '}<Link to="/register" className="font-semibold underline">{tr('أنشئ حساباً')}</Link>.
          </Alert>
        </div>
      )}
      <Stepper current={step} />

      <Card className="mt-6">
        {stepError && <div className="mb-4"><Alert tone="error">{stepError}</Alert></div>}
        {step === 0 && <PhotosStep photos={photos} setPhotos={setPhotos} setError={setStepError} />}
        {step === 1 && (
          <>
            <DraftCard pending={draft.isPending} draft={draft.data} failed={draft.isError} categories={categories.data?.categories ?? []}
              description={description} usedDraft={usedDraft}
              applyDraft={(text) => { setDescription(text); setUsedDraft(text); setFromVoice(false); }}
              addAnswer={(answer) => setDescription((d) => `${d.trim()}${d.trim() ? '\n' : ''}${answer.trim()}`)} />
            <DescriptionStep
              description={description} setDescription={(v) => { setDescription(v); if (!v.trim()) { setUsedDraft(null); setFromVoice(false); } }}
              voice={<VoiceRecorder guest={guest} onUse={(v) => {
                // Replace an empty box or an untouched photo draft; otherwise add after what was written.
                const untouched = !description.trim() || (usedDraft !== null && description.trim() === usedDraft.trim());
                setDescription(untouched ? v.description : `${description.trim()}\n${v.description}`);
                setUsedDraft(null);
                setFromVoice(true);
                if ((!categoryCode || categoryByAi) && v.categoryCode && v.confidence >= 0.5) { setCategoryCode(v.categoryCode); setCategoryByAi(true); }
              }} />}
              observedAt={observedAt} setObservedAt={setObservedAt}
              categoryCode={categoryCode} setCategoryCode={(c) => { setCategoryCode(c); setCategoryByAi(false); }} categories={categories.data?.categories ?? []}
            />
          </>
        )}
        {step === 2 && <LocationStep location={location} setLocation={setLocation} guest={guest} />}
        {step === 3 && (
          <ReviewStep photos={photos} description={description} observedAt={observedAt} location={location!}
            aiOrigin={fromVoice ? tr('من وصفك الصوتي') : !usedDraft ? null : description.trim() === usedDraft.trim() ? tr('كما اقترحه الذكاء الاصطناعي') : tr('مقترح آلياً وعدّلته')}
            category={categories.data?.categories.find((c) => c.code === categoryCode) ?? null} onEdit={setStep} />
        )}

        {submit.isError && <div className="mt-4"><Alert tone="error">{errorText(submit.error)}</Alert></div>}

        <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
          {step > 0 ? (
            <Button variant="secondary" onClick={() => { setStepError(null); setStep((s) => s - 1); }} disabled={submit.isPending}>
              <ChevronRight className="flip-ltr size-4" /> {t('common.back')}
            </Button>
          ) : <span />}
          {step < 3 ? (
            <Button onClick={next}>{tr('التالي')}{' '}<ChevronLeft className="flip-ltr size-4" /></Button>
          ) : (
            <Button size="lg" onClick={() => submit.mutate()} loading={submit.isPending}>
              {submit.isPending ? tr('جارٍ الإرسال والتحليل…') : tr('أرسل البلاغ')}
            </Button>
          )}
        </div>
      </Card>
    </>
  );
}

