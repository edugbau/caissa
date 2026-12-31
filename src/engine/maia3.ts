import { normalizeFenForCache } from './evalCache';
import {
  decodeMaiaValue,
  encodeFenToMaia3Tokens,
  MAIA3_NUM_CHANNELS,
  MAIA3_NUM_SQUARES,
  softmaxLegalMoves,
  type MaiaPrediction,
} from './maia3Codec';

/**
 * Lazy-loaded Maia-3 (5M FP16, ~10.8 MB, AGPL-3.0) browser ONNX inference engine.
 * - Zero bytes downloaded until the user opts in or runs a Maia-assisted batch scan.
 * - Pinned to an immutable Hugging Face revision and cached permanently in Cache API.
 * - Uses `onnxruntime-web/wasm` (single-threaded SIMD WASM: zero `new Function`,
 *   100% strict-CSP compatible, no COOP/COEP headers needed, Vite-managed single WASM asset).
 * - Uses `graphOptimizationLevel: 'basic'` per upstream bqrio/maia3-onnx spec.
 */

export const MAIA3_MODEL_REVISION = '923df9a2e9396b54a09b168bb858ebbd5e5b76bc';
export const MAIA3_MODEL_URL = `https://huggingface.co/bqrio/maia3-onnx/resolve/${MAIA3_MODEL_REVISION}/maia3-5m.fp16.onnx`;
export const MAIA3_CACHE_NAME = 'caissa-maia3-model-v1';

export type Maia3StatusKind = 'idle' | 'downloading' | 'initializing' | 'ready' | 'error';

export interface Maia3Status {
  status: Maia3StatusKind;
  progress: number; // 0..100 during model download
  backend: 'wasm' | null;
  error: string | null;
  cachedLocally: boolean;
}

type StatusListener = (status: Maia3Status) => void;

let currentStatus: Maia3Status = {
  status: 'idle',
  progress: 0,
  backend: null,
  error: null,
  cachedLocally: false,
};

const listeners = new Set<StatusListener>();

function emitStatus(patch: Partial<Maia3Status>): void {
  currentStatus = { ...currentStatus, ...patch };
  for (const fn of listeners) {
    try {
      fn(currentStatus);
    } catch {
      // ignore listener errors
    }
  }
}

export function getMaia3Status(): Maia3Status {
  return currentStatus;
}

export function subscribeMaia3Status(listener: StatusListener): () => void {
  listeners.add(listener);
  listener(currentStatus);
  return () => {
    listeners.delete(listener);
  };
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/** Check whether the 10.8 MB Maia-3 ONNX file is already cached in browser storage. */
export async function isMaia3CachedLocally(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(MAIA3_CACHE_NAME);
    const match = await cache.match(MAIA3_MODEL_URL);
    const hit = Boolean(match);
    if (hit !== currentStatus.cachedLocally) {
      emitStatus({ cachedLocally: hit });
    }
    return hit;
  } catch {
    return false;
  }
}

type OrtModule = typeof import('onnxruntime-web/wasm');
type OrtSession = import('onnxruntime-web/wasm').InferenceSession;

let ortModule: OrtModule | null = null;
let activeSession: OrtSession | null = null;
let initPromise: Promise<OrtSession> | null = null;
let initAbortController: AbortController | null = null;
let sessionGeneration = 0;
let inferenceChain: Promise<unknown> = Promise.resolve();

const MAX_PRED_CACHE = 2000;
const predictionCache = new Map<string, MaiaPrediction>();

function makePredictionKey(fen: string, eloSelf: number, eloOppo: number): string {
  const selfBucket = Math.round(Math.max(600, Math.min(2600, eloSelf)) / 50) * 50;
  const oppoBucket = Math.round(Math.max(600, Math.min(2600, eloOppo)) / 50) * 50;
  return `${normalizeFenForCache(fen)}|${selfBucket}|${oppoBucket}`;
}

/**
 * Safely abort any in-flight download, wait for active inference to finish,
 * release the ONNX session, and delete the cached model from Cache API.
 */
