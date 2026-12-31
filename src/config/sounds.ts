import moveUrl from '../assets/sounds/move.mp3';
import captureUrl from '../assets/sounds/capture.mp3';
import checkUrl from '../assets/sounds/check.mp3';
import woodSoftUrl from '../assets/sounds/wood-soft.mp3';

export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'blunder'
  | 'brilliant';

type SampleKey = 'move' | 'capture' | 'check' | 'woodSoft';

const SAMPLE_URLS: Record<SampleKey, string> = {
  move: moveUrl,
  capture: captureUrl,
  check: checkUrl,
  woodSoft: woodSoftUrl,
};

const MASTER_VOLUME = 0.68;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
const decodedBuffers: Partial<Record<SampleKey, AudioBuffer>> = {};
const rawArrayBuffers: Partial<Record<SampleKey, ArrayBuffer>> = {};
let preloadStarted = false;
let unlockListenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(MASTER_VOLUME, audioCtx.currentTime);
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
    // Slice so decodeAudioData never detaches the cached ArrayBuffer
    const buf = await ctx.decodeAudioData(raw.slice(0));
    decodedBuffers[key] = buf;
    return buf;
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

function jitterRate(base = 1, pct = 0.025): number {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

function playBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  opts: { delay?: number; gain?: number; rate?: number } = {}
): void {
  if (!masterGain) return;
  const { delay = 0, gain = 1, rate = 1 } = opts;
  const startTime = ctx.currentTime + Math.max(0, delay);

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.setValueAtTime(jitterRate(rate, 0.02), startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(gain, startTime);

  src.connect(env);
  env.connect(masterGain);
  src.start(startTime);
}

function playSubtleWarmGlow(ctx: AudioContext, startTime: number): void {
  if (!masterGain) return;
  // Whisper-soft warm open-fifth harmonic breath (for drill solved feedback)
  const notes = [587.33, 880]; // D5 -> A5
  for (let i = 0; i < notes.length; i++) {
    const t = startTime + i * 0.045;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[i], t);

    const amp = 0.1 * Math.pow(0.78, i);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);

    osc.connect(env);
    env.connect(masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }
}

function playHtmlFallback(key: SampleKey, volume = 0.65): void {
  if (typeof Audio === 'undefined') return;
  try {
    const el = new Audio(SAMPLE_URLS[key]);
    el.volume = Math.max(0, Math.min(1, volume * MASTER_VOLUME));
    void el.play().catch(() => {
      // Ignore autoplay blocks prior to user gesture
    });
  } catch {
    // Ignore environments without HTMLAudioElement
  }
}

function scheduleSound(ctx: AudioContext, kind: ChessSoundKind): void {
  const playOrLoad = (
    key: SampleKey,
    opts: { delay?: number; gain?: number; rate?: number } = {}
  ) => {
    const existing = decodedBuffers[key];
    if (existing) {
      playBuffer(ctx, existing, opts);
      return;
    }
    // Kick off Web Audio decode for future zero-latency playback, and play HTMLAudio right now
    void decodeSample(ctx, key);
    if (!opts.delay) {
      playHtmlFallback(key, opts.gain ?? 0.85);
    } else {
      window.setTimeout(() => playHtmlFallback(key, opts.gain ?? 0.85), Math.round(opts.delay * 1000));
    }
  };

  switch (kind) {
    case 'move':
      // Crisp, dry CC0 wooden piece placement
      playOrLoad('move', { gain: 0.9, rate: 1.0 });
      break;

    case 'capture':
      // Crisp real recorded wooden capture
      playOrLoad('capture', { gain: 0.95, rate: 1.0 });
      break;

    case 'castle':
      // Authentic two-piece wooden castling cadence (warm King, crisper Rook)
      playOrLoad('move', { gain: 0.86, rate: 0.94 });
      playOrLoad('move', { delay: 0.095, gain: 0.82, rate: 1.06 });
      break;

    case 'check':
      // Distinct, dry hardwood/alabaster acoustic tap (zero intrusive bell/alarm)
      playOrLoad('check', { gain: 0.92, rate: 1.04 });
      break;

    case 'brilliant':
      // Clean wooden move + subtle warm acoustic glow (used in drill solved feedback)
      playOrLoad('move', { gain: 0.85, rate: 1.03 });
      playSubtleWarmGlow(ctx, ctx.currentTime + 0.018);
      break;

    case 'blunder':
      // Softer, deeper muted wooden settle (used in drill mistake feedback)
      playOrLoad('woodSoft', { gain: 0.85, rate: 0.9 });
      break;
  }
}

/**
 * Real recorded CC0 open-source wooden chess sound engine (Web Audio API + HTMLAudio fallback).
 * Preloads tiny studio wood samples (~19 KB total) for zero-latency polyphonic ASMR playback.
 */
export function playChessSound(kind: ChessSoundKind): void {
  const ctx = getAudioContext();
  preloadSamples();
  if (!ctx) {
    playHtmlFallback(kind === 'capture' ? 'capture' : kind === 'check' ? 'check' : 'move');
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
