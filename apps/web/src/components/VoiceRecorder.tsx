import { useMutation } from '@tanstack/react-query';
import { Check, Loader2, Mic, RotateCcw, ShieldCheck, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  liveSpeechSupported, MAX_SECONDS, startLiveSpeech, startRecording, toWav, voiceSupported,
  type LiveSpeech, type Recording, type VoiceDraft,
} from '../lib/voice';
import { errorText, lang, numberFormat, tr } from '../i18n';
import { Button, cx } from './ui';

type Ready = Extract<VoiceDraft, { ok: true }>;
type Input = { transcript: string } | { audio: Blob };
const AUDIO_MODE_KEY = 'balligh:voice-audio-mode';

/**
 * "Describe it by voice". Where the browser can (Chrome, Edge, Android, iPhone) the words are recognised
 * live on the device and appear while speaking; Gemini then turns them into a clear description in
 * seconds. Elsewhere the recording is sent and Gemini listens to it (slower). The audio is never stored.
 */
export function VoiceRecorder({ guest, onUse }: { guest: boolean; onUse: (draft: Ready) => void }) {
  // Live recognition when the browser has it; after it fails once on this device, record the audio instead.
  const [live, setLive] = useState(() => {
    try { return liveSpeechSupported() && sessionStorage.getItem(AUDIO_MODE_KEY) !== '1'; } catch { return liveSpeechSupported(); }
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'recording' | 'denied'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState({ final: '', interim: '' });
  const recording = useRef<Recording | null>(null);
  const speech = useRef<LiveSpeech | null>(null);

  const send = useMutation({
    mutationFn: async (input: Input) => {
      const fd = new FormData();
      if ('transcript' in input) fd.append('transcript', input.transcript);
      else fd.append('audio', await toWav(input.audio), 'voice.wav');
      return api<VoiceDraft>(guest ? '/public/reports/voice' : '/reports/voice', { method: 'POST', body: fd });
    },
  });
  const { mutate } = send;

  const switchToAudio = useCallback(() => {
    setLive(false);
    try { sessionStorage.setItem(AUDIO_MODE_KEY, '1'); } catch { /* ignore */ }
  }, []);

  const stop = useCallback(async () => {
    setState('idle');
    if (speech.current) {
      const s = speech.current;
      speech.current = null;
      const text = await s.stop();
      if (text) mutate({ transcript: text });
      else {
        // Nothing was recognised: next time, record the audio and let Gemini listen to it.
        switchToAudio();
        setNotice(tr('لم نلتقط أي كلام. اضغط الميكروفون مرة أخرى وسنسجّل صوتك ونرسله للتحليل.'));
      }
    } else if (recording.current) {
      const r = recording.current;
      recording.current = null;
      mutate({ audio: await r.stop() });
    }
  }, [mutate, switchToAudio]);

  // Timer (and level meter when recording audio); stops by itself at the limit.
  useEffect(() => {
    if (state !== 'recording') return;
    const started = Date.now();
    const id = window.setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setSeconds(s);
      if (recording.current) setLevel(recording.current.level());
      if (s >= MAX_SECONDS) void stop();
    }, 100);
    return () => window.clearInterval(id);
  }, [state, stop]);

  useEffect(() => () => { speech.current?.cancel(); recording.current?.cancel(); }, []);

  async function start() {
    send.reset();
    setNotice(null);
    setHeard({ final: '', interim: '' });
    setSeconds(0);
    if (live) {
      const listen = (tag: string) => {
        speech.current = startLiveSpeech(tag,
          (final, interim) => setHeard({ final, interim }),
          (error) => {
            speech.current = null;
            console.warn('speech recognition failed:', error, tag);
            if (error === 'not-allowed' || error === 'service-not-allowed') return setState('denied');
            // Some browsers lack the Palestinian variant: retry once with general Arabic.
            if (error === 'language-not-supported' && tag === 'ar-PS') return listen('ar-SA');
            // No speech service here (offline, blocked, unsupported): fall back to recording the audio.
            setState('idle');
            switchToAudio();
            setNotice(tr('التعرّف المباشر على الكلام لا يعمل على هذا الجهاز الآن. اضغط الميكروفون مرة أخرى وسنسجّل صوتك ونرسله للتحليل.'));
          });
      };
      listen(lang === 'en' ? 'en-US' : 'ar-PS');
      setState('recording');
      return;
    }
    try {
      recording.current = await startRecording();
      setState('recording');
    } catch {
      setState('denied');
    }
  }

  function cancel() {
    speech.current?.cancel();
    recording.current?.cancel();
    speech.current = null;
    recording.current = null;
    setState('idle');
  }

  if (!live && !voiceSupported()) return null;
  const result = send.data;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const spoken = `${heard.final} ${heard.interim}`.trim();

  return (
    <div className="rounded-card border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-900/60 dark:bg-brand-900/15">
      {state === 'recording' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-4">
            <span className="relative flex size-14 items-center justify-center rounded-full bg-red-600 text-white">
              <span className={cx('absolute inset-0 rounded-full bg-red-500/40', live && 'animate-ping')}
                style={live ? undefined : { transform: `scale(${1 + level * 0.6})`, transition: 'transform .1s' }} aria-hidden />
              <Mic className="relative size-6" aria-hidden />
            </span>
            <div className="min-w-40 flex-1">
              <p className="font-semibold">{tr('أسجّل… تكلّم بشكل طبيعي')}</p>
              <p className="text-sm text-muted tabular-nums"><bdi dir="ltr">{mmss(seconds)} / {mmss(MAX_SECONDS)}</bdi></p>
            </div>
            <Button onClick={() => void stop()}><Square className="size-4" /> {tr('انتهيت')}</Button>
            <Button variant="ghost" onClick={cancel} aria-label={tr('إلغاء التسجيل')}><X className="size-4" /></Button>
          </div>
          {live && (
            <p className="min-h-12 rounded-lg bg-surface p-3 text-sm leading-7" aria-live="polite">
              {spoken ? <>{heard.final} <span className="text-muted">{heard.interim}</span></> : <span className="text-muted">{tr('ستظهر كلماتك هنا وأنت تتكلم…')}</span>}
            </p>
          )}
        </div>
      ) : send.isPending ? (
        <div className="flex items-center gap-3" role="status">
          <Loader2 className="size-6 animate-spin text-brand-600" aria-hidden />
          <div>
            <p className="font-medium">{tr('نكتب البلاغ من كلامك…')}</p>
            {!live && <p className="text-sm text-muted">{tr('قد يستغرق الاستماع إلى التسجيل حتى دقيقتين.')}</p>}
          </div>
        </div>
      ) : result?.ok && !result.notAProblem ? (
        <div className="space-y-3">
          <div>
            <p className="text-xs font-semibold text-muted">{tr('ما سمعناه')}</p>
            <p className="mt-1 rounded-lg bg-surface p-2.5 text-sm leading-7 text-ink-2">«{result.transcript}»</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted">{tr('الوصف المقترح للبلاغ')}</p>
            <p className="mt-1 leading-7">{result.description}</p>
          </div>
          {result.removedPersonalData && (
            <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300"><ShieldCheck className="size-4" /> {tr('حذفنا أسماء أو أرقاماً شخصية ذُكرت في التسجيل.')}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { onUse(result); send.reset(); }}><Check className="size-4" /> {tr('استخدم هذا الوصف')}</Button>
            <Button size="sm" variant="ghost" onClick={() => void start()}><RotateCcw className="size-4" /> {tr('سجّل من جديد')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => void start()} aria-label={tr('صِف المشكلة بصوتك')}
            className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow-md transition hover:bg-brand-700 focus-visible:ring-4 focus-visible:ring-brand-300">
            <Mic className="size-6" aria-hidden />
          </button>
          <div className="min-w-48 flex-1">
            <p className="font-semibold">{tr('صِف المشكلة بصوتك')}</p>
            <p className={cx('text-sm', notice || state === 'denied' || send.isError || result ? 'text-amber-700 dark:text-amber-300' : 'text-ink-2')} role={notice ? 'status' : undefined}>
              {notice ?? (state === 'denied' ? tr('لم تسمح باستخدام الميكروفون. فعّله من إعدادات المتصفح، أو اكتب الوصف.')
                : send.isError ? errorText(send.error)
                  : result && !result.ok ? tr('تعذّر فهم التسجيل الآن. جرّب مرة أخرى أو اكتب الوصف.')
                    : result?.ok ? tr('لم نسمع وصفاً لمشكلة. حاول مرة أخرى بجملة أوضح.')
                      : tr('اضغط وتكلّم بلهجتك، حتى دقيقتين. نكتب البلاغ عنك، ولا نحفظ التسجيل.'))}
            </p>
          </div>
          {send.isSuccess && result?.ok && <span className="text-xs text-muted">{numberFormat.format(Math.round(result.latencyMs / 100) / 10)} {tr('ث')}</span>}
        </div>
      )}
    </div>
  );
}
