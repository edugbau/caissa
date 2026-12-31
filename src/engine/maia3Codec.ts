import { Chess, type PieceSymbol } from 'chess.js';
import type { EngineLine, Side } from '../types/chess';
import { scoreToSideWinProb } from './classification';

/**
 * Pure Maia-3 (Chessformer, AGPL-3.0) tensor & move vocabulary codec +
 * human-ELO findability classifier.
 *
 * Matches upstream CSSLab/maia3 tokenization bit-for-bit:
 * - Board mirrored vertically (rank -> 7 - rank) and colors swapped when Black is to move.
 * - 64 squares indexed as rank * 8 + file (a1=0 .. h8=63), 12 piece channels:
 *   0..5 = [P, N, B, R, Q, K] (side to move), 6..11 = [p, n, b, r, q, k] (opponent).
 * - Move vocabulary of 4,352 entries: 4,096 (from * 64 + to) + 256 pawn promotions (rank 7 -> 8).
 */

export const MAIA3_VOCAB_SIZE = 4352;
export const MAIA3_NUM_SQUARES = 64;
export const MAIA3_NUM_CHANNELS = 12;

const PIECE_CHANNEL: Record<PieceSymbol, number> = {
  p: 0,
  n: 1,
  b: 2,
  r: 3,
  q: 4,
  k: 5,
};

const PROMO_ORDER = ['q', 'r', 'b', 'n'] as const;

export interface LegalMoveSlot {
  uci: string;
  san: string;
  index: number;
}

export interface EncodedMaia3Position {
  tokens: Float32Array;
  side: Side;
  legalMoves: LegalMoveSlot[];
}

export interface MaiaMoveProb {
  uci: string;
  san: string;
  prob: number; // 0..1
}

export interface MaiaValueProbs {
  loss: number;
  draw: number;
  win: number;
  expectedScore: number; // 0..1 for side to move
}

export interface MaiaPrediction {
  fen: string;
  elo: number;
  side: Side;
  moves: MaiaMoveProb[]; // sorted descending by prob
  probByUci: Record<string, number>;
  value: MaiaValueProbs;
}

export type HumanVerdict = 'findable' | 'stretch' | 'engine_only';

export interface PracticalAlternative {
  uci: string;
  san: string;
  humanProb: number | null;
  evalGapWinProb: number;
}

export interface HumanLensAssessment {
  source: 'maia3' | 'heuristic';
  targetElo: number;
  bestMoveHumanProb: number | null; // 0..1 when Maia-3 ran
  playedMoveHumanProb: number | null; // 0..1 when Maia-3 ran
  topHumanMove: { uci: string; san: string; prob: number } | null;
  practicalAlternative: PracticalAlternative | null;
  verdict: HumanVerdict;
  summaryEn: string;
  summaryEs: string;
}

export function mirrorSquare(square: string): string {
  if (square.length !== 2) return square;
  const file = square[0];
  const rank = 9 - Number(square[1]);
  return `${file}${rank}`;
}

export function mirrorUci(uci: string): string {
  if (uci.length < 4) return uci;
  return `${mirrorSquare(uci.slice(0, 2))}${mirrorSquare(uci.slice(2, 4))}${uci.slice(4)}`;
}

function squareToIndex(sq: string): number {
  const file = sq.charCodeAt(0) - 97; // 'a' = 97 -> 0..7
  const rank = Number(sq[1]) - 1; // '1' -> 0..7
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return -1;
  return rank * 8 + file;
}

function indexToSquare(idx: number): string {
  const file = idx % 8;
  const rank = Math.floor(idx / 8);
  return `${String.fromCharCode(97 + file)}${rank + 1}`;
}

/**
 * Map a standard UCI move (e.g. "e2e4", "e7e8q", or Black's "e7e5", "e2e1q")
 * into Maia-3's 4,352-class move vocabulary index.
 */
export function uciToMaia3Index(uci: string, side: Side): number {
  const normalized = side === 'b' ? mirrorUci(uci.toLowerCase()) : uci.toLowerCase();
  if (normalized.length < 4) return -1;

  if (normalized.length >= 5) {
    const promoIdx = PROMO_ORDER.indexOf(normalized[4] as (typeof PROMO_ORDER)[number]);
    if (promoIdx < 0) return -1;
    const fileFrom = normalized.charCodeAt(0) - 97;
    const fileTo = normalized.charCodeAt(2) - 97;
    if (
      fileFrom < 0 ||
      fileFrom > 7 ||
      fileTo < 0 ||
      fileTo > 7 ||
      normalized[1] !== '7' ||
      normalized[3] !== '8'
    ) {
      return -1;
    }
    return 4096 + (fileFrom * 8 + fileTo) * 4 + promoIdx;
  }

  const fromIdx = squareToIndex(normalized.slice(0, 2));
  const toIdx = squareToIndex(normalized.slice(2, 4));
  if (fromIdx < 0 || toIdx < 0) return -1;
  return fromIdx * 64 + toIdx;
}