export async function clearMaia3Cache(): Promise<void> {
  sessionGeneration += 1;
  initAbortController?.abort();
  initAbortController = null;
  initPromise = null;
  predictionCache.clear();

  // Wait for any in-flight session.run() to finish before releasing WASM buffers
  await inferenceChain.catch(() => {});

  const sessionToRelease = activeSession;
  activeSession = null;
  if (sessionToRelease) {
    try {
      await sessionToRelease.release();
    } catch {
      // ignore
    }
  }

  predictionCache.clear();

  if (typeof caches !== 'undefined') {
    try {
      await caches.delete(MAIA3_CACHE_NAME);
    } catch {
      // ignore
    }
  }

  emitStatus({
    status: 'idle',
    progress: 0,
    backend: null,
    error: null,
    cachedLocally: false,
  });
}

async function fetchModelBytesWithCache(
  gen: number,
  sharedSignal: AbortSignal
): Promise<Uint8Array> {
  // 1. Try Cache API first
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MAIA3_CACHE_NAME);
      const cached = await cache.match(MAIA3_MODEL_URL);
      if (cached) {
        if (gen !== sessionGeneration || sharedSignal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        emitStatus({ status: 'initializing', progress: 100, cachedLocally: true, error: null });
        const buf = await cached.arrayBuffer();
        return new Uint8Array(buf);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fall through to network fetch
    }
  }

  // 2. Stream download from pinned Hugging Face revision with progress updates
  emitStatus({ status: 'downloading', progress: 0, error: null });
  const res = await fetch(MAIA3_MODEL_URL, { signal: sharedSignal });
  if (!res.ok) {
    throw new Error(`Failed to download Maia-3 model (HTTP ${res.status})`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  let bytes: Uint8Array;

  if (res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    try {
      while (true) {
        if (gen !== sessionGeneration || sharedSignal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (contentLength > 0 && gen === sessionGeneration) {
            emitStatus({
              status: 'downloading',
              progress: Math.min(99, Math.round((received / contentLength) * 100)),
            });
          }
        }
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      reader.releaseLock();
    }

    bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    bytes = new Uint8Array(await res.arrayBuffer());
  }

  if (gen !== sessionGeneration || sharedSignal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  // Persist to Cache API for instant offline reloads (only if still current generation)
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MAIA3_CACHE_NAME);
      if (gen === sessionGeneration && !sharedSignal.aborted) {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        await cache.put(
          MAIA3_MODEL_URL,
          new Response(copy.buffer, {
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Length': String(copy.byteLength),
            },
          })
        );
        if (gen === sessionGeneration) {
          emitStatus({ cachedLocally: true });
        }
      }
    } catch {
      // Storage quota / private mode — still usable in memory for this session
    }
  }

  return bytes;
}

/**
 * Lazily download (or load from Cache API) and initialize the Maia-3 ONNX session.
 * The shared download is decoupled from individual caller AbortSignals so navigating
 * between moves never restarts the 10.8 MB download.
 */
