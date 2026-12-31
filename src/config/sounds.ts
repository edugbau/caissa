import woodSoftUrl from '../assets/sounds/wood-soft.mp3';
import woodWarmUrl from '../assets/sounds/wood-warm.mp3';

export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'blunder'
  | 'brilliant';

type SampleKey = 'soft' | 'warm';

const SAMPLE_URLS: Record<SampleKey, string> = {
  soft: woodSoftUrl,
  warm: woodWarmUrl,
};

const MASTER_VOLUME = 0.8;

let audioCtx: AudioContext | null = null;
let masterBus: GainNode | null = null;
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

    // Velvet ASMR acoustic bus:
    // warm low-mid body (240 Hz) -> silky low-pass rolloff (1850 Hz) -> gentle master gain
    // Eliminates any harsh click/treble so every piece sounds warm, felt-cushioned, and relaxing.
    const bus = audioCtx.createGain();
    bus.gain.setValueAtTime(1.0, audioCtx.currentTime);

    const warmth = audioCtx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.setValueAtTime(240, audioCtx.currentTime);
    warmth.Q.setValueAtTime(0.8, audioCtx.currentTime);
    warmth.gain.setValueAtTime(2.5, audioCtx.currentTime);

    const velvetLowpass = audioCtx.createBiquadFilter();
    velvetLowpass.type = 'lowpass';
    velvetLowpass.frequency.setValueAtTime(1850, audioCtx.currentTime);
    velvetLowpass.Q.setValueAtTime(0.55, audioCtx.currentTime);

    const output = audioCtx.createGain();
    output.gain.setValueAtTime(MASTER_VOLUME, audioCtx.currentTime);

    bus.connect(warmth);
    warmth.connect(velvetLowpass);
    velvetLowpass.connect(output);
    output.connect(audioCtx.destination);

    masterBus = bus;
  }
  return audioCtx;
}

/**
 * Trim any leading silence (> 2ms below -42 dB) so audio triggers instantaneously on move.
 */
function trimLeadingSilence(ctx: AudioContext, buf: AudioBuffer): AudioBuffer {
  const data = buf.getChannelData(0);
  const threshold = 0.008;
  let startSample = 0;
  for (let i = 0; i < data.length; i++) {
    if (Math.abs(data[i]) > threshold) {
      startSample = Math.max(0, i - Math.floor(buf.sampleRate * 0.002));
      break;
    }
  }
  if (startSample < 64 || startSample >= buf.length - 64) return buf;
  const trimmedLen = buf.length - startSample;
  const out = ctx.createBuffer(buf.numberOfChannels, trimmedLen, buf.sampleRate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    out.copyToChannel(buf.getChannelData(ch).subarray(startSample), ch);
  }
  return out;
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
    const trimmed = trimLeadingSilence(ctx, decoded);
    decodedBuffers[key] = trimmed;
    return trimmed;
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
  opts: { delay?: number; gain?: number; rate?: number; lowpassHz?: number } = {}
): void {
  if (!masterBus) return;
  const { delay = 0, gain = 1, rate = 1, lowpassHz } = opts;
  const startTime = ctx.currentTime + Math.max(0, delay);

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.setValueAtTime(jitterRate(rate, 0.02), startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(gain, startTime);

  if (lowpassHz) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lowpassHz, startTime);
    src.connect(lp);
    lp.connect(env);
  } else {
    src.connect(env);
  }
  env.connect(masterBus);
  src.start(startTime);
}

function playWarmMellowChord(ctx: AudioContext, startTime: number): void {
  if (!masterBus) return;
  // Soft, warm, low-passed wood-marimba glow (calming drill solved cue)
  const notes = [392.0, 587.33]; // G4 -> D5 (warm mellow fifth)
  for (let i = 0; i < notes.length; i++) {
    const t = startTime + i * 0.05;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[i], t);

    const amp = 0.08 * Math.pow(0.8, i);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.016);
    env.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);

    osc.connect(env);
    env.connect(masterBus);
    osc.start(t);
    osc.stop(t + 0.26);
  }
}

function playHtmlFallback(key: SampleKey, volume = 0.72): void {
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
    opts: { delay?: number; gain?: number; rate?: number; lowpassHz?: number } = {}
  ) => {
    const existing = decodedBuffers[key];
    if (existing) {
      playBuffer(ctx, existing, opts);
      return;
    }
    void decodeSample(ctx, key);
    if (!opts.delay) {
      playHtmlFallback(key, opts.gain ?? 0.85);
    } else {
      window.setTimeout(
        () => playHtmlFallback(key, opts.gain ?? 0.85),
        Math.round(opts.delay * 1000)
      );
    }
  };

  switch (kind) {
    case 'move':
      // Soft, velvety felt-on-wood placement (calm, warm, relaxing ASMR)
      playOrLoad('soft', { gain: 0.92, rate: 0.98, lowpassHz: 1550 });
      break;

    case 'capture':
      // Fuller, deeper, cozy wooden chess piece placement (rounded, never sharp/harsh)
      playOrLoad('warm', { gain: 0.96, rate: 0.92, lowpassHz: 1750 });
      break;

    case 'castle':
      // Calm two-step felt-wood glide: deeper King, slightly lighter Rook
      playOrLoad('soft', { gain: 0.88, rate: 0.91, lowpassHz: 1450 });
      playOrLoad('soft', { delay: 0.105, gain: 0.84, rate: 1.03, lowpassHz: 1650 });
      break;

    case 'check':
      // Distinct, warm rounded wooden knock (slightly clearer, zero harsh click or alarm)
      playOrLoad('warm', { gain: 0.92, rate: 1.04, lowpassHz: 2100 });
      break;

    case 'brilliant':
      // Soft wood settle + calming warm fifth breath (drill solved cue)
      playOrLoad('soft', { gain: 0.86, rate: 1.02 });
      playWarmMellowChord(ctx, ctx.currentTime + 0.02);
      break;

    case 'blunder':
      // Extra-soft muted low felt thud (calm drill mistake cue)
      playOrLoad('soft', { gain: 0.78, rate: 0.8, lowpassHz: 950 });
      break;
  }
}

/**
 * Relaxing, warm felt-on-wood ASMR chess sound engine backed by CC0 acoustic recordings.
 * Auto-trims leading silence and routes through a silky low-pass warmth bus for zero harshness.
 */
export function playChessSound(kind: ChessSoundKind): void {
  const ctx = getAudioContext();
  preloadSamples();
  if (!ctx) {
    playHtmlFallback(kind === 'capture' || kind === 'check' ? 'warm' : 'soft');
    return;
  }

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => scheduleSound(ctx, kind))
      .catch(() => {
        playHtmlFallback(kind === 'capture' || kind === 'check' ? 'warm' : 'soft');
      });
    return;
  }

  scheduleSound(ctx, kind);
}