/**
 * Inverse decoder from Maia-3 vocabulary index (0..4351) back to UCI for `side`.
 */
export function maia3IndexToUci(idx: number, side: Side): string | null {
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAIA3_VOCAB_SIZE) return null;
  let canonical: string;
  if (idx >= 4096) {
    const offset = idx - 4096;
    const promoIdx = offset % 4;
    const pair = Math.floor(offset / 4);
    const fileFrom = Math.floor(pair / 8);
    const fileTo = pair % 8;
    canonical = `${String.fromCharCode(97 + fileFrom)}7${String.fromCharCode(97 + fileTo)}8${PROMO_ORDER[promoIdx]}`;
  } else {
    const fromIdx = Math.floor(idx / 64);
    const toIdx = idx % 64;
    canonical = `${indexToSquare(fromIdx)}${indexToSquare(toIdx)}`;
  }
  return side === 'b' ? mirrorUci(canonical) : canonical;
}

/**
 * Encode a FEN position into Maia-3's `[1, 64, 12]` token tensor and legal move indices.
 */
export function encodeFenToMaia3Tokens(fen: string): EncodedMaia3Position {
  const chess = new Chess(fen);
  const side = chess.turn();
  const tokens = new Float32Array(MAIA3_NUM_SQUARES * MAIA3_NUM_CHANNELS);

  // chess.board() iterates rank 8 (rowIdx=0) down to rank 1 (rowIdx=7), files a..h (colIdx=0..7)
  const board = chess.board();
  for (let rowIdx = 0; rowIdx < 8; rowIdx++) {
    const rank0 = 7 - rowIdx; // 0 for rank 1 .. 7 for rank 8
    for (let file0 = 0; file0 < 8; file0++) {
      const cell = board[rowIdx][file0];
      if (!cell) continue;

      const mappedRank = side === 'b' ? 7 - rank0 : rank0;
      const sqIdx = mappedRank * 8 + file0;
      const isSelf = cell.color === side;
      const channel = PIECE_CHANNEL[cell.type] + (isSelf ? 0 : 6);
      tokens[sqIdx * MAIA3_NUM_CHANNELS + channel] = 1;
    }
  }

  const legalMoves: LegalMoveSlot[] = [];
  for (const m of chess.moves({ verbose: true })) {
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    const index = uciToMaia3Index(uci, side);
    if (index >= 0) {
      legalMoves.push({ uci, san: m.san, index });
    }
  }

  return { tokens, side, legalMoves };
}

/**
 * Masked numerically stable softmax over ONLY legal moves in the position.
 */
export function softmaxLegalMoves(
  logitsMove: ArrayLike<number>,
  legalMoves: readonly LegalMoveSlot[]
): MaiaMoveProb[] {
  if (legalMoves.length === 0) return [];
  let maxLogit = -Infinity;
  for (const m of legalMoves) {
    const v = logitsMove[m.index] ?? -Infinity;
    if (v > maxLogit) maxLogit = v;
  }

  const exps = new Array<number>(legalMoves.length);
  let sumExp = 0;
  for (let i = 0; i < legalMoves.length; i++) {
    const v = logitsMove[legalMoves[i].index] ?? -Infinity;
    const e = Number.isFinite(v) ? Math.exp(v - maxLogit) : 0;
    exps[i] = e;
    sumExp += e;
  }

  const results: MaiaMoveProb[] = legalMoves.map((m, i) => ({
    uci: m.uci,
    san: m.san,
    prob: sumExp > 0 ? exps[i] / sumExp : 1 / legalMoves.length,
  }));

  results.sort((a, b) => b.prob - a.prob);
  return results;
}

/**
 * Decode Maia-3 `[loss, draw, win]` value logits for side to move.
 */
export function decodeMaiaValue(logitsValue: ArrayLike<number>): MaiaValueProbs {
  const l0 = logitsValue[0] ?? 0;
  const l1 = logitsValue[1] ?? 0;
  const l2 = logitsValue[2] ?? 0;
  const maxV = Math.max(l0, l1, l2);
  const e0 = Math.exp(l0 - maxV);
  const e1 = Math.exp(l1 - maxV);
  const e2 = Math.exp(l2 - maxV);
  const sum = e0 + e1 + e2 || 1;
  const loss = e0 / sum;
  const draw = e1 / sum;
  const win = e2 / sum;
  return { loss, draw, win, expectedScore: win + 0.5 * draw };
}

