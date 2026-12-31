import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { Side } from '../types/chess';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export interface TacticalFork {
  side: Side;
  attackerSquare: Square;
  attackerPiece: PieceSymbol;
  targets: Array<{ square: Square; piece: PieceSymbol }>;
}

export interface TacticalPin {
  /** Side delivering the pin */
  pinnerSide: Side;
  pinnerSquare: Square;
  pinnerPiece: 'b' | 'r' | 'q';
  pinnedSquare: Square;
  pinnedPiece: PieceSymbol;
  shieldedSquare: Square;
  shieldedPiece: PieceSymbol;
  absolute: boolean;
}

export interface DiscoveredAttack {
  side: Side;
  sliderSquare: Square;
  sliderPiece: 'b' | 'r' | 'q';
  targetSquare: Square;
  targetPiece: PieceSymbol;
  isCheck: boolean;
}

export interface BackRankRisk {
  side: Side;
  kingSquare: Square;
}

export interface TacticalMotifs {
  forks: TacticalFork[];
  pins: TacticalPin[];
  discoveredAttacks: DiscoveredAttack[];
  backRankRisks: BackRankRisk[];
}

export interface PawnStructureSide {
  passed: Square[];
  isolated: Square[];
  doubledFiles: string[];
}

export interface KingSafetySide {
  kingSquare: Square | null;
  castled: boolean;
  exposedInCenter: boolean;
  pawnShieldCount: number;
  openFilesNearKing: string[];
}

export interface PositionalStructure {
  pawns: { w: PawnStructureSide; b: PawnStructureSide };
  kingSafety: { w: KingSafetySide; b: KingSafetySide };
}

function sqToCoords(sq: Square): [number, number] {
  return [sq.charCodeAt(0) - 97, parseInt(sq[1], 10) - 1];
}

function coordsToSq(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

function stepDirection(from: Square, to: Square): [number, number] | null {
  const [f1, r1] = sqToCoords(from);
  const [f2, r2] = sqToCoords(to);
  const df = f2 - f1;
  const dr = r2 - r1;
  if (df === 0 && dr === 0) return null;
  if (df === 0) return [0, Math.sign(dr)];
  if (dr === 0) return [Math.sign(df), 0];
  if (Math.abs(df) === Math.abs(dr)) return [Math.sign(df), Math.sign(dr)];
  return null;
}

function sliderMatchesDir(piece: PieceSymbol, df: number, dr: number): boolean {
  const diagonal = df !== 0 && dr !== 0;
  if (piece === 'q') return true;
  if (piece === 'b') return diagonal;
  if (piece === 'r') return !diagonal;
  return false;
}

/**
 * Find forks on the current board: any piece attacking >= 2 valuable/undefended enemy pieces
 * (including enemy king, higher-value pieces, or undefended non-king pieces).
 */
export function detectForks(chess: Chess): TacticalFork[] {
  const forks: TacticalFork[] = [];
  const board = chess.board();

  // Map attackerSquare -> valuable targets it currently attacks
  const targetsByAttacker = new Map<
    Square,
    { side: Side; piece: PieceSymbol; targets: Array<{ square: Square; piece: PieceSymbol }> }
  >();

  for (const row of board) {
    for (const cell of row) {
      if (!cell) continue;
      const enemy: Side = cell.color === 'w' ? 'b' : 'w';
      const attackers = chess.attackers(cell.square, enemy);
      if (attackers.length === 0) continue;
      const defenders = chess.attackers(cell.square, cell.color);

      for (const atkSq of attackers) {
        const atk = chess.get(atkSq);
        if (!atk || atk.type === 'k') continue;

        const isValuableTarget =
          cell.type === 'k' ||
          PIECE_VALUES[cell.type] > PIECE_VALUES[atk.type] ||
          (cell.type !== 'p' && defenders.length === 0);

        if (!isValuableTarget) continue;

        const entry = targetsByAttacker.get(atkSq);
        if (entry) {
          entry.targets.push({ square: cell.square, piece: cell.type });
        } else {
          targetsByAttacker.set(atkSq, {
            side: atk.color,
            piece: atk.type,
            targets: [{ square: cell.square, piece: cell.type }],
          });
        }
      }
    }
  }

  for (const [attackerSquare, data] of targetsByAttacker.entries()) {
    if (data.targets.length >= 2) {
      forks.push({
        side: data.side,
        attackerSquare,
        attackerPiece: data.piece,
        targets: data.targets,
      });
    }
  }

  return forks;
}

/**
 * Detect absolute pins (to the king) and high-value relative pins (to queen or rook).
 */
export function detectPins(chess: Chess): TacticalPin[] {
  const pins: TacticalPin[] = [];
  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || (cell.type !== 'b' && cell.type !== 'r' && cell.type !== 'q')) continue;
      const [f0, r0] = sqToCoords(cell.square);
      const enemy: Side = cell.color === 'w' ? 'b' : 'w';

      for (const [df, dr] of dirs) {
        if (!sliderMatchesDir(cell.type, df, dr)) continue;

        let firstEnemy: { square: Square; piece: PieceSymbol } | null = null;
        for (let step = 1; step < 8; step++) {
          const sq = coordsToSq(f0 + df * step, r0 + dr * step);
          if (!sq) break;
          const p = chess.get(sq);
          if (!p) continue;
          if (p.color === cell.color) break;

          if (!firstEnemy) {
            if (p.type === 'k') break;
            firstEnemy = { square: sq, piece: p.type };
          } else {
            const isAbsolute = p.type === 'k';
            const isRelative =
              !isAbsolute &&
              (p.type === 'q' || p.type === 'r') &&
              PIECE_VALUES[p.type] > PIECE_VALUES[firstEnemy.piece] &&
              PIECE_VALUES[p.type] >= PIECE_VALUES[cell.type];

            if (isAbsolute || isRelative) {
              // Ensure the pinned piece is genuinely of the enemy side
              if (p.color === enemy) {
                pins.push({
                  pinnerSide: cell.color,
                  pinnerSquare: cell.square,
                  pinnerPiece: cell.type,
                  pinnedSquare: firstEnemy.square,
                  pinnedPiece: firstEnemy.piece,
                  shieldedSquare: sq,
                  shieldedPiece: p.type,
                  absolute: isAbsolute,
                });
              }
            }
            break;
          }
        }
      }
    }
  }

  return pins;
}

