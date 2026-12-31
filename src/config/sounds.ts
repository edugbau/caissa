export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'blunder'
  | 'brilliant';

interface AudioGraph {
  ctx: AudioContext;
  bus: GainNode;
  noise: AudioBuffer;
}

let graph: AudioGraph | null = null;
let unlockListenersAttached = false;

/**
 * Reusable organic brown-pink noise buffer for dry wooden grain & felt contact.
 */
function createWoodNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.1);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.995 * b0 + white * 0.032;
    b1 = 0.978 * b1 + white * 0.04;
    b2 = 0.935 * b2 + white * 0.055;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.15));
  }
  return buffer;
}

function attachUnlockListeners(): void {
  if (unlockListenersAttached || typeof window === 'undefined') return;
  unlockListenersAttached = true;

  const unlock = () => {
    const g = getAudioGraph();
    if (g && g.ctx.state === 'suspended') {
      void g.ctx.resume();
    }
    if (g && g.ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
  };

  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

function getAudioGraph(): AudioGraph | null {
  if (typeof window === 'undefined') return null;
  if (!graph) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();

    // Intimate, silky acoustic wood bus:
    // gentle warmth -> smooth 3.6 kHz silky low-pass -> soft protective limiter -> comfortable output level
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1.0, ctx.currentTime);

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.setValueAtTime(280, ctx.currentTime);
    warmth.Q.setValueAtTime(0.85, ctx.currentTime);
    warmth.gain.setValueAtTime(1.5, ctx.currentTime);

    const silkFilter = ctx.createBiquadFilter();
    silkFilter.type = 'lowpass';
    silkFilter.frequency.setValueAtTime(3600, ctx.currentTime);
    silkFilter.Q.setValueAtTime(0.6, ctx.currentTime);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-8, ctx.currentTime);
    limiter.knee.setValueAtTime(14, ctx.currentTime);
    limiter.ratio.setValueAtTime(2.5, ctx.currentTime);
    limiter.attack.setValueAtTime(0.003, ctx.currentTime);
    limiter.release.setValueAtTime(0.06, ctx.currentTime);

    const output = ctx.createGain();
    output.gain.setValueAtTime(0.45, ctx.currentTime);

    bus.connect(warmth);
    warmth.connect(silkFilter);
    silkFilter.connect(limiter);
    limiter.connect(output);
    output.connect(ctx.destination);

    graph = {
      ctx,
      bus,
      noise: createWoodNoiseBuffer(ctx),
    };
  }
  attachUnlockListeners();
  return graph;
}

function jitter(base: number, pct = 0.03): number {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

/**
 * Short, dry filtered hardwood impulse (the core of a real wooden chess piece sound).
 */
function triggerWoodGrain(
  g: AudioGraph,
  startTime: number,
  freq: number,
  q: number,
  gain: number,
  decay: number
) {
  const { ctx, bus, noise } = g;
  const src = ctx.createBufferSource();
  src.buffer = noise;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(jitter(freq, 0.035), startTime);
  bp.Q.setValueAtTime(q, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain, startTime + 0.0012);
  env.gain.exponentialRampToValueAtTime(0.0008, startTime + decay);

  src.connect(bp);
  bp.connect(env);
  env.connect(bus);
  src.start(startTime);
  src.stop(startTime + decay + 0.012);
}

/**
 * Crisp, dry, Chess.com-style ASMR wooden piece placement ("tock"):
 * - Ultra-short (~40-50ms) acoustic wood body with felt cushion
 * - Mostly natural filtered hardwood resonances + subtle damped base thump
 * - Zero metallic harshness or boomy synth tail
 */
function triggerAsmrWoodTap(
  g: AudioGraph,
  startTime: number,
  opts: {
    cavityFreq?: number;
    grainFreq?: number;
    crispFreq?: number;
    thumpFreq?: number;
    gain?: number;
    decay?: number;
  } = {}
) {
  const { ctx, bus } = g;
  const {
    cavityFreq = 440,
    grainFreq = 1150,
    crispFreq = 2250,
    thumpFreq = 185,
    gain = 0.72,
    decay = 0.044,
  } = opts;

  // 1. Hollow walnut board cavity resonance (warm, dry, unmistakable wood)
  triggerWoodGrain(g, startTime, cavityFreq, 2.5, gain * 0.85, decay);

  // 2. Mid boxwood piece body knock
  triggerWoodGrain(g, startTime, grainFreq, 3.0, gain * 0.56, decay * 0.62);

  // 3. Soft felt-on-lacquer micro crispness (the ASMR tactile detail)
  triggerWoodGrain(g, startTime, crispFreq, 2.0, gain * 0.28, decay * 0.36);

  // 4. Subtle, tightly damped weighted felt-base thump (quiet & fast so it never sounds synthetic)
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'sine';
  const f0 = jitter(thumpFreq, 0.03);
  osc.frequency.setValueAtTime(f0, startTime);
  osc.frequency.exponentialRampToValueAtTime(f0 * 0.58, startTime + decay * 0.78);

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain * 0.36, startTime + 0.002);
  env.gain.exponentialRampToValueAtTime(0.0006, startTime + decay * 0.85);

  osc.connect(env);
  env.connect(bus);
  osc.start(startTime);
  osc.stop(startTime + decay + 0.01);
}

