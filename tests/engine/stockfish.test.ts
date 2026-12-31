import { describe, expect, it } from 'vitest';
import {
  clearEvalCacheMemory,
  getCachedEngineLines,
  normalizeFenForCache,
  setCachedEngineLines,
} from '../../src/engine/evalCache';
import { analyzeFullGameWithStockfish } from '../../src/engine/gameAnalyzer';
import { parsePgnToGameData } from '../../src/engine/lichess';
import { formatPvWithNumbers, parseUciInfoLine, StockfishEngine } from '../../src/engine/stockfish';
import { StockfishPool } from '../../src/engine/stockfishPool';

describe('engine/stockfish, engine/evalCache, engine/gameAnalyzer & engine/stockfishPool', () => {
  it('normalizes Stockfish score to White perspective when Black is to move', () => {
    const blackToMoveFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const line =
      'info depth 14 seldepth 18 multipv 1 score cp 45 nodes 12345 pv e7e5 g1f3 b8c6';
    const parsed = parseUciInfoLine(line, blackToMoveFen);
    expect(parsed).not.toBeNull();
    // +45 cp for Black to move => -45 cp from White perspective
    expect(parsed?.score).toEqual({ type: 'cp', value: -45 });
    expect(parsed?.pvSan).toEqual(['e5', 'Nf3', 'Nc6']);
    expect(formatPvWithNumbers(blackToMoveFen, parsed!.pvSan, 3)).toBe('1...e5 2.Nf3 Nc6');
  });

  it('recovers StockfishEngine cleanly after init failure and resets MultiPV after terminate()', async () => {
    let attempts = 0;
    const sentCommands: string[] = [];

    class FakeWorker {
      private listeners = new Map<string, Set<(ev: unknown) => void>>();
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(fn);
      }
      removeEventListener(type: string, fn: (ev: unknown) => void) {
        this.listeners.get(type)?.delete(fn);
      }
      emit(type: string, ev: unknown) {
        for (const fn of Array.from(this.listeners.get(type) ?? [])) fn(ev);
      }
      postMessage(cmd: string) {
        sentCommands.push(cmd);
        queueMicrotask(() => {
          if (cmd === 'uci') this.emit('message', { data: 'uciok' });
          else if (cmd === 'isready') this.emit('message', { data: 'readyok' });
          else if (cmd.startsWith('go ')) {
            this.emit('message', {
              data: 'info depth 10 multipv 1 score cp 25 pv e2e4 e7e5\nbestmove e2e4',
            });
          }
        });
      }
      terminate() {}
    }

    const engine = new StockfishEngine(() => {
      attempts += 1;
      if (attempts === 1) throw new Error('Simulated WASM load failure');
      return new FakeWorker() as unknown as Worker;
    });

    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    // 1. First call fails to construct worker -> must NOT permanently poison readyPromise
    await expect(engine.analyzePosition(startFen, { multipv: 3, depth: 10 })).rejects.toThrow(
      'Simulated WASM load failure'
    );

    // 2. Second call spawns a fresh worker and sets MultiPV=3
    const lines = await engine.analyzePosition(startFen, { multipv: 3, depth: 10 });
    expect(lines[0].pvSan[0]).toBe('e4');
    expect(sentCommands.filter((c) => c === 'setoption name MultiPV value 3')).toHaveLength(1);

    // 3. terminate() resets currentMultiPv so next worker re-sends MultiPV=3
    engine.terminate();
    const lines2 = await engine.analyzePosition(startFen, { multipv: 3, depth: 10 });
    expect(lines2[0].pvSan[0]).toBe('e4');
    expect(sentCommands.filter((c) => c === 'setoption name MultiPV value 3')).toHaveLength(2);
  });

  it('caches Stockfish lines by normalized FEN and never downgrades deeper entries', async () => {
    clearEvalCacheMemory();
    const fenA = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const fenTransposed = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 4 12';
    expect(normalizeFenForCache(fenA)).toBe(normalizeFenForCache(fenTransposed));

    await setCachedEngineLines(fenA, 12, 2, [
      { multipv: 1, depth: 12, score: { type: 'cp', value: 22 }, pvUci: ['e7e5'], pvSan: ['e5'] },
      { multipv: 2, depth: 12, score: { type: 'cp', value: 28 }, pvUci: ['c7c5'], pvSan: ['c5'] },
    ]);

    // Satisfies shallower/narrower request via transposition FEN
    const hit1 = await getCachedEngineLines(fenTransposed, 10, 1);
    expect(hit1).toHaveLength(1);
    expect(hit1?.[0].pvSan[0]).toBe('e5');

    // Deeper request misses
    const missDeeper = await getCachedEngineLines(fenA, 16, 1);
    expect(missDeeper).toBeNull();

    // Wider MultiPV misses
    const missWider = await getCachedEngineLines(fenA, 10, 3);
    expect(missWider).toBeNull();

    // Shallower write must not downgrade cached depth 12 / multipv 2
    await setCachedEngineLines(fenA, 8, 1, [
      { multipv: 1, depth: 8, score: { type: 'cp', value: 99 }, pvUci: ['a7a6'], pvSan: ['a6'] },
    ]);
    const stillDeep = await getCachedEngineLines(fenA, 12, 2);
    expect(stillDeep).toHaveLength(2);
    expect(stillDeep?.[0].pvSan[0]).toBe('e5');
  });

  it('runs 2-pass Stockfish analysis (fast sweep + deep critical refine) and caches second run', async () => {
    clearEvalCacheMemory();
    const pgn = '1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5 *';
    const game = parsePgnToGameData(pgn, 'pgn');

    const calls: Array<{ depth: number; multipv: number; fen: string }> = [];
    // Simulate a big blunder on 2...f6 (ply 4, position index 4 jumps from +25cp to +360cp)
    const evalByFen = new Map<string, number>([
      [game.initialFen, 20],
      [game.moves[0].fenAfter, 20],
      [game.moves[1].fenAfter, 20],
      [game.moves[2].fenAfter, 25],
      [game.moves[3].fenAfter, 360], // 2...f6 blunder!
      [game.moves[4].fenAfter, 370],
      [game.moves[5].fenAfter, 420],
    ]);

    const fakeEngine = {
      async analyzePosition(fen: string, opts?: { depth?: number; multipv?: number }) {
        const depth = opts?.depth ?? 10;
        const multipv = opts?.multipv ?? 1;
        calls.push({ depth, multipv, fen });
        const cp = evalByFen.get(fen) ?? 0;
        const lines = [
          { multipv: 1, depth, score: { type: 'cp' as const, value: cp }, pvUci: ['b8c6'], pvSan: ['Nc6'] },
        ];
        if (multipv >= 2) {
          lines.push({
            multipv: 2,
            depth,
            score: { type: 'cp' as const, value: cp + 50 },
            pvUci: ['g8f6'],
            pvSan: ['Nf6'],
          });
        }
        return lines;
      },
    };

    const analyzed = await analyzeFullGameWithStockfish(game, {
      depth: 12,
      engine: fakeEngine,
    });

    // Pass 1 swept all 7 positions at depth 10, multipv 1
    const pass1Calls = calls.filter((c) => c.depth === 10 && c.multipv === 1);
    expect(pass1Calls).toHaveLength(7);

    // Pass 2 refined critical positions (such as 2...f6) at depth 12, multipv 2
    const pass2DeepMultiPv = calls.filter((c) => c.depth === 12 && c.multipv === 2);
    expect(pass2DeepMultiPv.length).toBeGreaterThanOrEqual(1);
    expect(analyzed[3].quality).toBe('blunder');

    // Second run on the exact same game hits evalCache with 0 engine calls!
    const callsBeforeSecondRun = calls.length;
    await analyzeFullGameWithStockfish(game, {
      depth: 12,
      engine: fakeEngine,
    });
    expect(calls.length).toBe(callsBeforeSecondRun);
  });

  it('dispatches parallel jobs across StockfishPool workers and aborts cleanly', async () => {
    let createdWorkers = 0;

    class FakePoolWorker {
      private listeners = new Map<string, Set<(ev: unknown) => void>>();
      constructor() {
        createdWorkers++;
      }
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(fn);
      }
      removeEventListener(type: string, fn: (ev: unknown) => void) {
        this.listeners.get(type)?.delete(fn);
      }
      emit(type: string, ev: unknown) {
        for (const fn of Array.from(this.listeners.get(type) ?? [])) fn(ev);
      }
      postMessage(cmd: string) {
        queueMicrotask(() => {
          if (cmd === 'uci') this.emit('message', { data: 'uciok' });
          else if (cmd === 'isready') this.emit('message', { data: 'readyok' });
          else if (cmd.startsWith('go ')) {
            this.emit('message', {
              data: 'info depth 8 multipv 1 score cp 30 pv e2e4 e7e5\nbestmove e2e4',
            });
          }
        });
      }
      terminate() {}
    }

    const pool = new StockfishPool(2, () => new FakePoolWorker() as unknown as Worker);
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    const [a, b] = await Promise.all([
      pool.analyzePosition(startFen, { depth: 8, multipv: 1 }),
      pool.analyzePosition(startFen, { depth: 8, multipv: 1 }),
    ]);

    expect(createdWorkers).toBe(2);
    expect(a[0].pvSan[0]).toBe('e4');
    expect(b[0].pvSan[0]).toBe('e4');

    const controller = new AbortController();
    controller.abort();
    await expect(
      pool.analyzePosition(startFen, { depth: 8, multipv: 1, signal: controller.signal })
    ).rejects.toThrow();

    pool.terminateAll();
  });

  it('rejects cleanly when StockfishPool.terminateAll() is called during worker startup', async () => {
    class StallingWorker {
      addEventListener() {}
      removeEventListener() {}
      postMessage() {
        // Never sends uciok / readyok
      }
      terminate() {}
    }

    const pool = new StockfishPool(1, () => new StallingWorker() as unknown as Worker);
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const pending = pool.analyzePosition(startFen, { depth: 8, multipv: 1 });
    pool.terminateAll();
    await expect(pending).rejects.toThrow(/terminated/i);
  });
});
