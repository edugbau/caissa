import moveUrl from '../assets/sounds/move.mp3';
import captureUrl from '../assets/sounds/capture.mp3';
import checkUrl from '../assets/sounds/check.mp3';
import confirmationUrl from '../assets/sounds/confirmation.mp3';
import errorUrl from '../assets/sounds/error.mp3';

export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'blunder'
  | 'brilliant';

type SampleKey = 'move' | 'capture' | 'check' | 'confirmation' | 'error';

const SAMPLE_URLS: Record<SampleKey, string> = {
  move: moveUrl,
  capture: captureUrl,
  check: checkUrl,
  confirmation: confirmationUrl,
  error: errorUrl,
};

export const DEFAULT_SOUND_VOLUME = 50;

let masterVolume = DEFAULT_SOUND_VOLUME / 100;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
const decodedBuffers: Partial<Record<SampleKey, AudioBuffer>> = {};
const rawArrayBuffers: Partial<Record<SampleKey, ArrayBuffer>> = {};
let preloadStarted = false;
let unlockListenersAttached = false;

/**
 * Set master chess sound volume (0..100 percentage).
 */
export function setChessSoundVolume(percent: number): void {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : DEFAULT_SOUND_VOLUME;
  masterVolume = clamped / 100;
  if (audioCtx && masterGain) {
    masterGain.gain.setValueAtTime(masterVolume, audioCtx.currentTime);
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(masterVolume, audioCtx.currentTime);
    masterGain.connect(audioCtx.destination);
  }
  return audioCtx;
}

async function decodeSample(ctx: AudioContext, key: SampleKey): Promise<AudioBuffer | null> {
  if (decodedBuffers[key]) return decodedBuffers[key]!;
  try {
    let raw = rawArrayBuffers[key];
    if (!raw) {
      const res = await fetch(SAMPLE_URLS[key]);
      if (!res.ok) return null;
      raw = await res.arrayBuffer();
      rawArrayBuffers[key] = raw;
    }
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    decodedBuffers[key] = decoded;
    return decoded;
  } catch {
    return null;
  }
}

function preloadSamples(): void {
  if (preloadStarted || typeof window === 'undefined') return;
  preloadStarted = true;
  const ctx = getAudioContext();
  if (!ctx) return;
  for (const key of Object.keys(SAMPLE_URLS) as SampleKey[]) {
    void decodeSample(ctx, key);
  }
}

function attachUnlockListeners(): void {
  if (unlockListenersAttached || typeof window === 'undefined') return;
  unlockListenersAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    preloadSamples();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (ctx && ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
  };

  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

if (typeof window !== 'undefined') {
  attachUnlockListeners();
}

function playBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  opts: { delay?: number; gain?: number } = {}
): void {
  if (!masterGain) return;
  const { delay = 0, gain = 1 } = opts;
  const startTime = ctx.currentTime + Math.max(0, delay);

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const env = ctx.createGain();
  env.gain.setValueAtTime(gain, startTime);

  src.connect(env);
  env.connect(masterGain);
  src.start(startTime);
}

function playHtmlFallback(key: SampleKey, volume = 1): void {
  if (typeof Audio === 'undefined' || masterVolume <= 0) return;
  try {
    const el = new Audio(SAMPLE_URLS[key]);
    el.volume = Math.max(0, Math.min(1, volume * masterVolume));
    void el.play().catch(() => {
      // Ignore autoplay blocks prior to user gesture
    });
  } catch {
    // Ignore environments without HTMLAudioElement
  }
}

function scheduleSound(ctx: AudioContext, kind: ChessSoundKind): void {
  const playOrLoad = (key: SampleKey, opts: { delay?: number; gain?: number } = {}) => {
    const existing = decodedBuffers[key];
    if (existing) {
      playBuffer(ctx, existing, opts);
      return;
    }
    void decodeSample(ctx, key);
    if (!opts.delay) {
      playHtmlFallback(key, opts.gain ?? 1);
    } else {
      window.setTimeout(
        () => playHtmlFallback(key, opts.gain ?? 1),
        Math.round(opts.delay * 1000)
      );
    }
  };

  switch (kind) {
    case 'move':
      playOrLoad('move');
      break;

    case 'capture':
      playOrLoad('capture');
      break;

    case 'castle':
      playOrLoad('move');
      playOrLoad('move', { delay: 0.095, gain: 0.92 });
      break;

    case 'check':
      playOrLoad('check');
      break;

    case 'brilliant':
      playOrLoad('confirmation');
      break;

    case 'blunder':
      playOrLoad('error', { gain: 0.78 });
      break;
  }
}

/**
 * Official Lichess "Lisp" sound pack (CC BY-NC-SA 4.0 by EdinburghCollective).
 * Preloaded into Web Audio AudioBuffers for zero-latency polyphonic playback with HTMLAudio fallback.
 */
export function playChessSound(kind: ChessSoundKind): void {
  if (masterVolume <= 0) return;
  const ctx = getAudioContext();
  preloadSamples();
  if (!ctx) {
    const key: SampleKey =
      kind === 'capture'
        ? 'capture'
        : kind === 'check'
          ? 'check'
          : kind === 'brilliant'
            ? 'confirmation'
            : kind === 'blunder'
              ? 'error'
              : 'move';
    playHtmlFallback(key);
    return;
  }

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => scheduleSound(ctx, kind))
      .catch(() => {
        playHtmlFallback(kind === 'capture' ? 'capture' : 'move');
      });
    return;
  }

  scheduleSound(ctx, kind);
}
