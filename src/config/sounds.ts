import lispMoveUrl from '../assets/sounds/lisp/move.mp3';
import lispCaptureUrl from '../assets/sounds/lisp/capture.mp3';
import lispCheckUrl from '../assets/sounds/lisp/check.mp3';
import lispConfirmationUrl from '../assets/sounds/lisp/confirmation.mp3';
import lispErrorUrl from '../assets/sounds/lisp/error.mp3';

import pianoMoveUrl from '../assets/sounds/piano/move.mp3';
import pianoCaptureUrl from '../assets/sounds/piano/capture.mp3';
import pianoCheckUrl from '../assets/sounds/piano/check.mp3';

import sfxMoveUrl from '../assets/sounds/sfx/move.mp3';
import sfxCaptureUrl from '../assets/sounds/sfx/capture.mp3';
import sfxCheckUrl from '../assets/sounds/sfx/check.mp3';

import woodMoveUrl from '../assets/sounds/wood/move.mp3';
import woodCaptureUrl from '../assets/sounds/wood/capture.mp3';
import woodCheckUrl from '../assets/sounds/wood/check.mp3';

export type SoundPackId = 'lisp' | 'piano' | 'sfx' | 'wood';

export const SOUND_PACK_ORDER: SoundPackId[] = ['lisp', 'piano', 'sfx', 'wood'];

export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'blunder'
  | 'brilliant';

type SampleKey = 'move' | 'capture' | 'check' | 'confirmation' | 'error';

const PACK_URLS: Record<SoundPackId, Record<SampleKey, string>> = {
  lisp: {
    move: lispMoveUrl,
    capture: lispCaptureUrl,
    check: lispCheckUrl,
    confirmation: lispConfirmationUrl,
    error: lispErrorUrl,
  },
  piano: {
    move: pianoMoveUrl,
    capture: pianoCaptureUrl,
    check: pianoCheckUrl,
    confirmation: lispConfirmationUrl,
    error: lispErrorUrl,
  },
  sfx: {
    move: sfxMoveUrl,
    capture: sfxCaptureUrl,
    check: sfxCheckUrl,
    confirmation: lispConfirmationUrl,
    error: lispErrorUrl,
  },
  wood: {
    move: woodMoveUrl,
    capture: woodCaptureUrl,
    check: woodCheckUrl,
    confirmation: lispConfirmationUrl,
    error: lispErrorUrl,
  },
};

export const DEFAULT_SOUND_VOLUME = 50;
export const DEFAULT_SOUND_PACK: SoundPackId = 'lisp';

let masterVolume = DEFAULT_SOUND_VOLUME / 100;
let activePack: SoundPackId = DEFAULT_SOUND_PACK;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
const decodedByUrl = new Map<string, AudioBuffer>();
const rawByUrl = new Map<string, ArrayBuffer>();
const preloadedPacks = new Set<SoundPackId>();
let unlockListenersAttached = false;

/**
 * Set master chess sound volume (0..100 percentage).
 */
export function setChessSoundVolume(percent: number): void {
  const clamped = Number.isFinite(percent)
    ? Math.max(0, Math.min(100, percent))
    : DEFAULT_SOUND_VOLUME;
  masterVolume = clamped / 100;
  if (audioCtx && masterGain) {
    masterGain.gain.setValueAtTime(masterVolume, audioCtx.currentTime);
  }
}

/**
 * Switch the active open-source chess sound pack and eagerly preload its samples.
 */
export function setChessSoundPack(pack: SoundPackId): void {
  activePack = pack in PACK_URLS ? pack : DEFAULT_SOUND_PACK;
  preloadPack(activePack);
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

async function decodeUrl(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  const cached = decodedByUrl.get(url);
  if (cached) return cached;
  try {
    let raw = rawByUrl.get(url);
    if (!raw) {
      const res = await fetch(url);
      if (!res.ok) return null;
      raw = await res.arrayBuffer();
      rawByUrl.set(url, raw);
    }
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    decodedByUrl.set(url, decoded);
    return decoded;
  } catch {
    return null;
  }
}

function preloadPack(pack: SoundPackId): void {
  if (preloadedPacks.has(pack) || typeof window === 'undefined') return;
  const ctx = getAudioContext();
  if (!ctx) return;
  preloadedPacks.add(pack);
  const urls = PACK_URLS[pack];
  for (const key of Object.keys(urls) as SampleKey[]) {
    void decodeUrl(ctx, urls[key]);
  }
}

function attachUnlockListeners(): void {
  if (unlockListenersAttached || typeof window === 'undefined') return;
  unlockListenersAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    preloadPack(activePack);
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

function playHtmlFallback(url: string, volume = 1): void {
  if (typeof Audio === 'undefined' || masterVolume <= 0) return;
  try {
    const el = new Audio(url);
    el.volume = Math.max(0, Math.min(1, volume * masterVolume));
    void el.play().catch(() => {
      // Ignore autoplay blocks prior to user gesture
    });
  } catch {
    // Ignore environments without HTMLAudioElement
  }
}

function scheduleSound(ctx: AudioContext, kind: ChessSoundKind, pack: SoundPackId): void {
  const urls = PACK_URLS[pack];
  const playOrLoad = (key: SampleKey, opts: { delay?: number; gain?: number } = {}) => {
    const url = urls[key];
    const existing = decodedByUrl.get(url);
    if (existing) {
      playBuffer(ctx, existing, opts);
      return;
    }
    void decodeUrl(ctx, url);
    if (!opts.delay) {
      playHtmlFallback(url, opts.gain ?? 1);
    } else {
      window.setTimeout(
        () => playHtmlFallback(url, opts.gain ?? 1),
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
 * Open-source multi-pack chess sound engine (Lichess Lisp, Piano, Classic SFX, and CC0 Wood).
 * Lazily preloads only the active pack into Web Audio AudioBuffers with HTMLAudio fallback.
 */
export function playChessSound(kind: ChessSoundKind, packOverride?: SoundPackId): void {
  if (masterVolume <= 0) return;
  const pack = packOverride && packOverride in PACK_URLS ? packOverride : activePack;
  const ctx = getAudioContext();
  preloadPack(pack);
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
    playHtmlFallback(PACK_URLS[pack][key]);
    return;
  }

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => scheduleSound(ctx, kind, pack))
      .catch(() => {
        playHtmlFallback(PACK_URLS[pack][kind === 'capture' ? 'capture' : 'move']);
      });
    return;
  }

  scheduleSound(ctx, kind, pack);
}
