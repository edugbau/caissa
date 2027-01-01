import type {
  AnalyzedMove,
  MoveClassificationMeta,
  MoveQuality,
  Score,
  Side,
} from '../types/chess';

export const MOVE_QUALITY_META: Record<MoveQuality, MoveClassificationMeta> = {
  book: {
    id: 'book',
    label: 'Libro',
    shortLabel: 'Libro',
    glyph: 'B',
    color: '#845c34',
    badgeFg: '#ffffff',
    textOnLight: '#61462a',
    textOnDark: '#e2c5a0',
    bgClass: 'bg-amber-900/40',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-700/60',
  },
  brilliant: {
    id: 'brilliant',
    label: 'Brillante',
    shortLabel: 'Brillante',
    glyph: '!!',
    color: '#10827d',
    badgeFg: '#ffffff',
    textOnLight: '#0f6a66',
    textOnDark: '#5eead4',
    bgClass: 'bg-teal-500/20',
    textClass: 'text-teal-300',
    borderClass: 'border-teal-500/50',
  },
  great: {
    id: 'great',
    label: 'Genial',
    shortLabel: 'Genial',
    glyph: '!',
    color: '#2466ab',
    badgeFg: '#ffffff',
    textOnLight: '#1d5a96',
    textOnDark: '#7dd3fc',
    bgClass: 'bg-sky-500/20',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/50',
  },
  best: {
    id: 'best',
    label: 'Mejor',
    shortLabel: 'Mejor',
    glyph: '★',
    color: '#4f821b',
    badgeFg: '#ffffff',
    textOnLight: '#366316',
    textOnDark: '#a3e663',
    bgClass: 'bg-emerald-500/20',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/50',
  },
  excellent: {
    id: 'excellent',
    label: 'Excelente',
    shortLabel: 'Excelente',
    glyph: '👍',
    color: '#528325',
    badgeFg: '#ffffff',
    textOnLight: '#3d6312',
    textOnDark: '#bef264',
    bgClass: 'bg-lime-500/15',
    textClass: 'text-lime-300',
    borderClass: 'border-lime-500/40',
  },
  good: {
    id: 'good',
    label: 'Buena',
    shortLabel: 'Buena',
    glyph: '✓',
    color: '#567a44',
    badgeFg: '#ffffff',
    textOnLight: '#3c5c26',
    textOnDark: '#bbf7d0',
    bgClass: 'bg-green-500/10',
    textClass: 'text-green-200',
    borderClass: 'border-green-500/30',
  },
  inaccuracy: {
    id: 'inaccuracy',
    label: 'Imprecisión',
    shortLabel: 'Imprecisión',
    glyph: '?!',
    color: '#f0b818',
    badgeFg: '#1f1600',
    textOnLight: '#7a5200',
    textOnDark: '#fde047',
    bgClass: 'bg-yellow-500/20',
    textClass: 'text-yellow-300',
    borderClass: 'border-yellow-500/50',
  },
  mistake: {
    id: 'mistake',
    label: 'Error',
    shortLabel: 'Error',
    glyph: '?',
    color: '#eb821a',
    badgeFg: '#1f1000',
    textOnLight: '#9a4306',
    textOnDark: '#fdba74',
    bgClass: 'bg-orange-500/20',
    textClass: 'text-orange-300',
    borderClass: 'border-orange-500/50',
  },
  miss: {
    id: 'miss',
    label: 'Oportunidad perdida',
    shortLabel: 'Perdida',
    glyph: '✕',
    color: '#cf2e2e',
    badgeFg: '#ffffff',
    textOnLight: '#a61c1c',
    textOnDark: '#fda4af',
    bgClass: 'bg-rose-500/20',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/50',
  },
  blunder: {
    id: 'blunder',
    label: 'Blunder',
    shortLabel: 'Blunder',
    glyph: '??',
    color: '#c42020',
    badgeFg: '#ffffff',
    textOnLight: '#991b1b',
    textOnDark: '#fca5a5',
    bgClass: 'bg-red-500/25',
    textClass: 'text-red-300',
    borderClass: 'border-red-500/60',
  },
};

/**
 * Lichess official Win% formula from White's perspective (0..100).
 * Reference: https://lichess.org/page/accuracy
 */
export function scoreToWhiteWinProb(score: Score): number {
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    if (score.winner === 'w') return 100;
    if (score.winner === 'b') return 0;
    return 50;
  }
  const clamped = Math.max(-2000, Math.min(2000, score.value));
  const raw = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(0, Math.min(100, raw));
}

export function scoreToSideWinProb(score: Score, side: Side): number {
  const whiteProb = scoreToWhiteWinProb(score);
  return side === 'w' ? whiteProb : 100 - whiteProb;
}

/**
 * Format Score for UI display (from White's perspective, e.g. "+1.4", "-0.3", "#3", "-#2").
 */