/**
 * Detect discovered attacks/checks created specifically by vacating `movedFrom` -> `movedTo`.
 */
export function detectDiscoveredAttacks(
  chessAfter: Chess,
  moverSide: Side,
  movedFrom: Square,
  movedTo: Square
): DiscoveredAttack[] {
  const discovered: DiscoveredAttack[] = [];
  const enemy: Side = moverSide === 'w' ? 'b' : 'w';
  const [f0, r0] = sqToCoords(movedFrom);
  const movedRay = stepDirection(movedFrom, movedTo);

  const pairs: Array<[number, number]> = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];

  for (const [df, dr] of pairs) {
    // If the moved piece stayed on the exact same line, it did not uncover this ray
    if (
      movedRay &&
      ((movedRay[0] === df && movedRay[1] === dr) ||
        (movedRay[0] === -df && movedRay[1] === -dr))
    ) {
      continue;
    }

    // Ray scan in both opposite directions from `movedFrom`
    const scanRay = (sdf: number, sdr: number) => {
      for (let step = 1; step < 8; step++) {
        const sq = coordsToSq(f0 + sdf * step, r0 + sdr * step);
        if (!sq) return null;
        const p = chessAfter.get(sq);
        if (p) return { square: sq, color: p.color, piece: p.type };
      }
      return null;
    };

    const a = scanRay(df, dr);
    const b = scanRay(-df, -dr);
    if (!a || !b) continue;

    const checkPair = (
      slider: { square: Square; color: Side; piece: PieceSymbol },
      target: { square: Square; color: Side; piece: PieceSymbol }
    ) => {
      if (slider.color !== moverSide || target.color !== enemy) return;
      if (slider.piece !== 'b' && slider.piece !== 'r' && slider.piece !== 'q') return;
      if (!sliderMatchesDir(slider.piece, df, dr)) return;

      const isCheck = target.piece === 'k';
      const defenders = chessAfter.attackers(target.square, enemy);
      const isValuable =
        isCheck ||
        PIECE_VALUES[target.piece] > PIECE_VALUES[slider.piece] ||
        (target.piece !== 'p' && defenders.length === 0);

      if (isValuable) {
        discovered.push({
          side: moverSide,
          sliderSquare: slider.square,
          sliderPiece: slider.piece,
          targetSquare: target.square,
          targetPiece: target.piece,
          isCheck,
        });
      }
    };

    checkPair(a, b);
    checkPair(b, a);
  }

  return discovered;
}

/**
 * Detect classic back-rank mate vulnerability: king on back rank boxed in by own pawns
 * while opponent still has at least one rook or queen.
 */
