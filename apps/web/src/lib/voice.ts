/**
 * Voice recording for reports. Browsers record in different formats (Chrome/Android WebM, iPhone MP4),
 * so the recording is decoded and re-encoded here as 16 kHz mono WAV: one format the server and Gemini
 * always understand, and small (about 32 KB per second).
 */

export const MAX_SECONDS = 120;

export function voiceSupported() {
  return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && window.isSecureContext;
}

export type Recording = {
  stop: () => Promise<Blob>;
  cancel: () => void;
  /** 0..1, how loud the microphone is right now (for the level meter). */
  level: () => number;
};

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.start(250);

  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const data = new Uint8Array(analyser.fftSize);

  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  return {
    level() {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      return Math.min(1, peak / 64);
    },
    stop: () => new Promise<Blob>((resolve) => {
      recorder.onstop = () => { release(); resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })); };
      recorder.stop();
    }),
    cancel() {
      recorder.onstop = release;
      if (recorder.state !== 'inactive') recorder.stop();
      else release();
    },
  };
}

/** Any recorded blob → 16 kHz mono 16-bit WAV. */
export async function toWav(blob: Blob): Promise<Blob> {
  const decoder = new AudioContext();
  const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
  void decoder.close();

  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const mono = (await offline.startRendering()).getChannelData(0);

  const out = new DataView(new ArrayBuffer(44 + mono.length * 2));
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); out.setUint32(4, 36 + mono.length * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, mono.length * 2, true);
  for (let i = 0; i < mono.length; i++) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    out.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

export type VoiceDraft =
  | { ok: false }
  | {
    ok: true; model: string; latencyMs: number; transcript: string; description: string; notAProblem: boolean;
    categoryCode: string | null; confidence: number; severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; removedPersonalData: boolean;
  };

// ── Live speech recognition (Chrome, Edge, Android, Safari/iPhone): words appear while speaking ──

type SpeechResultList = ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
type SpeechRecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function speechCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const liveSpeechSupported = () => typeof window !== 'undefined' && !!speechCtor();

export type LiveSpeech = { stop: () => Promise<string>; cancel: () => void };

/**
 * Starts live recognition. `onText(final, interim)` is called as words arrive. Phones often end recognition
 * after a pause; it restarts by itself until stop() or cancel(), keeping what was already said.
 */
export function startLiveSpeech(langTag: string, onText: (finalText: string, interim: string) => void, onFail: (error: string) => void): LiveSpeech {
  const Ctor = speechCtor()!;
  let finalText = '';
  let lastInterim = '';
  let active = true;
  let rec: SpeechRecognitionLike;

  const begin = () => {
    rec = new Ctor();
    rec.lang = langTag;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText = `${finalText} ${r[0].transcript}`.trim();
        else interim += r[0].transcript;
      }
      lastInterim = interim.trim();
      onText(finalText, lastInterim);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // silence: keep listening
      active = false;
      onFail(e.error);
    };
    rec.onend = () => { if (active) begin(); };
    rec.start();
  };
  begin();

  return {
    // The last words are finalised just after stopping: wait for the end (at most 2 s), keep any leftover.
    stop: () => new Promise<string>((resolve) => {
      active = false;
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(`${finalText} ${lastInterim}`.trim()); } };
      rec.onend = finish;
      window.setTimeout(finish, 2000);
      rec.stop();
    }),
    cancel() { active = false; rec.abort(); },
  };
}
