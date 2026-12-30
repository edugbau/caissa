import type { AnalyzedMove, EngineLine, GameData, Score } from '../types/chess';
import { classifyMove } from './classification';
import { detectLikelySacrifice } from './boardFacts';
import { getStockfishEngine } from './stockfish';

export interface FullAnalysisProgress {
  completed: number;
  total: number;
  currentPly: number;
}

/**
 * Run local Stockfish WASM across every position in a game to populate
 * accurate evaluations, MultiPV top lines, refutation lines, and move quality badges.
 */
export async function analyzeFullGameWithStockfish(
  game: GameData,
  options: {
    depth?: number;
    signal?: AbortSignal;
    onProgress?: (progress: FullAnalysisProgress, partialMoves: AnalyzedMove[]) => void;
  } = {}
): Promise<AnalyzedMove[]> {
  const { depth = 12, signal, onProgress } = options;
  const engine = getStockfishEngine();
  const totalPositions = game.moves.length + 1;

  // Evaluate every FEN in the game (initialFen + fenAfter for each move)
  const linesPerPosition: EngineLine[][] = [];

  for (let i = 0; i < totalPositions; i++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const fen = i === 0 ? game.initialFen : game.moves[i - 1].fenAfter;
    const lines = await engine.analyzePosition(fen, {
      depth,
      multipv: 2,
      signal,
    });
    linesPerPosition.push(lines);

    // Incrementally build updated moves so the UI shows live progress & badges appearing!
    const updatedMoves = rebuildMovesFromLines(game.moves, linesPerPosition);
    onProgress?.(
      { completed: i + 1, total: totalPositions, currentPly: i },
      updatedMoves
    );
  }

  return rebuildMovesFromLines(game.moves, linesPerPosition);
}

function rebuildMovesFromLines(
  originalMoves: AnalyzedMove[],
  linesPerPosition: EngineLine[][]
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
      isBook: move.quality === 'book' && idx < 8,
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
  options: { depth?: number; signal?: AbortSignal } = {}
): Promise<AnalyzedMove> {
  const { depth = 14, signal } = options;
  const engine = getStockfishEngine();

  const needsBefore =
    move.topLinesBefore.length < 2 || (move.topLinesBefore[0]?.pvSan.length ?? 0) < 3;
  const needsRefutation = !move.refutationLine || move.refutationLine.pvSan.length < 3;

  const topLinesBefore = needsBefore
    ? await engine.analyzePosition(move.fenBefore, { depth, multipv: 3, signal })
    : move.topLinesBefore;

  const afterLines = needsRefutation
    ? await engine.analyzePosition(move.fenAfter, { depth, multipv: 1, signal })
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
