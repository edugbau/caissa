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
 * Soft analog saturation curve (gentle tanh warmth) that adds rich wooden
 * harmonic density and boosts perceived loudness on mobile/laptop speakers
 * without ever harsh-clipping.
 */
function createWarmSaturationCurve(drive = 1.65): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

/**
 * Reusable organic pink-brown noise buffer for realistic felt/wood grain transients.
 */
function createWoodNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.14);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.996 * b0 + white * 0.035;
    b1 = 0.982 * b1 + white * 0.042;
    b2 = 0.945 * b2 + white * 0.058;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.24) * 1.45));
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

    // Master studio bus: warm wood EQ -> soft saturation -> crisp limiter/compressor
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1.0, ctx.currentTime);

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.setValueAtTime(320, ctx.currentTime);
    warmth.Q.setValueAtTime(0.9, ctx.currentTime);
    warmth.gain.setValueAtTime(3.5, ctx.currentTime);

    const presence = ctx.createBiquadFilter();
    presence.type = 'highshelf';
    presence.frequency.setValueAtTime(1900, ctx.currentTime);
    presence.gain.setValueAtTime(2.5, ctx.currentTime);

    const shaper = ctx.createWaveShaper();
    shaper.curve = createWarmSaturationCurve(1.65);
    shaper.oversample = '2x';

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(4, ctx.currentTime);
    compressor.attack.setValueAtTime(0.002, ctx.currentTime);
    compressor.release.setValueAtTime(0.075, ctx.currentTime);

    const output = ctx.createGain();
    output.gain.setValueAtTime(0.95, ctx.currentTime);

    bus.connect(warmth);
    warmth.connect(presence);
    presence.connect(shaper);
    shaper.connect(compressor);
    compressor.connect(output);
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

function jitter(base: number, pct = 0.038): number {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

/**
 * Physical modal wood resonator: excites a short tuned hardwood mode
 * (used for weighted Staunton pieces landing on a solid walnut tournament board).
 */
function triggerWoodResonator(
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
  bp.frequency.setValueAtTime(jitter(freq, 0.04), startTime);
  bp.Q.setValueAtTime(q, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain, startTime + 0.0014);
  env.gain.exponentialRampToValueAtTime(0.0008, startTime + decay);

  src.connect(bp);
  bp.connect(env);
  env.connect(bus);
  src.start(startTime);
  src.stop(startTime + decay + 0.015);
}

/**
 * Studio-miked weighted wooden Staunton placement ("THOCK"):
 * - Subtle edge-touch micro-click at t=0ms
 * - Full weighted felt-base landing at t=+8ms (chunky 220-480 Hz speaker punch
 *   + deep 95-175 Hz walnut cavity resonance + crisp wood-grain snap)
 */
function triggerTournamentThock(
  g: AudioGraph,
  startTime: number,
  opts: {
    bodyFreq?: number;
    subFreq?: number;
    woodModeA?: number;
    woodModeB?: number;
    gain?: number;
    decay?: number;
    edgeTap?: boolean;
  } = {}
) {
  const { ctx, bus } = g;
  const {
    bodyFreq = 265,
    subFreq = 132,
    woodModeA = 960,
    woodModeB = 2350,
    gain = 0.88,
    decay = 0.088,
    edgeTap = true,
  } = opts;

  const groupGain = ctx.createGain();
  groupGain.gain.setValueAtTime(gain, startTime);
  groupGain.connect(bus);

  // 0. Micro initial rim touch (realistic weighted-piece double settle!)
  if (edgeTap) {
    triggerWoodResonator(g, startTime, woodModeB * 1.15, 3.6, gain * 0.28, 0.014);
  }

  const hit = edgeTap ? startTime + 0.008 : startTime;

  // 1. Mid-low resonant walnut knock (cuts cleanly through phone & laptop speakers!)
  const bodyOsc = ctx.createOscillator();
  const bodyEnv = ctx.createGain();
  bodyOsc.type = 'triangle';
  const b0 = jitter(bodyFreq, 0.04);
  bodyOsc.frequency.setValueAtTime(b0 * 1.38, hit);
  bodyOsc.frequency.exponentialRampToValueAtTime(b0 * 0.58, hit + 0.042);

  bodyEnv.gain.setValueAtTime(0.0001, hit);
  bodyEnv.gain.linearRampToValueAtTime(0.95, hit + 0.0022);
  bodyEnv.gain.exponentialRampToValueAtTime(0.0008, hit + decay * 0.72);

  bodyOsc.connect(bodyEnv);
  bodyEnv.connect(groupGain);
  bodyOsc.start(hit);
  bodyOsc.stop(hit + decay);

  // 2. Deep weighted board-box sub thump (felt on headphones & desktop speakers)
  const subOsc = ctx.createOscillator();
  const subEnv = ctx.createGain();
  subOsc.type = 'sine';
  const s0 = jitter(subFreq, 0.035);
  subOsc.frequency.setValueAtTime(s0 * 1.4, hit);
  subOsc.frequency.exponentialRampToValueAtTime(s0 * 0.56, hit + decay * 0.85);

  subEnv.gain.setValueAtTime(0.0001, hit);
  subEnv.gain.linearRampToValueAtTime(0.88, hit + 0.003);
  subEnv.gain.exponentialRampToValueAtTime(0.0008, hit + decay);

  subOsc.connect(subEnv);
  subEnv.connect(groupGain);
  subOsc.start(hit);
  subOsc.stop(hit + decay + 0.015);

  // 3. Dual modal wood cavity & crisp varnish contact transients
  triggerWoodResonator(g, hit, woodModeA, 2.8, gain * 0.75, 0.032);
  triggerWoodResonator(g, hit, woodModeB, 2.2, gain * 0.55, 0.02);
}

/**
 * Sharp, woody hardwood piece-on-piece CLACK (capture impact before landing).
 */
function triggerHardwoodClack(g: AudioGraph, startTime: number, gain = 0.85) {
  const { ctx, bus } = g;

  // Dual bright hardwood modal resonances
  triggerWoodResonator(g, startTime, 1680, 4.2, gain * 0.9, 0.024);
  triggerWoodResonator(g, startTime, 3250, 3.0, gain * 0.65, 0.016);

  // Crisp hollow boxwood knock tone
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(jitter(920, 0.05), startTime);
  osc.frequency.exponentialRampToValueAtTime(430, startTime + 0.022);

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain * 0.55, startTime + 0.0012);
  env.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.028);

  osc.connect(env);
  env.connect(bus);
  osc.start(startTime);
  osc.stop(startTime + 0.034);
}

