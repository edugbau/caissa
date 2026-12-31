import { Chess } from 'chess.js';
import type { AnalyzedMove, GameData, MoveQuality, Score, Side } from '../types/chess';
import { computeSideAccuracy, moveAccuracy } from './classification';

export interface MoveTimeStats {
  remainingSec: number | null;
  spentSec: number | null;
  isTimeTrouble: boolean;
  isRushed: boolean;
}

export interface PhaseAccuracySummary {
  opening: { w: number | null; b: number | null };
  middlegame: { w: number | null; b: number | null };
  endgame: { w: number | null; b: number | null };
}

export interface CriticalMomentSummary {
  ply: number;
  moveNumber: number;
  color: Side;
  san: string;
  quality: MoveQuality;
  winProbLoss: number;
  evalBefore: Score | null;
  evalAfter: Score | null;
  bestMoveSan: string | null;
}

export interface GameSummary {
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  whiteAcpl: number | null;
  blackAcpl: number | null;
  phaseAccuracy: PhaseAccuracySummary;
  criticalMoments: CriticalMomentSummary[];
  analyzedMoveCount: number;
}

/**
 * Parse a PGN / Lichess clock string (`0:08:42`, `8:42`, `0:12.4`, `1:05:10`) into seconds.
 */
export function parseClockSeconds(clock: string | null | undefined): number | null {
  if (!clock) return null;
  const parts = clock.trim().split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => parseFloat(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (nums.length === 3) {
    return nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return nums[0] * 60 + nums[1];
}

/**
 * Format clock cleanly for board player strips (`0:08:42` -> `8:42`, `<20s` keeps tenths if present).
 */
export function formatClockCompact(clock: string | null | undefined): string | null {
  const sec = parseClockSeconds(clock);
  if (sec === null) return null;
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  if (sec < 20 && Math.abs(rem - Math.floor(rem)) > 0.05) {
    return `${m}:${rem.toFixed(1).padStart(4, '0')}`;
  }
  return `${m}:${String(Math.floor(rem)).padStart(2, '0')}`;
}

/**
 * Get the latest known White & Black clock values up to `currentPly`.
 */
export function getClocksAtPly(
  moves: AnalyzedMove[],
  currentPly: number
): { white: string | null; black: string | null; whiteLow: boolean; blackLow: boolean } {
  let whiteRaw: string | null = null;
  let blackRaw: string | null = null;
  const limit = Math.min(currentPly, moves.length);
  for (let i = 0; i < limit; i++) {
    const m = moves[i];
    if (!m.clock) continue;
    if (m.color === 'w') whiteRaw = m.clock;
    else blackRaw = m.clock;
  }
  const wSec = parseClockSeconds(whiteRaw);
  const bSec = parseClockSeconds(blackRaw);
  return {
    white: formatClockCompact(whiteRaw),
    black: formatClockCompact(blackRaw),
    whiteLow: wSec !== null && wSec <= 30,
    blackLow: bSec !== null && bSec <= 30,
  };
}

function parsePgnIncrementSeconds(pgn?: string): number {
  if (!pgn) return 0;
  const match = pgn.match(/\[TimeControl\s+"(\d+)\+(\d+)"\]/);
  if (!match) return 0;
  const inc = parseInt(match[2], 10);
  return Number.isFinite(inc) && inc >= 0 ? inc : 0;
}

/**
 * Compute time remaining & time spent on a specific move by comparing against the
 * mover's previous clock reading (accounting for any PGN `[TimeControl "base+inc"]` increment).
 */
export function computeTimeSpentForMove(game: GameData, move: AnalyzedMove): MoveTimeStats {
  const remainingSec = parseClockSeconds(move.clock);
  if (remainingSec === null) {
    return { remainingSec: null, spentSec: null, isTimeTrouble: false, isRushed: false };
  }

  let prevSameSideSec: number | null = null;
  for (let i = move.ply - 2; i >= 0; i--) {
    const m = game.moves[i];
    if (m && m.color === move.color && m.clock) {
      prevSameSideSec = parseClockSeconds(m.clock);
      break;
    }
  }

  const incrementSec = parsePgnIncrementSeconds(game.pgn);
  const spentSec =
    prevSameSideSec !== null
      ? Math.max(0, Math.round(prevSameSideSec + incrementSec - remainingSec))
      : null;

  const isTimeTrouble = remainingSec <= 30;
  const isRushed = spentSec !== null && spentSec <= 4 && remainingSec >= 120;

  return { remainingSec, spentSec, isTimeTrouble, isRushed };
}

function scoreToClampedCp(score: Score): number {
  if (score.type === 'mate') {
    if (score.value === 0) {
      return score.winner === 'b' ? -1000 : 1000;
    }
    return score.value > 0 ? 1000 : -1000;
  }
  return Math.max(-1000, Math.min(1000, score.value));
}

function detectPhaseFromFen(fen: string, moveNumber: number): 'opening' | 'middlegame' | 'endgame' {
  try {
    const chess = new Chess(fen);
    let nonPawnMaterial = 0;
    for (const row of chess.board()) {
      for (const piece of row) {
        if (!piece || piece.type === 'p' || piece.type === 'k') continue;
        nonPawnMaterial +=
          piece.type === 'q' ? 9 : piece.type === 'r' ? 5 : 3;
      }
    }
    if (nonPawnMaterial <= 26) return 'endgame';
    if (moveNumber <= 10) return 'opening';
    return 'middlegame';
  } catch {
    return moveNumber <= 10 ? 'opening' : 'middlegame';
  }
}

function computeSideAcpl(moves: AnalyzedMove[], side: Side): number | null {
  const losses: number[] = [];
  for (const m of moves) {
    if (m.color !== side || !m.evalBefore || !m.evalAfter) continue;
    const before = scoreToClampedCp(m.evalBefore);
    const after = scoreToClampedCp(m.evalAfter);
    const delta = side === 'w' ? before - after : after - before;
    losses.push(Math.max(0, Math.min(1000, delta)));
  }
  if (losses.length === 0) return null;
  return Math.round(losses.reduce((a, b) => a + b, 0) / losses.length);
}

function avgAccuracy(losses: number[]): number | null {
  if (losses.length === 0) return null;
  const total = losses.reduce((acc, loss) => acc + moveAccuracy(loss), 0);
  return Math.round((total / losses.length) * 10) / 10;
}

/**
 * Compute deterministic full-game analytics: overall accuracy, ACPL, phase-by-phase
 * accuracy (Opening / Middlegame / Endgame), and top critical turning points.
 */
export function computeGameSummary(game: GameData): GameSummary {
  const buckets: Record<'opening' | 'middlegame' | 'endgame', { w: number[]; b: number[] }> = {
    opening: { w: [], b: [] },
    middlegame: { w: [], b: [] },
    endgame: { w: [], b: [] },
  };

  let analyzedMoveCount = 0;
  const candidates: CriticalMomentSummary[] = [];

  for (const m of game.moves) {
    if (m.evalAfter !== null) analyzedMoveCount++;
    if (m.winProbLoss === null) continue;
    const phase = detectPhaseFromFen(m.fenBefore, m.moveNumber);
    buckets[phase][m.color].push(m.winProbLoss);

    if (
      m.quality &&
      (m.winProbLoss >= 8 || ['blunder', 'mistake', 'miss', 'brilliant'].includes(m.quality))
    ) {
      candidates.push({
        ply: m.ply,
        moveNumber: m.moveNumber,
        color: m.color,
        san: m.san,
        quality: m.quality,
        winProbLoss: m.winProbLoss,
        evalBefore: m.evalBefore,
        evalAfter: m.evalAfter,
        bestMoveSan: m.bestMoveSan,
      });
    }
  }

  // Prioritize largest turning points (brilliancies also surfaced), then restore chronological order
  const criticalMoments = candidates
    .sort((a, b) => {
      const scoreA = a.quality === 'brilliant' ? Math.max(a.winProbLoss, 25) : a.winProbLoss;
      const scoreB = b.quality === 'brilliant' ? Math.max(b.winProbLoss, 25) : b.winProbLoss;
      return scoreB - scoreA;
    })
    .slice(0, 4)
    .sort((a, b) => a.ply - b.ply);

  return {
    whiteAccuracy: computeSideAccuracy(game.moves, 'w'),
    blackAccuracy: computeSideAccuracy(game.moves, 'b'),
    whiteAcpl: computeSideAcpl(game.moves, 'w'),
    blackAcpl: computeSideAcpl(game.moves, 'b'),
    phaseAccuracy: {
      opening: { w: avgAccuracy(buckets.opening.w), b: avgAccuracy(buckets.opening.b) },
      middlegame: { w: avgAccuracy(buckets.middlegame.w), b: avgAccuracy(buckets.middlegame.b) },
      endgame: { w: avgAccuracy(buckets.endgame.w), b: avgAccuracy(buckets.endgame.b) },
    },
    criticalMoments,
    analyzedMoveCount,
  };
}