/**
 * Dry, crisp piece-on-piece hardwood flick (pre-landing snap for captures).
 */
function triggerDryWoodSnap(g: AudioGraph, startTime: number, gain = 0.68) {
  triggerWoodGrain(g, startTime, 1520, 3.8, gain * 0.72, 0.018);
  triggerWoodGrain(g, startTime, 2750, 2.6, gain * 0.38, 0.012);
}

/**
 * Whisper-soft warm wooden marimba harmonic breath (used sparingly for drill solved / brilliant).
 */
function triggerSoftWoodBreath(g: AudioGraph, startTime: number) {
  const { ctx, bus } = g;
  const notes = [587.33, 880]; // D5 -> A5 (open, warm, airy fifth)

  for (let i = 0; i < notes.length; i++) {
    const t = startTime + i * 0.042;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[i], t);

    const amp = 0.075 * Math.pow(0.8, i);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0006, t + 0.2);

    osc.connect(env);
    env.connect(bus);
    osc.start(t);
    osc.stop(t + 0.22);
  }
}

function scheduleSound(g: AudioGraph, kind: ChessSoundKind): void {
  const now = g.ctx.currentTime + 0.003;

  switch (kind) {
    case 'move':
      // Classic Chess.com ASMR: single, dry, silky wooden tock
      triggerAsmrWoodTap(g, now, {
        cavityFreq: 445,
        grainFreq: 1160,
        crispFreq: 2250,
        thumpFreq: 185,
        gain: 0.72,
        decay: 0.044,
      });
      break;

    case 'capture':
      // Crisp, dry wooden flick followed by slightly firmer, grounded walnut placement
      triggerDryWoodSnap(g, now, 0.7);
      triggerAsmrWoodTap(g, now + 0.018, {
        cavityFreq: 395,
        grainFreq: 1280,
        crispFreq: 2450,
        thumpFreq: 162,
        gain: 0.84,
        decay: 0.052,
      });
      break;

    case 'castle':
      // Smooth two-piece wooden glide: warm King, slightly crisper Rook
      triggerAsmrWoodTap(g, now, {
        cavityFreq: 410,
        grainFreq: 1050,
        crispFreq: 2050,
        thumpFreq: 170,
        gain: 0.68,
        decay: 0.044,
      });
      triggerAsmrWoodTap(g, now + 0.088, {
        cavityFreq: 495,
        grainFreq: 1320,
        crispFreq: 2400,
        thumpFreq: 200,
        gain: 0.66,
        decay: 0.04,
      });
      break;

    case 'check':
      // Crisp, taut acoustic wood knock + dry secondary boxwood tap (zero harsh bell/alarm)
      triggerAsmrWoodTap(g, now, {
        cavityFreq: 510,
        grainFreq: 1420,
        crispFreq: 2650,
        thumpFreq: 195,
        gain: 0.76,
        decay: 0.042,
      });
      triggerDryWoodSnap(g, now + 0.026, 0.52);
      break;

    case 'brilliant':
      // Clean wooden tap + whisper-soft warm acoustic breath (non-intrusive)
      triggerAsmrWoodTap(g, now, {
        cavityFreq: 475,
        grainFreq: 1240,
        crispFreq: 2350,
        thumpFreq: 192,
        gain: 0.72,
        decay: 0.044,
      });
      triggerSoftWoodBreath(g, now + 0.015);
      break;

    case 'blunder':
      // Soft, muted, slightly dull felt-heavy wood tap (calm, non-intrusive)
      triggerAsmrWoodTap(g, now, {
        cavityFreq: 315,
        grainFreq: 760,
        crispFreq: 1450,
        thumpFreq: 142,
        gain: 0.62,
        decay: 0.056,
      });
      break;
  }
}

/**
 * Quiet, dry, Chess.com-style ASMR wooden chess sound engine (Web Audio API).
 * Auto-resumes suspended AudioContexts (iOS Safari / mobile Chrome) before playback.
 */
export function playChessSound(kind: ChessSoundKind): void {
  const g = getAudioGraph();
  if (!g) return;

  if (g.ctx.state === 'suspended') {
    void g.ctx
      .resume()
      .then(() => scheduleSound(g, kind))
      .catch(() => {
        // Ignore autoplay rejections before first user gesture
      });
    return;
  }

  scheduleSound(g, kind);
}