/**
 * Crisp bell-marimba harmonic accent for check & brilliant moves.
 */
function triggerTactileChime(
  g: AudioGraph,
  startTime: number,
  freqs: number[],
  opts: { gain?: number; step?: number; decay?: number; harmonicBoost?: number } = {}
) {
  const { ctx, bus } = g;
  const { gain = 0.24, step = 0.036, decay = 0.34, harmonicBoost = 0.28 } = opts;

  for (let i = 0; i < freqs.length; i++) {
    const t = startTime + i * step;
    const f = freqs[i];

    // Fundamental warm tone
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);

    const amp = gain * Math.pow(0.86, i);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0006, t + decay);

    osc.connect(env);
    env.connect(bus);
    osc.start(t);
    osc.stop(t + decay + 0.02);

    // Subtle crisp overtone shimmer (2x harmonic, fast decay)
    const over = ctx.createOscillator();
    const oEnv = ctx.createGain();
    over.type = 'triangle';
    over.frequency.setValueAtTime(f * 2, t);

    oEnv.gain.setValueAtTime(0.0001, t);
    oEnv.gain.linearRampToValueAtTime(amp * harmonicBoost, t + 0.003);
    oEnv.gain.exponentialRampToValueAtTime(0.0006, t + decay * 0.42);

    over.connect(oEnv);
    oEnv.connect(bus);
    over.start(t);
    over.stop(t + decay * 0.48);
  }
}

function scheduleSound(g: AudioGraph, kind: ChessSoundKind): void {
  const now = g.ctx.currentTime + 0.004;

  switch (kind) {
    case 'move':
      // Rich, weighty, ultra-clean tournament wooden Staunton THOCK
      triggerTournamentThock(g, now, {
        bodyFreq: 268,
        subFreq: 134,
        woodModeA: 960,
        woodModeB: 2350,
        gain: 0.9,
        decay: 0.088,
        edgeTap: true,
      });
      break;

    case 'capture':
      // Crisp hardwood piece-on-piece CLACK followed by authoritative weighted slam
      triggerHardwoodClack(g, now, 0.92);
      triggerTournamentThock(g, now + 0.026, {
        bodyFreq: 235,
        subFreq: 112,
        woodModeA: 1120,
        woodModeB: 2650,
        gain: 1.05,
        decay: 0.1,
        edgeTap: false,
      });
      break;

    case 'castle':
      // Unmistakable two-beat tournament castling cadence: heavy King, snappy Rook
      triggerTournamentThock(g, now, {
        bodyFreq: 245,
        subFreq: 120,
        woodModeA: 880,
        woodModeB: 2100,
        gain: 0.9,
        decay: 0.085,
        edgeTap: true,
      });
      triggerTournamentThock(g, now + 0.092, {
        bodyFreq: 305,
        subFreq: 152,
        woodModeA: 1180,
        woodModeB: 2600,
        gain: 0.85,
        decay: 0.078,
        edgeTap: false,
      });
      break;

    case 'check':
      // Firm piece strike + crisp taut two-note tension ping
      triggerTournamentThock(g, now, {
        bodyFreq: 285,
        subFreq: 138,
        woodModeA: 1150,
        woodModeB: 2700,
        gain: 0.95,
        decay: 0.09,
        edgeTap: true,
      });
      triggerTactileChime(g, now + 0.014, [659.25, 987.77], {
        gain: 0.22,
        step: 0.032,
        decay: 0.28,
        harmonicBoost: 0.32,
      });
      break;

    case 'brilliant':
      // Crisp placement + shimmering ascending major-9th celesta/marimba reward
      triggerTournamentThock(g, now, {
        bodyFreq: 290,
        subFreq: 144,
        woodModeA: 1080,
        woodModeB: 2550,
        gain: 0.92,
        decay: 0.085,
        edgeTap: true,
      });
      triggerTactileChime(g, now + 0.016, [523.25, 659.25, 783.99, 987.77, 1174.66], {
        gain: 0.24,
        step: 0.034,
        decay: 0.4,
        harmonicBoost: 0.35,
      });
      break;

    case 'blunder':
      // Heavy hollow low-wood thud + subtle muted descending knock
      triggerTournamentThock(g, now, {
        bodyFreq: 195,
        subFreq: 96,
        woodModeA: 640,
        woodModeB: 1420,
        gain: 0.92,
        decay: 0.115,
        edgeTap: false,
      });
      triggerTournamentThock(g, now + 0.055, {
        bodyFreq: 158,
        subFreq: 82,
        woodModeA: 520,
        woodModeB: 1120,
        gain: 0.65,
        decay: 0.125,
        edgeTap: false,
      });
      break;
  }
}

/**
 * Tactile tournament-wood ASMR chess sound engine (Web Audio API, zero external files).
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