export function ensureMaia3Ready(callerSignal?: AbortSignal): Promise<OrtSession> {
  if (callerSignal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  if (activeSession) return Promise.resolve(activeSession);
  if (initPromise) return raceWithAbort(initPromise, callerSignal);

  const gen = sessionGeneration;
  const controller = new AbortController();
  initAbortController = controller;

  let task!: Promise<OrtSession>;
  task = (async () => {
    try {
      const bytes = await fetchModelBytesWithCache(gen, controller.signal);
      if (gen !== sessionGeneration || controller.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      emitStatus({ status: 'initializing', progress: 100, error: null });

      if (!ortModule) {
        const [ort, wasmUrlMod] = await Promise.all([
          import('onnxruntime-web/wasm'),
          // @ts-expect-error Vite ?url asset query for self-hosted ORT WASM binary
          import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url') as Promise<{ default: string }>,
        ]);
        ort.env.wasm.wasmPaths = { wasm: wasmUrlMod.default };
        ort.env.wasm.numThreads = 1;
        ortModule = ort;
      }

      if (gen !== sessionGeneration || controller.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const session = await ortModule.InferenceSession.create(bytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'basic',
      });

      // If clearMaia3Cache() raced while session was initializing, dispose immediately
      if (gen !== sessionGeneration || controller.signal.aborted) {
        await session.release().catch(() => {});
        throw new DOMException('Aborted', 'AbortError');
      }

      activeSession = session;
      emitStatus({ status: 'ready', progress: 100, backend: 'wasm', error: null });
      return session;
    } catch (err) {
      // Clear initPromise synchronously before rethrowing so the next caller never gets a dead promise
      if (initPromise === task) initPromise = null;
      if (initAbortController === controller) initAbortController = null;
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      if (gen === sessionGeneration) {
        emitStatus({
          status: aborted ? 'idle' : 'error',
          error: aborted ? null : err instanceof Error ? err.message : 'Maia-3 initialization failed',
        });
      }
      throw err;
    }
  })();

  initPromise = task;
  return raceWithAbort(task, callerSignal);
}

/**
 * Predict human move probabilities & WDL value for a single FEN at target ELO.
 * Serialized cleanly on the ONNX session and cached in memory by normalized FEN + ELO pair.
 */
export async function predictMaia3Position(
  fen: string,
  eloSelf: number,
  eloOppo: number = eloSelf,
  signal?: AbortSignal
): Promise<MaiaPrediction> {
  const clampedSelf = Math.max(600, Math.min(2600, Math.round(eloSelf)));
  const clampedOppo = Math.max(600, Math.min(2600, Math.round(eloOppo)));
  const cacheKey = makePredictionKey(fen, clampedSelf, clampedOppo);
  const cached = predictionCache.get(cacheKey);
  if (cached) return cached;

  const gen = sessionGeneration;
  const session = await ensureMaia3Ready(signal);
  if (signal?.aborted || gen !== sessionGeneration) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const runTask = inferenceChain.then(async (): Promise<MaiaPrediction> => {
    if (signal?.aborted || gen !== sessionGeneration || activeSession !== session) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const ort = ortModule!;
    const encoded = encodeFenToMaia3Tokens(fen);

    const tokensTensor = new ort.Tensor('float32', encoded.tokens, [
      1,
      MAIA3_NUM_SQUARES,
      MAIA3_NUM_CHANNELS,
    ]);
    const eloSelfTensor = new ort.Tensor('float32', new Float32Array([clampedSelf]), [1]);
    const eloOppoTensor = new ort.Tensor('float32', new Float32Array([clampedOppo]), [1]);
    let outputs: Record<string, import('onnxruntime-web/wasm').Tensor> | null = null;

    try {
      outputs = await session.run({
        tokens: tokensTensor,
        elo_self: eloSelfTensor,
        elo_oppo: eloOppoTensor,
      });

      const moveOut = outputs.logits_move ?? Object.values(outputs)[0];
      const valueOut = outputs.logits_value ?? Object.values(outputs)[1];

      const logitsMove = moveOut.data as Float32Array;
      const logitsValue = valueOut.data as Float32Array;

      const moves = softmaxLegalMoves(logitsMove, encoded.legalMoves);
      const probByUci: Record<string, number> = {};
      for (const m of moves) {
        probByUci[m.uci] = m.prob;
      }
      const value = decodeMaiaValue(logitsValue);

      const prediction: MaiaPrediction = {
        fen,
        elo: clampedSelf,
        side: encoded.side,
        moves,
        probByUci,
        value,
      };

      if (gen === sessionGeneration) {
        if (predictionCache.size >= MAX_PRED_CACHE) {
          const oldest = predictionCache.keys().next().value;
          if (oldest !== undefined) predictionCache.delete(oldest);
        }
        predictionCache.set(cacheKey, prediction);
      }

      return prediction;
    } finally {
      if (outputs) {
        for (const tensor of Object.values(outputs)) {
          if (typeof (tensor as { dispose?: () => void }).dispose === 'function') {
            (tensor as { dispose: () => void }).dispose();
          }
        }
      }
      if (typeof (tokensTensor as { dispose?: () => void }).dispose === 'function') {
        (tokensTensor as { dispose: () => void }).dispose();
      }
      if (typeof (eloSelfTensor as { dispose?: () => void }).dispose === 'function') {
        (eloSelfTensor as { dispose: () => void }).dispose();
      }
      if (typeof (eloOppoTensor as { dispose?: () => void }).dispose === 'function') {
        (eloOppoTensor as { dispose: () => void }).dispose();
      }
    }
  });

  // Never poison the queue if one call fails or aborts
  inferenceChain = runTask.catch(() => {});
  return runTask;
}