/**
 * Maia-3 was trained on Lichess ratings (600–2600). When evaluating a Chess.com
 * player, apply the empirical +360 rating offset before clamping to [600, 2600].
 */
export function adjustEloForMaia3(
  elo: number,
  platform?: 'lichess' | 'chesscom' | 'other'
): number {
  const base = Number.isFinite(elo) ? elo : 1200;
  const adjusted = platform === 'chesscom' ? base + 360 : base;
  return Math.max(600, Math.min(2600, Math.round(adjusted)));
}

function isNaturalForcingMove(fen: string, uci: string): boolean {
  try {
    const chess = new Chess(fen);
    const m = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
    if (!m) return false;
    return Boolean(m.captured || chess.inCheck() || m.isKingsideCastle() || m.isQueensideCastle());
  } catch {
    return false;
  }
}

/**
 * Combine Stockfish MultiPV lines with Maia-3 (when available) or a clean
 * deterministic heuristic to classify whether a missed best move was
 * humanly findable at the player's ELO, and whether a simpler practical alternative existed.
 */
export function evaluateHumanFindability(params: {
  fenBefore: string;
  moverSide: Side;
  playedUci: string;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  topLinesBefore: EngineLine[];
  targetElo: number;
  platform?: 'lichess' | 'chesscom' | 'other';
  maiaPrediction?: MaiaPrediction | null;
}): HumanLensAssessment {
  const {
    fenBefore,
    moverSide,
    playedUci,
    bestMoveUci,
    bestMoveSan,
    topLinesBefore,
    targetElo,
    platform,
    maiaPrediction,
  } = params;

  const effectiveElo = adjustEloForMaia3(targetElo, platform);
  const line1 = topLinesBefore[0] ?? null;
  const resolvedBestUci = bestMoveUci ?? line1?.pvUci[0] ?? null;
  const resolvedBestSan = bestMoveSan ?? line1?.pvSan[0] ?? resolvedBestUci ?? '';

  // 1. Maia-3 neural probability path (exact human ELO model)
  if (maiaPrediction && resolvedBestUci) {
    const bestProb = maiaPrediction.probByUci[resolvedBestUci] ?? 0;
    const playedProb = maiaPrediction.probByUci[playedUci] ?? 0;
    const topHuman = maiaPrediction.moves[0] ?? null;

    let practicalAlternative: PracticalAlternative | null = null;
    if (line1) {
      const win1 = scoreToSideWinProb(line1.score, moverSide);
      for (const altLine of topLinesBefore.slice(1)) {
        const altUci = altLine.pvUci[0];
        const altSan = altLine.pvSan[0];
        if (!altUci || !altSan || altUci === resolvedBestUci || altUci === playedUci) continue;
        const altProb = maiaPrediction.probByUci[altUci] ?? 0;
        const win2 = scoreToSideWinProb(altLine.score, moverSide);
        const gap = Math.max(0, win1 - win2);
        if (gap <= 4.5 && altProb >= Math.max(0.18, bestProb * 2.2)) {
          if (!practicalAlternative || altProb > (practicalAlternative.humanProb ?? 0)) {
            practicalAlternative = {
              uci: altUci,
              san: altSan,
              humanProb: altProb,
              evalGapWinProb: Number(gap.toFixed(1)),
            };
          }
        }
      }
    }

    const bestPct = Math.round(bestProb * 100);
    const verdict: HumanVerdict =
      bestProb >= 0.2 ? 'findable' : bestProb >= 0.05 ? 'stretch' : 'engine_only';

    let summaryEn: string;
    let summaryEs: string;

    if (verdict === 'findable') {
      summaryEn = `Maia-3 (${effectiveElo} ELO): ${bestPct}% of peers find ${resolvedBestSan} — realistic human miss to work on.`;
      summaryEs = `Maia-3 (${effectiveElo} ELO): el ${bestPct}% de tu nivel encuentra ${resolvedBestSan} — error humano muy aprovechable.`;
    } else if (verdict === 'stretch') {
      summaryEn = practicalAlternative
        ? `Maia-3 (${effectiveElo} ELO): ${bestPct}% find ${resolvedBestSan}, while ${Math.round((practicalAlternative.humanProb ?? 0) * 100)}% find the practical alternative ${practicalAlternative.san} (nearly equal eval).`
        : `Maia-3 (${effectiveElo} ELO): only ${bestPct}% of peers spot ${resolvedBestSan} — challenging stretch move.`;
      summaryEs = practicalAlternative
        ? `Maia-3 (${effectiveElo} ELO): solo el ${bestPct}% ve ${resolvedBestSan}, pero el ${Math.round((practicalAlternative.humanProb ?? 0) * 100)}% encuentra la alternativa práctica ${practicalAlternative.san} (casi igual de fuerte).`
        : `Maia-3 (${effectiveElo} ELO): solo el ${bestPct}% de tu nivel ve ${resolvedBestSan} — jugada exigente.`;
    } else {
      summaryEn = practicalAlternative
        ? `Maia-3 (${effectiveElo} ELO): engine subtlety (${bestPct}% find ${resolvedBestSan}); ${practicalAlternative.san} (${Math.round((practicalAlternative.humanProb ?? 0) * 100)}%) is the practical human choice.`
        : `Maia-3 (${effectiveElo} ELO): engine-only subtlety (only ${bestPct}% find ${resolvedBestSan}) — don't beat yourself up over missing this exact line.`;
      summaryEs = practicalAlternative
        ? `Maia-3 (${effectiveElo} ELO): sutileza de motor (${bestPct}% ve ${resolvedBestSan}); ${practicalAlternative.san} (${Math.round((practicalAlternative.humanProb ?? 0) * 100)}%) es la opción humana práctica.`
        : `Maia-3 (${effectiveElo} ELO): sutileza de motor (solo ${bestPct}% ve ${resolvedBestSan}) — difícil de exigir en partida real.`;
    }

    return {
      source: 'maia3',
      targetElo: effectiveElo,
      bestMoveHumanProb: bestProb,
      playedMoveHumanProb: playedProb,
      topHumanMove: topHuman,
      practicalAlternative,
      verdict,
      summaryEn,
      summaryEs,
    };
  }

  // 2. Lightweight deterministic fallback heuristic when Maia-3 is off or unavailable
  const bestIsForcing = resolvedBestUci ? isNaturalForcingMove(fenBefore, resolvedBestUci) : false;
  let practicalAlternative: PracticalAlternative | null = null;

  if (line1 && resolvedBestUci && !bestIsForcing) {
    const win1 = scoreToSideWinProb(line1.score, moverSide);
    for (const altLine of topLinesBefore.slice(1)) {
      const altUci = altLine.pvUci[0];
      const altSan = altLine.pvSan[0];
      if (!altUci || !altSan || altUci === resolvedBestUci || altUci === playedUci) continue;
      const win2 = scoreToSideWinProb(altLine.score, moverSide);
      const gap = Math.max(0, win1 - win2);
      if (gap <= 4.0 && isNaturalForcingMove(fenBefore, altUci)) {
        practicalAlternative = {
          uci: altUci,
          san: altSan,
          humanProb: null,
          evalGapWinProb: Number(gap.toFixed(1)),
        };
        break;
      }
    }
  }

  const verdict: HumanVerdict = bestIsForcing
    ? 'findable'
    : practicalAlternative
      ? 'engine_only'
      : 'stretch';

  const summaryEn = practicalAlternative
    ? `Heuristic: ${resolvedBestSan} is a quiet engine move; ${practicalAlternative.san} is a simpler forcing alternative (within ${practicalAlternative.evalGapWinProb}% win).`
    : bestIsForcing
      ? `Heuristic: ${resolvedBestSan} is a concrete forcing move (capture/check/castle) realistic to spot in a game.`
      : `Heuristic: ${resolvedBestSan} is a quiet positional/prophylactic move (enable Maia-3 for exact ELO probability).`;

  const summaryEs = practicalAlternative
    ? `Heurística: ${resolvedBestSan} es una jugada tranquila de motor; ${practicalAlternative.san} es una alternativa forzada más práctica (a ${practicalAlternative.evalGapWinProb}% win).`
    : bestIsForcing
      ? `Heurística: ${resolvedBestSan} es una jugada concreta/forzada (captura, jaque o enroque) realista de ver en partida.`
      : `Heurística: ${resolvedBestSan} es una jugada posicional tranquila (activa Maia-3 para ver el % exacto de tu ELO).`;

  return {
    source: 'heuristic',
    targetElo: effectiveElo,
    bestMoveHumanProb: null,
    playedMoveHumanProb: null,
    topHumanMove: null,
    practicalAlternative,
    verdict,
    summaryEn,
    summaryEs,
  };
}
