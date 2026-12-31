import type { AnalyzedMove, EngineLine, GameData, Score } from '../types/chess';
import { classifyMove, scoreToSideWinProb } from './classification';
import { detectLikelySacrifice } from './boardFacts';
import { getCachedEngineLines, setCachedEngineLines } from './evalCache';
import { detectOpeningFromMoves } from './openingBook';
import { getStockfishEngine, type StockfishEngine } from './stockfish';

export interface FullAnalysisProgress {
  completed: number;
  total: number;
  currentPly: number;
  phase?: 'sweep' | 'refine';
}

type AnalyzerEngine = Pick<StockfishEngine, 'analyzePosition'>;

/**
 * Evaluate a single position with transparent IndexedDB + memory cache lookup.
 */
async function evaluatePositionCached(
  engine: AnalyzerEngine,
  fen: string,
  options: { depth: number; multipv: number; signal?: AbortSignal; useCache?: boolean }
): Promise<EngineLine[]> {
  const { depth, multipv, signal, useCache = true } = options;
  if (useCache) {
    const cached = await getCachedEngineLines(fen, depth, multipv);
    if (cached) return cached;
  }
  const lines = await engine.analyzePosition(fen, { depth, multipv, signal });
  if (useCache && lines.length > 0) {
    await setCachedEngineLines(fen, depth, multipv, lines);
  }
  return lines;
}

/**
 * Run local Stockfish WASM across a full game using a fast 2-pass pipeline + IndexedDB cache:
 * - Pass 1 (Fast Sweep): `depth = min(10, targetDepth)`, `multipv = 1` across every position
 *   so the advantage graph and initial badges appear quickly.
 * - Pass 2 (Deep Refinement): full `depth`, `multipv = 2` ONLY on critical swings (`>= 5%` win
 *   drop) and likely sacrifice candidates (`Brilliant`/`Great`) for accurate MultiPV gaps & refutations.
 */
export async function analyzeFullGameWithStockfish(
  game: GameData,
  options: {
    depth?: number;
    signal?: AbortSignal;
    onProgress?: (progress: FullAnalysisProgress, partialMoves: AnalyzedMove[]) => void;
    engine?: AnalyzerEngine;
    useCache?: boolean;
  } = {}
): Promise<AnalyzedMove[]> {
  const {
    depth = 12,
    signal,
    onProgress,
    engine = getStockfishEngine(),
    useCache = true,
  } = options;

  const totalPositions = game.moves.length + 1;
  const pass1Depth = Math.min(10, depth);
  const localBook = detectOpeningFromMoves(
    game.moves.map((m) => m.san),
    game.initialFen
  );
  const bookPlies = localBook?.bookPlies ?? 0;

  const linesPerPosition: EngineLine[][] = new Array(totalPositions);

  // Pass 1: Fast sweep across all positions (depth <= 10, multipv 1)
  for (let i = 0; i < totalPositions; i++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const fen = i === 0 ? game.initialFen : game.moves[i - 1].fenAfter;
    const lines = await evaluatePositionCached(engine, fen, {
      depth: pass1Depth,
      multipv: 1,
      signal,
      useCache,
    });
    linesPerPosition[i] = lines;

    const updatedMoves = rebuildMovesFromLines(game.moves, linesPerPosition, bookPlies);
    onProgress?.(
      { completed: i + 1, total: totalPositions, currentPly: i, phase: 'sweep' },
      updatedMoves
    );
  }

  // Pass 2: Deep MultiPV refinement on critical swings and sacrifice candidates
  const refineJobs = new Map<number, number>(); // positionIndex -> required multipv (1 or 2)
  for (let idx = 0; idx < game.moves.length; idx++) {
    const move = game.moves[idx];
    const beforeLines = linesPerPosition[idx];
    const afterLines = linesPerPosition[idx + 1];
    if (!beforeLines?.length || !afterLines?.length) continue;

    const winBefore = scoreToSideWinProb(beforeLines[0].score, move.color);
    const winAfter = scoreToSideWinProb(afterLines[0].score, move.color);
    const winLoss = Math.max(0, winBefore - winAfter);
    const isSacrifice = detectLikelySacrifice(move.fenBefore, move.uci, move.color);
    const playedBestInPass1 = beforeLines[0].pvUci[0] === move.uci;
    const isBookMove = bookPlies > 0 && idx < bookPlies;

    const needsDeepBefore =
      (!isBookMove && winLoss >= 5) ||
      isSacrifice ||
      (!isBookMove && playedBestInPass1 && Math.abs(winBefore - 50) <= 35 && winLoss <= 1);

    if (needsDeepBefore) {
      refineJobs.set(idx, Math.max(refineJobs.get(idx) ?? 0, 2));
      if (winLoss >= 5 || isSacrifice) {
        refineJobs.set(idx + 1, Math.max(refineJobs.get(idx + 1) ?? 0, 1));
      }
    }
  }

  const refineList = [...refineJobs.entries()].sort((a, b) => a[0] - b[0]);
  const grandTotal = totalPositions + refineList.length;

  for (let r = 0; r < refineList.length; r++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const [posIdx, requiredMultiPv] = refineList[r];
    const fen = posIdx === 0 ? game.initialFen : game.moves[posIdx - 1].fenAfter;
    const lines = await evaluatePositionCached(engine, fen, {
      depth,
      multipv: requiredMultiPv,
      signal,
      useCache,
    });
    if (lines.length > 0) {
      linesPerPosition[posIdx] = lines;
    }

    const updatedMoves = rebuildMovesFromLines(game.moves, linesPerPosition, bookPlies);
    onProgress?.(
      {
        completed: totalPositions + r + 1,
        total: grandTotal,
        currentPly: posIdx,
        phase: 'refine',
      },
      updatedMoves
    );
  }

  return rebuildMovesFromLines(game.moves, linesPerPosition, bookPlies);
}