export function formatScore(score: Score | null): string {
  if (!score) return '–';
  if (score.type === 'mate') {
    if (score.value === 0) return '#';
    return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const rounded = Math.round(score.value / 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0.0';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}

/**
 * Score in centipawns from the mover's perspective (clamped for mate).
 */
export function scoreToMoverCp(score: Score, side: Side): number {
  const whiteCp =
    score.type === 'mate'
      ? score.value > 0 || (score.value === 0 && score.winner === 'w')
        ? 10000 - Math.min(Math.abs(score.value), 99) * 10
        : score.value < 0 || (score.value === 0 && score.winner === 'b')
          ? -10000 + Math.min(Math.abs(score.value), 99) * 10
          : 0
      : score.value;
  return side === 'w' ? whiteCp : -whiteCp;
}

export interface ClassifyMoveInput {
  color: Side;
  uci: string;
  evalBefore: Score;
  evalAfter: Score;
  bestMoveUci?: string | null;
  secondBestEval?: Score | null;
  isBook?: boolean;
  isSacrifice?: boolean;
  isCheckmate?: boolean;
}

export interface ClassificationResult {
  quality: MoveQuality;
  winProbBefore: number;
  winProbAfter: number;
  winProbLoss: number;
}

/**
 * Chess.com / Lichess-inspired move quality classification based on Win% delta.
 */
export function classifyMove(input: ClassifyMoveInput): ClassificationResult {
  const winProbBefore = scoreToSideWinProb(input.evalBefore, input.color);
  const winProbAfter = input.isCheckmate
    ? 100
    : scoreToSideWinProb(input.evalAfter, input.color);
  const winProbLoss = Math.max(0, winProbBefore - winProbAfter);

  if (input.isBook && !input.isCheckmate && winProbLoss < 4) {
    return { quality: 'book', winProbBefore, winProbAfter, winProbLoss };
  }

  const playedBest = Boolean(input.bestMoveUci && input.uci === input.bestMoveUci);

  // Detect "Brilliant" (winning/saving sacrifice) or "Great" (only strong move) like Chess.com
  if (playedBest || winProbLoss <= 0.8) {
    if (input.secondBestEval) {
      const secondWin = scoreToSideWinProb(input.secondBestEval, input.color);
      const gap = winProbAfter - secondWin;
      if (input.isSacrifice && gap >= 6 && winProbAfter >= 45) {
        return { quality: 'brilliant', winProbBefore, winProbAfter, winProbLoss };
      }
      if (gap >= 10 && winProbAfter >= 40) {
        return { quality: 'great', winProbBefore, winProbAfter, winProbLoss };
      }
    } else if (
      input.isSacrifice &&
      !input.isCheckmate &&
      winProbAfter >= 65 &&
      winProbLoss <= 0.5
    ) {
      // Tactical sacrifice in PGN-only mode (before MultiPV gap is computed)
      return { quality: 'brilliant', winProbBefore, winProbAfter, winProbLoss };
    }
    if (playedBest || winProbLoss <= 0.5) {
      return { quality: 'best', winProbBefore, winProbAfter, winProbLoss };
    }
  }

  if (winProbLoss <= 2.5) {
    return { quality: 'excellent', winProbBefore, winProbAfter, winProbLoss };
  }
  if (winProbLoss <= 5.5) {
    return { quality: 'good', winProbBefore, winProbAfter, winProbLoss };
  }
  if (winProbLoss <= 10.5) {
    return { quality: 'inaccuracy', winProbBefore, winProbAfter, winProbLoss };
  }

  // Distinguish "Miss" (missed a winning tactic / mate while keeping an okay position)
  // vs Mistake / Blunder.
  if (winProbLoss <= 20) {
    if (winProbBefore >= 78 && winProbAfter >= 48) {
      return { quality: 'miss', winProbBefore, winProbAfter, winProbLoss };
    }
    return { quality: 'mistake', winProbBefore, winProbAfter, winProbLoss };
  }

  if (winProbBefore >= 82 && winProbAfter >= 50) {
    return { quality: 'miss', winProbBefore, winProbAfter, winProbLoss };
  }

  return { quality: 'blunder', winProbBefore, winProbAfter, winProbLoss };
}

/**
 * Lichess move accuracy formula:
 * accuracy = 103.1668 * exp(-0.04354 * winProbLoss) - 3.1669
 */
export function moveAccuracy(winProbLoss: number): number {
  const acc = 103.1668 * Math.exp(-0.04354 * Math.max(0, winProbLoss)) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

export function computeSideAccuracy(moves: AnalyzedMove[], side: Side): number | null {
  const sideMoves = moves.filter((m) => m.color === side && m.winProbLoss !== null);
  if (sideMoves.length === 0) return null;
  const total = sideMoves.reduce((sum, m) => sum + moveAccuracy(m.winProbLoss!), 0);
  return Math.round((total / sideMoves.length) * 10) / 10;
}

export function countQualities(
  moves: AnalyzedMove[],
  side: Side
): Record<MoveQuality, number> {
  const counts: Record<MoveQuality, number> = {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
  for (const m of moves) {
    if (m.color === side && m.quality) {
      counts[m.quality]++;
    }
  }
  return counts;
}