export function detectBackRankRisks(chess: Chess): BackRankRisk[] {
  const risks: BackRankRisk[] = [];
  const majorCount = { w: 0, b: 0 };
  const kings: { w: Square | null; b: Square | null } = { w: null, b: null };

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.type === 'k') kings[cell.color] = cell.square;
      if (cell.type === 'r' || cell.type === 'q') majorCount[cell.color] += 1;
    }
  }

  for (const side of ['w', 'b'] as const) {
    const kSq = kings[side];
    const enemy: Side = side === 'w' ? 'b' : 'w';
    if (!kSq || majorCount[enemy] === 0) continue;

    const [kf, kr] = sqToCoords(kSq);
    const backRank = side === 'w' ? 0 : 7;
    if (kr !== backRank) continue;

    const escapeRank = side === 'w' ? 1 : 6;
    let blockedCount = 0;
    let totalEscapeSquares = 0;
    for (let df = -1; df <= 1; df++) {
      const sq = coordsToSq(kf + df, escapeRank);
      if (!sq) continue;
      totalEscapeSquares += 1;
      const p = chess.get(sq);
      if (p && p.color === side && p.type === 'p') {
        blockedCount += 1;
      }
    }

    if (totalEscapeSquares >= 2 && blockedCount === totalEscapeSquares) {
      risks.push({ side, kingSquare: kSq });
    }
  }

  return risks;
}

/**
 * Analyze deterministic pawn structure (passed, isolated, doubled) and king safety for both sides.
 */
export function analyzePositionalStructure(
  chess: Chess,
  moveNumber: number
): PositionalStructure {
  const pawnsBySide: Record<Side, Array<{ sq: Square; file: number; rank: number }>> = {
    w: [],
    b: [],
  };
  const kings: Record<Side, Square | null> = { w: null, b: null };

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const [file, rank] = sqToCoords(cell.square);
      if (cell.type === 'p') {
        pawnsBySide[cell.color].push({ sq: cell.square, file, rank });
      } else if (cell.type === 'k') {
        kings[cell.color] = cell.square;
      }
    }
  }

  const analyzePawns = (side: Side): PawnStructureSide => {
    const mine = pawnsBySide[side];
    const enemy = pawnsBySide[side === 'w' ? 'b' : 'w'];
    const myFiles = new Map<number, number>();
    for (const p of mine) {
      myFiles.set(p.file, (myFiles.get(p.file) ?? 0) + 1);
    }

    const passed: Square[] = [];
    const isolated: Square[] = [];
    const doubledFiles: string[] = [];

    for (const [f, count] of myFiles.entries()) {
      if (count >= 2) doubledFiles.push(FILES[f]);
    }
    doubledFiles.sort();

    for (const p of mine) {
      const hasAdjFriendly = myFiles.has(p.file - 1) || myFiles.has(p.file + 1);
      if (!hasAdjFriendly) isolated.push(p.sq);

      const blockedByEnemy = enemy.some((ep) => {
        if (Math.abs(ep.file - p.file) > 1) return false;
        return side === 'w' ? ep.rank > p.rank : ep.rank < p.rank;
      });
      if (!blockedByEnemy) passed.push(p.sq);
    }

    return { passed, isolated, doubledFiles };
  };

  const analyzeKing = (side: Side): KingSafetySide => {
    const kSq = kings[side];
    if (!kSq) {
      return {
        kingSquare: null,
        castled: false,
        exposedInCenter: false,
        pawnShieldCount: 0,
        openFilesNearKing: [],
      };
    }

    const [kf, kr] = sqToCoords(kSq);
    const homeRank = side === 'w' ? 0 : 7;
    const castled = kr === homeRank && (kf <= 2 || kf >= 6);
    const exposedInCenter = moveNumber >= 9 && kr === homeRank && kf >= 3 && kf <= 5;

    let pawnShieldCount = 0;
    const openFilesNearKing: string[] = [];
    const shieldRanks = side === 'w' ? [1, 2] : [6, 5];

    for (let df = -1; df <= 1; df++) {
      const f = kf + df;
      if (f < 0 || f > 7) continue;
      const hasShieldPawn = pawnsBySide[side].some(
        (p) => p.file === f && (p.rank === shieldRanks[0] || p.rank === shieldRanks[1])
      );
      if (hasShieldPawn) {
        pawnShieldCount += 1;
      } else {
        openFilesNearKing.push(FILES[f]);
      }
    }

    return {
      kingSquare: kSq,
      castled,
      exposedInCenter,
      pawnShieldCount,
      openFilesNearKing,
    };
  };

  return {
    pawns: { w: analyzePawns('w'), b: analyzePawns('b') },
    kingSafety: { w: analyzeKing('w'), b: analyzeKing('b') },
  };
}

export function extractTacticalMotifs(
  chessAfter: Chess,
  moverSide: Side,
  movedFrom: Square,
  movedTo: Square
): TacticalMotifs {
  return {
    forks: detectForks(chessAfter),
    pins: detectPins(chessAfter),
    discoveredAttacks: detectDiscoveredAttacks(chessAfter, moverSide, movedFrom, movedTo),
    backRankRisks: detectBackRankRisks(chessAfter),
  };
}