function rebuildMovesFromLines(
  originalMoves: AnalyzedMove[],
  linesPerPosition: EngineLine[][],
  bookPlies: number
): AnalyzedMove[] {
  return originalMoves.map((move, idx) => {
    const beforeLines = linesPerPosition[idx];
    const afterLines = linesPerPosition[idx + 1];

    if (!beforeLines || !afterLines || beforeLines.length === 0 || afterLines.length === 0) {
      return move;
    }

    const evalBefore: Score = beforeLines[0].score;
    const evalAfter: Score = afterLines[0].score;
    const bestLine = beforeLines[0];
    const secondLine = beforeLines[1] ?? null;

    const bestMoveUci = bestLine.pvUci[0] ?? move.bestMoveUci;
    const bestMoveSan = bestLine.pvSan[0] ?? move.bestMoveSan;

    const classified = classifyMove({
      color: move.color,
      uci: move.uci,
      evalBefore,
      evalAfter,
      bestMoveUci,
      secondBestEval: secondLine?.score ?? null,
      isBook: bookPlies > 0 ? idx < bookPlies : move.quality === 'book' && idx < 8,
      isSacrifice: detectLikelySacrifice(move.fenBefore, move.uci, move.color),
    });

    return {
      ...move,
      evalBefore,
      evalAfter,
      winProbBefore: classified.winProbBefore,
      winProbAfter: classified.winProbAfter,
      winProbLoss: classified.winProbLoss,
      quality: classified.quality,
      bestMoveUci,
      bestMoveSan,
      topLinesBefore: beforeLines,
      refutationLine: afterLines[0] ?? null,
    };
  });
}

/**
 * Enrich a single selected move on demand with deeper Stockfish MultiPV lines
 * (both before the move and the refutation after the move) before asking the AI Coach.
 */
export async function enrichMoveForCoach(
  move: AnalyzedMove,
  options: {
    depth?: number;
    signal?: AbortSignal;
    engine?: AnalyzerEngine;
    useCache?: boolean;
  } = {}
): Promise<AnalyzedMove> {
  const { depth = 14, signal, engine = getStockfishEngine(), useCache = true } = options;

  const needsBefore =
    move.topLinesBefore.length < 2 || (move.topLinesBefore[0]?.pvSan.length ?? 0) < 3;
  const needsRefutation = !move.refutationLine || move.refutationLine.pvSan.length < 3;

  const topLinesBefore = needsBefore
    ? await evaluatePositionCached(engine, move.fenBefore, {
        depth,
        multipv: 3,
        signal,
        useCache,
      })
    : move.topLinesBefore;

  const afterLines = needsRefutation
    ? await evaluatePositionCached(engine, move.fenAfter, {
        depth,
        multipv: 1,
        signal,
        useCache,
      })
    : [move.refutationLine!];

  const refutationLine = afterLines[0] ?? move.refutationLine;
  const evalBefore = move.evalBefore ?? topLinesBefore[0]?.score ?? null;
  const evalAfter = move.evalAfter ?? refutationLine?.score ?? null;
  const bestMoveUci = topLinesBefore[0]?.pvUci[0] ?? move.bestMoveUci;
  const bestMoveSan = topLinesBefore[0]?.pvSan[0] ?? move.bestMoveSan;

  let quality = move.quality;
  let winProbBefore = move.winProbBefore;
  let winProbAfter = move.winProbAfter;
  let winProbLoss = move.winProbLoss;

  if (evalBefore && evalAfter) {
    const classified = classifyMove({
      color: move.color,
      uci: move.uci,
      evalBefore,
      evalAfter,
      bestMoveUci,
      secondBestEval: topLinesBefore[1]?.score ?? null,
      isBook: move.quality === 'book',
      isSacrifice: detectLikelySacrifice(move.fenBefore, move.uci, move.color),
    });
    quality = classified.quality;
    winProbBefore = classified.winProbBefore;
    winProbAfter = classified.winProbAfter;
    winProbLoss = classified.winProbLoss;
  }

  return {
    ...move,
    evalBefore,
    evalAfter,
    winProbBefore,
    winProbAfter,
    winProbLoss,
    quality,
    bestMoveUci,
    bestMoveSan,
    topLinesBefore,
    refutationLine,
  };
}
