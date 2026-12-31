import { Chess } from 'chess.js';
import type { EngineLine, Score } from '../types/chess';

/**
 * Convert an array of UCI moves (e.g. ["e2e4", "e7e5"]) into SAN notation
 * starting from the given FEN.
 */
export function uciPvToSan(fen: string, pvUci: string[], maxPlies = 10): string[] {
  const chess = new Chess(fen);
  const sanMoves: string[] = [];
  for (const uci of pvUci.slice(0, maxPlies)) {
    if (uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const move = chess.move({ from, to, promotion });
      if (!move) break;
      sanMoves.push(move.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

/**
 * Format a PV (SAN array) with standard move numbering starting from a FEN.
 * Example: ["Nf6", "d4", "d5"] with Black to move on move 3 -> "3...Nf6 4.d4 d5"
 */
export function formatPvWithNumbers(fen: string, pvSan: string[], maxPlies = 8): string {
  if (pvSan.length === 0) return '';
  const parts = fen.split(' ');
  let sideToMove: 'w' | 'b' = parts[1] === 'b' ? 'b' : 'w';
  let moveNum = parseInt(parts[5] || '1', 10) || 1;

  const tokens: string[] = [];
  const slice = pvSan.slice(0, maxPlies);
  for (let i = 0; i < slice.length; i++) {
    const san = slice[i];
    if (sideToMove === 'w') {
      tokens.push(`${moveNum}.${san}`);
      sideToMove = 'b';
    } else {
      if (i === 0) {
        tokens.push(`${moveNum}...${san}`);
      } else {
        tokens.push(san);
      }
      sideToMove = 'w';
      moveNum++;
    }
  }
  return tokens.join(' ');
}

interface RawEngineLine {
  multipv: number;
  score: Score;
  depth: number;
  pvUci: string[];
}

/**
 * Fast, allocation-light UCI info parser without running chess.js on every message.
 */
function parseUciInfoRaw(line: string, sideToMove: 'w' | 'b'): RawEngineLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) {
    return null;
  }
  if (line.includes(' upperbound ') || line.includes(' lowerbound ')) {
    return null;
  }

  const depthMatch = line.match(/\bdepth (\d+)/);
  const multipvMatch = line.match(/\bmultipv (\d+)/);
  const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
  const pvMatch = line.match(/\bpv (.+)$/);

  if (!depthMatch || !scoreMatch || !pvMatch) return null;

  const depth = parseInt(depthMatch[1], 10);
  const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;
  const scoreType = scoreMatch[1] as 'cp' | 'mate';
  let scoreValue = parseInt(scoreMatch[2], 10);

  // Stockfish scores are relative to side-to-move; normalize to White's perspective.
  if (sideToMove === 'b') {
    scoreValue = -scoreValue;
  }

  const pvUci = pvMatch[1].trim().split(/\s+/).filter(Boolean);

  return {
    multipv,
    score: { type: scoreType, value: scoreValue },
    depth,
    pvUci,
  };
}

/**
 * Parse a Stockfish `info` line into an EngineLine, normalizing the score
 * to White's perspective using the FEN's side to move.
 */
export function parseUciInfoLine(line: string, fen: string): EngineLine | null {
  const sideToMove: 'w' | 'b' = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const raw = parseUciInfoRaw(line, sideToMove);
  if (!raw) return null;
  return {
    ...raw,
    pvSan: uciPvToSan(fen, raw.pvUci, 10),
  };
}

export interface AnalyzeOptions {
  depth?: number;
  multipv?: number;
  signal?: AbortSignal;
  onUpdate?: (lines: EngineLine[]) => void;
}

/**
 * Singleton-friendly browser Stockfish 19 WASM engine controller.
 * Serializes UCI searches safely and supports clean cancellation.
 */
export class StockfishEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private listeners = new Set<(line: string) => void>();
  private errorListeners = new Set<(err: Error) => void>();
  private queue: Promise<void> = Promise.resolve();
  private currentMultiPv = 1;
  private generation = 0;
  private workerFactory: () => Worker;

  constructor(workerFactory?: () => Worker) {
    this.workerFactory =
      workerFactory ?? (() => new Worker('/stockfish/stockfish-19-lite-single.js'));
  }

  private resetWorker(reason?: Error) {
    this.generation += 1;
    const err = reason ?? new Error('Stockfish worker terminated.');
    for (const onErr of Array.from(this.errorListeners)) {
      onErr(err);
    }
    this.errorListeners.clear();
    this.listeners.clear();
    try {
      this.worker?.terminate();
    } catch {
      // ignore
    }
    this.worker = null;
    this.readyPromise = null;
    this.currentMultiPv = 1;
  }

  private init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    const initPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const onInitReset = (err: Error) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };
      this.errorListeners.add(onInitReset);

      try {
        const worker = this.workerFactory();
        this.worker = worker;

        let uciOk = false;
        const onInitMsg = (ev: MessageEvent) => {
          const text = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
          for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            if (!uciOk && line === 'uciok') {
              uciOk = true;
              worker.postMessage('setoption name Hash value 32');
              worker.postMessage('isready');
            } else if (uciOk && line === 'readyok') {
              worker.removeEventListener('message', onInitMsg);
              this.errorListeners.delete(onInitReset);
              settled = true;
              resolve();
            }
          }
        };

        worker.addEventListener('message', onInitMsg);
        worker.addEventListener('message', (ev: MessageEvent) => {
          const text = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
          for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            for (const fn of Array.from(this.listeners)) fn(line);
          }
        });
        worker.addEventListener('error', (ev) => {
          const err = new Error(`Stockfish WASM worker error: ${ev.message || 'unknown error'}`);
          this.resetWorker(err);
          if (!settled) {
            settled = true;
            reject(err);
          }
        });

        worker.postMessage('uci');
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.resetWorker(error);
        if (!settled) {
          settled = true;
          reject(error);
        }
      }
    });

    this.readyPromise = initPromise;
    initPromise.catch(() => {
      if (this.readyPromise === initPromise) {
        this.readyPromise = null;
      }
    });

    return initPromise;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  /**
   * Wait for UCI `readyok` unconditionally inside the serialized queue so any
   * stale `bestmove`/`info` from an aborted search is fully drained before
   * touching options or starting the next search.
   */
  private drainReady(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        this.listeners.delete(onLine);
        this.errorListeners.delete(onErr);
      };
      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };
      const onLine = (line: string) => {
        if (line === 'readyok') {
          cleanup();
          resolve();
        }
      };
      this.listeners.add(onLine);
      this.errorListeners.add(onErr);
      this.send('isready');
    });
  }

  /**
   * Analyze a single FEN position. Requests are queued so UCI state never corrupts.
   */
  analyzePosition(fen: string, options: AnalyzeOptions = {}): Promise<EngineLine[]> {
    const { depth = 13, multipv = 3, signal, onUpdate } = options;

    // Handle invalid or terminal positions (checkmate/stalemate) immediately without waking Stockfish
    let chess: Chess;
    try {
      chess = new Chess(fen);
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error('Invalid FEN'));
    }

    if (chess.isGameOver()) {
      if (chess.isCheckmate()) {
        // Side to move is checkmated -> opponent delivered mate (mate 0 with winner)
        const winner: 'w' | 'b' = chess.turn() === 'b' ? 'w' : 'b';
        return Promise.resolve([
          {
            multipv: 1,
            score: { type: 'mate', value: 0, winner },
            depth: 0,
            pvUci: [],
            pvSan: [],
          },
        ]);
      }
      return Promise.resolve([
        {
          multipv: 1,
          score: { type: 'cp', value: 0 },
          depth: 0,
          pvUci: [],
          pvSan: [],
        },
      ]);
    }

    const gen = this.generation;
    const task = this.queue.then(async () => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (gen !== this.generation) {
        throw new Error('Stockfish worker terminated.');
      }

      await this.init();
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (gen !== this.generation) {
        throw new Error('Stockfish worker terminated.');
      }

      // Always drain pending stop/bestmove unconditionally so stray readyok never leaks to the next task
      await this.drainReady();
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      if (this.currentMultiPv !== multipv) {
        this.send(`setoption name MultiPV value ${multipv}`);
        this.currentMultiPv = multipv;
        await this.drainReady();
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
      }

      return new Promise<EngineLine[]>((resolve, reject) => {
        const sideToMove: 'w' | 'b' = fen.split(' ')[1] === 'b' ? 'b' : 'w';
        const rawByPv = new Map<number, RawEngineLine>();
        let finished = false;
        let lastEmitAt = 0;
        let throttleTimer: ReturnType<typeof setTimeout> | null = null;
        const THROTTLE_MS = 100;

        const clearThrottle = () => {
          if (throttleTimer !== null) {
            clearTimeout(throttleTimer);
            throttleTimer = null;
          }
        };

        const cleanup = () => {
          clearThrottle();
          this.listeners.delete(onLine);
          this.errorListeners.delete(onErr);
          signal?.removeEventListener('abort', onAbort);
        };

        // Convert raw UCI lines to SAN only when actually emitting to React / resolving
        const materializeLines = (): EngineLine[] =>
          Array.from(rawByPv.values())
            .sort((a, b) => a.multipv - b.multipv)
            .map((raw) => ({
              ...raw,
              pvSan: uciPvToSan(fen, raw.pvUci, 10),
            }));

        const scheduleUpdate = () => {
          if (!onUpdate || finished) return;
          const now = Date.now();
          const elapsed = now - lastEmitAt;
          if (elapsed >= THROTTLE_MS) {
            clearThrottle();
            lastEmitAt = now;
            onUpdate(materializeLines());
          } else if (throttleTimer === null) {
            throttleTimer = setTimeout(() => {
              throttleTimer = null;
              if (finished) return;
              lastEmitAt = Date.now();
              onUpdate(materializeLines());
            }, THROTTLE_MS - elapsed);
          }
        };

        const onErr = (err: Error) => {
          if (finished) return;
          finished = true;
          cleanup();
          reject(err);
        };

        const onAbort = () => {
          if (finished) return;
          finished = true;
          this.send('stop');
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
        };

        const onLine = (line: string) => {
          if (finished) return;
          if (line.startsWith('info ')) {
            const parsed = parseUciInfoRaw(line, sideToMove);
            if (parsed) {
              rawByPv.set(parsed.multipv, parsed);
              // Skip ultra-noisy depth 1-3 intermediate UI renders
              if (parsed.depth >= 4) {
                scheduleUpdate();
              }
            }
          } else if (line.startsWith('bestmove ')) {
            finished = true;
            cleanup();
            resolve(materializeLines());
          }
        };

        this.listeners.add(onLine);
        this.errorListeners.add(onErr);
        signal?.addEventListener('abort', onAbort, { once: true });

        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}`);
      });
    });

    // Keep queue alive even if one request aborts or errors
    this.queue = task.then(
      () => undefined,
      () => undefined
    );

    return task;
  }

  terminate() {
    this.resetWorker(new Error('Stockfish worker terminated.'));
  }
}

let sharedEngine: StockfishEngine | null = null;

export function getStockfishEngine(): StockfishEngine {
  if (!sharedEngine) {
    sharedEngine = new StockfishEngine();
  }
  return sharedEngine;
}
