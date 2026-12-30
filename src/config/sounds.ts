export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'blunder'
  | 'brilliant';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

/**
 * Reusable subtle pink-ish noise buffer for organic wood/felt contact transients.
 */
function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.12);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Simple Paul Kellet pink-noise approximation for warmer wooden texture
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
  }
  noiseBuffer = buffer;
  return buffer;
}

function jitter(base: number, pct = 0.045): number {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

/**
 * Core ASMR wooden Staunton piece placement ("thock"):
 * - Filtered felt/grain contact burst
 * - Deep walnut board cavity resonance
 * - Short wooden knock harmonic
 */
function triggerWoodThock(
  ctx: AudioContext,
  startTime: number,
  opts: {
    bodyFreq?: number;
    knockFreq?: number;
    clickFreq?: number;
    gain?: number;
    decay?: number;
  } = {}
) {
  const {
    bodyFreq = 132,
    knockFreq = 340,
    clickFreq = 1350,
    gain = 0.32,
    decay = 0.075,
  } = opts;

  const master = ctx.createGain();
  master.gain.setValueAtTime(gain, startTime);
  master.connect(ctx.destination);

  // 1. Warm board cavity thump (weighted piece landing on walnut)
  const bodyOsc = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  const bodyFilter = ctx.createBiquadFilter();
  bodyOsc.type = 'sine';
  const f0 = jitter(bodyFreq, 0.04);
  bodyOsc.frequency.setValueAtTime(f0 * 1.45, startTime);
  bodyOsc.frequency.exponentialRampToValueAtTime(f0 * 0.62, startTime + decay * 0.85);

  bodyFilter.type = 'lowpass';
  bodyFilter.frequency.setValueAtTime(420, startTime);

  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(0.85, startTime + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0008, startTime + decay);

  bodyOsc.connect(bodyFilter);
  bodyFilter.connect(bodyGain);
  bodyGain.connect(master);
  bodyOsc.start(startTime);
  bodyOsc.stop(startTime + decay + 0.015);

  // 2. Woody hollow knock overtone
  const knockOsc = ctx.createOscillator();
  const knockGain = ctx.createGain();
  knockOsc.type = 'triangle';
  const k0 = jitter(knockFreq, 0.05);
  knockOsc.frequency.setValueAtTime(k0 * 1.2, startTime);
  knockOsc.frequency.exponentialRampToValueAtTime(k0 * 0.72, startTime + 0.028);

  knockGain.gain.setValueAtTime(0.0001, startTime);
  knockGain.gain.linearRampToValueAtTime(0.32, startTime + 0.002);
  knockGain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.038);

  knockOsc.connect(knockGain);
  knockGain.connect(master);
  knockOsc.start(startTime);
  knockOsc.stop(startTime + 0.045);

  // 3. Crisp felt/varnish contact transient (bandpass noise)
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(jitter(clickFreq, 0.06), startTime);
  bp.Q.setValueAtTime(1.9, startTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, startTime);
  noiseGain.gain.linearRampToValueAtTime(0.55, startTime + 0.0015);
  noiseGain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.022);

  noise.connect(bp);
  bp.connect(noiseGain);
  noiseGain.connect(master);
  noise.start(startTime);
  noise.stop(startTime + 0.03);
}

/**
 * Crisp wood-on-wood piece clack (the captured piece being lifted/struck).
 */
function triggerWoodClack(ctx: AudioContext, startTime: number, gain = 0.24) {
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(jitter(2150, 0.06), startTime);
  bp.Q.setValueAtTime(3.2, startTime);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, startTime);
  nGain.gain.linearRampToValueAtTime(gain, startTime + 0.001);
  nGain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.016);

  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(startTime);
  noise.stop(startTime + 0.022);

  // Resonant hardwood ping
  const osc = ctx.createOscillator();
  const oGain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(jitter(780, 0.05), startTime);
  osc.frequency.exponentialRampToValueAtTime(520, startTime + 0.02);
  oGain.gain.setValueAtTime(0.0001, startTime);
  oGain.gain.linearRampToValueAtTime(gain * 0.55, startTime + 0.0015);
  oGain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.024);
  osc.connect(oGain);
  oGain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + 0.028);
}

/**
 * Warm marimba-like wooden chime overtone (used subtly on check / brilliant moves).
 */
function triggerWarmChime(
  ctx: AudioContext,
  startTime: number,
  freqs: number[],
  gain = 0.065,
  decay = 0.24
) {
  for (let i = 0; i < freqs.length; i++) {
    const t = startTime + i * 0.032;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqs[i], t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain / (i + 1), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0006, t + decay);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + decay + 0.02);
  }
}

/**
 * Tactile wooden ASMR chess sound synthesizer (Web Audio API, zero external assets).
 */
export function playChessSound(kind: ChessSoundKind): void {
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime + 0.004;

  switch (kind) {
    case 'move':
      // Velvety weighted piece landing on solid wood
      triggerWoodThock(ctx, now, {
        bodyFreq: 132,
        knockFreq: 335,
        clickFreq: 1320,
        gain: 0.34,
        decay: 0.078,
      });
      break;

    case 'capture':
      // Crisp hardwood clack followed immediately by a firm heavy placement thock
      triggerWoodClack(ctx, now, 0.28);
      triggerWoodThock(ctx, now + 0.022, {
        bodyFreq: 118,
        knockFreq: 390,
        clickFreq: 1650,
        gain: 0.42,
        decay: 0.09,
      });
      break;

    case 'castle':
      // Two distinct wooden thocks: heavier King, then slightly lighter Rook
      triggerWoodThock(ctx, now, {
        bodyFreq: 122,
        knockFreq: 310,
        clickFreq: 1250,
        gain: 0.34,
        decay: 0.08,
      });
      triggerWoodThock(ctx, now + 0.078, {
        bodyFreq: 146,
        knockFreq: 375,
        clickFreq: 1480,
        gain: 0.3,
        decay: 0.07,
      });
      break;

    case 'check':
      // Firm piece placement + subtle warm marimba tension overtone
      triggerWoodThock(ctx, now, {
        bodyFreq: 128,
        knockFreq: 380,
        clickFreq: 1550,
        gain: 0.36,
        decay: 0.085,
      });
      triggerWarmChime(ctx, now + 0.012, [659.25, 987.77], 0.06, 0.22);
      break;

    case 'brilliant':
      // Crisp placement + gentle rewarding wooden harmonic shimmer
      triggerWoodThock(ctx, now, {
        bodyFreq: 138,
        knockFreq: 360,
        clickFreq: 1450,
        gain: 0.35,
        decay: 0.08,
      });
      triggerWarmChime(ctx, now + 0.018, [523.25, 659.25, 783.99], 0.065, 0.28);
      break;

    case 'blunder':
      // Deeper muted hollow knock — tactile and calm, never harsh
      triggerWoodThock(ctx, now, {
        bodyFreq: 96,
        knockFreq: 220,
        clickFreq: 780,
        gain: 0.34,
        decay: 0.11,
      });
      break;
  }
}
