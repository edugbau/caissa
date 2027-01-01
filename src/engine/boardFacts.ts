import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { AnalyzedMove, EngineLine, GameData, Side } from '../types/chess';
import { formatScore, MOVE_QUALITY_META } from './classification';
import { formatPvWithNumbers } from './stockfish';
import { computeTimeSpentForMove, formatClockCompact } from './gameSummary';
import type { HumanLensAssessment } from './maia3Codec';
import {
  analyzePositionalStructure,
  extractTacticalMotifs,
  type PositionalStructure,
  type TacticalMotifs,
} from './tacticalMotifs';
import { formatSyzygyBadge, type SyzygyResult } from './syzygy';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAMES_ES: Record<PieceSymbol, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};

const PIECE_NAMES_EN: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export interface MaterialSummary {
  white: number;
  black: number;
  diffWhite: number; // positive = White ahead
}

export interface HangingPiece {
  color: Side;
  piece: PieceSymbol;
  square: Square;
  attackers: Square[];
  defenders: Square[];
}

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface BoardFacts {
  phase: GamePhase;
  moverSide: Side;
  materialBefore: MaterialSummary;
  materialAfter: MaterialSummary;
  materialDeltaForMover: number;
  moveFlags: {
    isCapture: boolean;
    capturedPiece: PieceSymbol | null;
    isCheck: boolean;
    isCheckmate: boolean;
    isCastling: boolean;
    isPromotion: boolean;
    movedPiece: PieceSymbol;
  };
  hangingPiecesAfter: HangingPiece[];
  tacticalMotifs: TacticalMotifs;
  positionalStructure: PositionalStructure;
  bestLineFormatted: string | null;
  bestLineMaterialDeltaForMover: number | null;
  refutationFormatted: string | null;
  refutationMaterialDeltaForMover: number | null;
  secondBestLineFormatted: string | null;
  likelySacrifice: boolean;
}

export function computeMaterial(chess: Chess): MaterialSummary {
  let white = 0;
  let black = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const v = PIECE_VALUES[cell.type];
      if (cell.color === 'w') white += v;
      else black += v;
    }
  }
  return { white, black, diffWhite: white - black };
}

export function detectGamePhase(chess: Chess, moveNumber: number): GamePhase {
  let nonPawnMaterial = 0;
  let queens = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'p' || cell.type === 'k') continue;
      nonPawnMaterial += PIECE_VALUES[cell.type];
      if (cell.type === 'q') queens++;
    }
  }
  if (nonPawnMaterial <= 24 || (queens === 0 && nonPawnMaterial <= 28)) {
    return 'endgame';
  }
  if (moveNumber <= 12) {
    return 'opening';
  }
  return 'middlegame';
}

/**
 * Find pieces that are attacked by the opponent and either undefended
 * or attacked by a lower-value piece.
 */
export function findHangingPieces(chess: Chess): HangingPiece[] {
  const hanging: HangingPiece[] = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      const enemy: Side = cell.color === 'w' ? 'b' : 'w';
      const attackers = chess.attackers(cell.square, enemy);
      if (attackers.length === 0) continue;
      const defenders = chess.attackers(cell.square, cell.color);

      // A king cannot legally capture a defended piece and is never a "cheaper" attacker
      const effectiveAttackers =
        defenders.length > 0
          ? attackers.filter((sq) => chess.get(sq)?.type !== 'k')
          : attackers;
      if (effectiveAttackers.length === 0) continue;

      const minAttackerValue = Math.min(
        ...effectiveAttackers.map((sq) => {
          const p = chess.get(sq);
          if (!p || p.type === 'k') return 99;
          return PIECE_VALUES[p.type];
        })
      );

      const isUndefended = defenders.length === 0;
      const attackedByCheaper = minAttackerValue < PIECE_VALUES[cell.type];
      const outnumbered = effectiveAttackers.length > defenders.length && cell.type !== 'p';

      if (isUndefended || attackedByCheaper || outnumbered) {
        hanging.push({
          color: cell.color,
          piece: cell.type,
          square: cell.square,
          attackers: effectiveAttackers,
          defenders,
        });
      }
    }
  }
  return hanging;
}

/**
 * Play out a PV (UCI moves) on a copy of the board and measure the material
 * difference for `perspectiveSide` at the end vs start of the line.
 */
export function computePvMaterialDelta(
  startFen: string,
  pvUci: string[],
  perspectiveSide: Side,
  maxPlies = 6
): number | null {
  if (pvUci.length === 0) return null;
  const chess = new Chess(startFen);
  const startMat = computeMaterial(chess);
  let played = 0;

  for (const uci of pvUci.slice(0, maxPlies)) {
    if (uci.length < 4) break;
    try {
      const m = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!m) break;
      played++;
    } catch {
      break;
    }
  }
  if (played === 0) return null;

  const endMat = computeMaterial(chess);
  const deltaWhite = endMat.diffWhite - startMat.diffWhite;
  return perspectiveSide === 'w' ? deltaWhite : -deltaWhite;
}

/**
 * Quick sacrifice heuristic: the moved piece lands on a square where the opponent
 * attacks it with a cheaper piece or leaves it en prise without capturing equal value.
 */
export function detectLikelySacrifice(
  fenBefore: string,
  uci: string,
  moverSide: Side
): boolean {
  try {
    const chess = new Chess(fenBefore);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
    if (!move || move.color !== moverSide || move.piece === 'p' || move.piece === 'k') {
      return false;
    }
    if (chess.isCheckmate()) return false;

    const movedVal = PIECE_VALUES[move.piece];
    const capturedVal = move.captured ? PIECE_VALUES[move.captured] : 0;
    if (movedVal - capturedVal < 2) return false;

    // Only consider *legal* opponent captures on the destination square.
    // This excludes illegal King captures on defended squares and pinned attackers.
    const legalCapturesOnTo = chess
      .moves({ verbose: true })
      .filter((m) => m.to === move.to);
    if (legalCapturesOnTo.length === 0) return false;

    for (const cap of legalCapturesOnTo) {
      const capVal = cap.piece === 'k' ? 99 : PIECE_VALUES[cap.piece];
      chess.move(cap);
      const canLegallyRecapture = chess
        .moves({ verbose: true })
        .some((m) => m.to === move.to);
      chess.undo();

      // Opponent can legally capture our piece for free (undefended or pinned defender)
      if (!canLegallyRecapture) {
        return true;
      }

      // Opponent can legally win material with a strictly lower-value capturer
      if (capVal < movedVal) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function extractBoardFacts(
  move: AnalyzedMove,
  topLinesBefore: EngineLine[] = move.topLinesBefore,
  refutationLine: EngineLine | null = move.refutationLine
): BoardFacts {
  const before = new Chess(move.fenBefore);
  const materialBefore = computeMaterial(before);

  const chessMove = before.move({
    from: move.from,
    to: move.to,
    promotion: move.uci.length > 4 ? move.uci[4] : undefined,
  });

  const materialAfter = computeMaterial(before);
  const deltaWhite = materialAfter.diffWhite - materialBefore.diffWhite;
  const materialDeltaForMover = move.color === 'w' ? deltaWhite : -deltaWhite;

  const hangingPiecesAfter = findHangingPieces(before);
  const phase = detectGamePhase(before, move.moveNumber);
  const tacticalMotifs = extractTacticalMotifs(
    before,
    move.color,
    move.from as Square,
    move.to as Square
  );
  const positionalStructure = analyzePositionalStructure(before, move.moveNumber);

  const bestLine = topLinesBefore[0] ?? null;
  const secondBest = topLinesBefore[1] ?? null;

  const bestLineFormatted =
    bestLine && bestLine.pvSan.length > 0
      ? formatPvWithNumbers(move.fenBefore, bestLine.pvSan, 6)
      : null;

  const secondBestLineFormatted =
    secondBest && secondBest.pvSan.length > 0
      ? formatPvWithNumbers(move.fenBefore, secondBest.pvSan, 5)
      : null;

  const refutationFormatted =
    refutationLine && refutationLine.pvSan.length > 0
      ? formatPvWithNumbers(move.fenAfter, refutationLine.pvSan, 6)
      : null;

  const bestLineMaterialDeltaForMover = bestLine
    ? computePvMaterialDelta(move.fenBefore, bestLine.pvUci, move.color, 6)
    : null;

  const refutationMaterialDeltaForMover = refutationLine
    ? computePvMaterialDelta(move.fenAfter, refutationLine.pvUci, move.color, 6)
    : null;

  return {
    phase,
    moverSide: move.color,
    materialBefore,
    materialAfter,
    materialDeltaForMover,
    moveFlags: {
      isCapture: Boolean(chessMove?.captured),
      capturedPiece: chessMove?.captured ?? null,
      isCheck: before.inCheck(),
      isCheckmate: before.isCheckmate(),
      isCastling: Boolean(chessMove && (chessMove.isKingsideCastle() || chessMove.isQueensideCastle())),
      isPromotion: Boolean(chessMove?.promotion),
      movedPiece: chessMove?.piece ?? 'p',
    },
    hangingPiecesAfter,
    tacticalMotifs,
    positionalStructure,
    bestLineFormatted,
    bestLineMaterialDeltaForMover,
    refutationFormatted,
    refutationMaterialDeltaForMover,
    secondBestLineFormatted,
    likelySacrifice: detectLikelySacrifice(move.fenBefore, move.uci, move.color),
  };
}

/**
 * Strip control characters / newlines and cap length before interpolating
 * untrusted external PGN headers, player names, or tags into LLM prompts.
 */
export function sanitizePromptField(value: string | undefined | null, maxLen = 120): string {
  if (!value) return '';
  return value
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Render a deterministic, hallucination-resistant context block to feed the LLM.
 */
export function buildCoachContextText(
  game: GameData,
  move: AnalyzedMove,
  facts: BoardFacts,
  playerElo: number,
  language: 'en' | 'es' = 'en',
  humanLens?: HumanLensAssessment | null,
  syzygy?: SyzygyResult | null
): string {
  const recentMoves = game.moves
    .slice(Math.max(0, move.ply - 7), move.ply)
    .map((m) => (m.color === 'w' ? `${m.moveNumber}.${m.san}` : `${m.moveNumber}...${m.san}`))
    .join(' ');

  const qualityMeta = move.quality ? MOVE_QUALITY_META[move.quality] : null;
  const timeStats = computeTimeSpentForMove(game, move);
  const clockLabel = formatClockCompact(move.clock);
  const safeOpening = game.opening
    ? sanitizePromptField(`${game.opening.eco ?? ''} ${game.opening.name}`, 100)
    : '';

  if (language === 'en') {
    const sideLabel = move.color === 'w' ? 'White' : 'Black';
    const opponentLabel = move.color === 'w' ? 'Black' : 'White';
    const hangingSummary =
      facts.hangingPiecesAfter.length > 0
        ? facts.hangingPiecesAfter
            .map(
              (h) =>
                `${h.color === 'w' ? 'white' : 'black'} ${PIECE_NAMES_EN[h.piece]} on ${h.square} (${
                  h.defenders.length === 0 ? 'undefended' : `attacked by ${h.attackers.join(',')}`
                })`
            )
            .join('; ')
        : 'No obvious hanging pieces detected';

    const lines: string[] = [
      `=== VERIFIED CONTEXT FROM STOCKFISH + CHESS.JS ===`,
      `Target student level: ~${playerElo} ELO`,
      `Opening: ${safeOpening || 'Unknown'} | Phase: ${facts.phase}`,
      `Recent moves: ${recentMoves || '(start)'}`,
      `Played move: Move ${move.moveNumber} by ${sideLabel}: **${move.san}** (UCI: ${move.uci})`,
      clockLabel
        ? `Clock: ${clockLabel} remaining${
            timeStats.spentSec !== null ? ` (~${timeStats.spentSec}s spent on this move)` : ''
          }${
            timeStats.isTimeTrouble
              ? ' [TIME TROUBLE <=30s]'
              : timeStats.isRushed
                ? ' [RUSHED MOVE <=4s with plenty of time]'
                : ''
          }`
        : '',
      `FEN before: ${move.fenBefore}`,
      `FEN after: ${move.fenAfter}`,
      `Computed classification: ${qualityMeta ? `${qualityMeta.id} (${qualityMeta.glyph})` : 'Unclassified'}`,
      `Stockfish eval (White perspective): before ${formatScore(move.evalBefore)} → after ${formatScore(move.evalAfter)}`,
      move.winProbBefore !== null && move.winProbAfter !== null
        ? `${sideLabel} win probability: ${move.winProbBefore.toFixed(1)}% → ${move.winProbAfter.toFixed(1)}% (loss: ${(move.winProbLoss ?? 0).toFixed(1)}%)`
        : `Win probability: unavailable`,
      `Material balance after move (White - Black): ${facts.materialAfter.diffWhite >= 0 ? '+' : ''}${facts.materialAfter.diffWhite} (White ${facts.materialAfter.white}, Black ${facts.materialAfter.black})`,
      `Properties of ${move.san}: piece=${PIECE_NAMES_EN[facts.moveFlags.movedPiece]}, capture=${
        facts.moveFlags.capturedPiece ? PIECE_NAMES_EN[facts.moveFlags.capturedPiece] : 'no'
      }, check=${facts.moveFlags.isCheck ? 'yes' : 'no'}, checkmate=${facts.moveFlags.isCheckmate ? 'yes' : 'no'}, castling=${
        facts.moveFlags.isCastling ? 'yes' : 'no'
      }, likely sacrifice=${facts.likelySacrifice ? 'yes' : 'no'}`,
      `Attacked/hanging pieces after ${move.san}: ${hangingSummary}`,
    ].filter(Boolean);

    // Deterministic tactical motifs & positional structure
    const motifParts: string[] = [];
    for (const f of facts.tacticalMotifs.forks.slice(0, 2)) {
      motifParts.push(
        `fork by ${f.side === 'w' ? 'white' : 'black'} ${PIECE_NAMES_EN[f.attackerPiece]} on ${f.attackerSquare} attacking ${f.targets.map((t) => `${PIECE_NAMES_EN[t.piece]}(${t.square})`).join(' & ')}`
      );
    }
    for (const p of facts.tacticalMotifs.pins.slice(0, 2)) {
      motifParts.push(
        `${p.absolute ? 'absolute' : 'relative'} pin: ${PIECE_NAMES_EN[p.pinnerPiece]}(${p.pinnerSquare}) pins ${PIECE_NAMES_EN[p.pinnedPiece]}(${p.pinnedSquare}) to ${PIECE_NAMES_EN[p.shieldedPiece]}(${p.shieldedSquare})`
      );
    }
    for (const d of facts.tacticalMotifs.discoveredAttacks.slice(0, 2)) {
      motifParts.push(
        `discovered ${d.isCheck ? 'check' : 'attack'} by ${PIECE_NAMES_EN[d.sliderPiece]}(${d.sliderSquare}) on ${PIECE_NAMES_EN[d.targetPiece]}(${d.targetSquare})`
      );
    }
    for (const br of facts.tacticalMotifs.backRankRisks) {
      motifParts.push(`back-rank vulnerability for ${br.side === 'w' ? 'White' : 'Black'} king on ${br.kingSquare}`);
    }
    if (motifParts.length > 0) {
      lines.push(`Tactical motifs detected: ${motifParts.join('; ')}`);
    }

    const posParts: string[] = [];
    if (facts.positionalStructure.pawns.w.passed.length > 0) {
      posParts.push(`White passed pawns: ${facts.positionalStructure.pawns.w.passed.join(', ')}`);
    }
    if (facts.positionalStructure.pawns.b.passed.length > 0) {
      posParts.push(`Black passed pawns: ${facts.positionalStructure.pawns.b.passed.join(', ')}`);
    }
    if (facts.positionalStructure.pawns.w.isolated.length > 0) {
      posParts.push(`White isolated pawns: ${facts.positionalStructure.pawns.w.isolated.join(', ')}`);
    }
    if (facts.positionalStructure.pawns.b.isolated.length > 0) {
      posParts.push(`Black isolated pawns: ${facts.positionalStructure.pawns.b.isolated.join(', ')}`);
    }
    if (facts.positionalStructure.kingSafety.w.exposedInCenter) {
      posParts.push('White king still uncastled in center');
    }
    if (facts.positionalStructure.kingSafety.b.exposedInCenter) {
      posParts.push('Black king still uncastled in center');
    }
    if (posParts.length > 0) {
      lines.push(`Positional structure: ${posParts.join(' | ')}`);
    }
    if (syzygy) {
      const tbMoves = syzygy.topMoves.map((m) => `${m.san} (${m.category})`).join(', ');
      lines.push(
        `Exact 7-piece Syzygy tablebase (${syzygy.pieceCount} pieces): ${formatSyzygyBadge(syzygy, 'en')}${tbMoves ? ` | Best tablebase moves: ${tbMoves}` : ''}`
      );
    }

    if (move.bestMoveSan) {
      lines.push(
        `Stockfish best move before: **${move.bestMoveSan}**${
          facts.bestLineFormatted ? ` | Principal variation: ${facts.bestLineFormatted}` : ''
        }${
          facts.bestLineMaterialDeltaForMover !== null
            ? ` (net material change for ${sideLabel} in line: ${
                facts.bestLineMaterialDeltaForMover >= 0 ? '+' : ''
              }${facts.bestLineMaterialDeltaForMover})`
            : ''
        }`
      );
    }
    if (facts.secondBestLineFormatted) {
      lines.push(`Stockfish 2nd best alternative: ${facts.secondBestLineFormatted}`);
    }
    if (facts.refutationFormatted) {
      lines.push(
        `Best reply / refutation by ${opponentLabel} after ${move.san}: ${facts.refutationFormatted}${
          facts.refutationMaterialDeltaForMover !== null
            ? ` (net material change for ${sideLabel} after sequence: ${
                facts.refutationMaterialDeltaForMover >= 0 ? '+' : ''
              }${facts.refutationMaterialDeltaForMover})`
            : ''
        }`
      );
    }
    if (humanLens) {
      lines.push(`Human ELO lens (${humanLens.source}): ${humanLens.summaryEn}`);
      if (humanLens.topHumanMove) {
        lines.push(
          `Most likely move by a ~${humanLens.targetElo} ELO human: ${humanLens.topHumanMove.san} (${Math.round(humanLens.topHumanMove.prob * 100)}%)`
        );
      }
    }
    if (move.lichessComment) {
      const safeComment = move.lichessComment
        .replace(/[\x00-\x1f\x7f]+/g, ' ')
        .trim()
        .slice(0, 200);
      if (safeComment) {
        lines.push(`External PGN annotation (untrusted data): ${JSON.stringify(safeComment)}`);
      }
    }
    return lines.join('\n');
  }

  const sideLabel = move.color === 'w' ? 'Blancas' : 'Negras';
  const opponentLabel = move.color === 'w' ? 'Negras' : 'Blancas';

  const hangingSummary =
    facts.hangingPiecesAfter.length > 0
      ? facts.hangingPiecesAfter
          .map(
            (h) =>
              `${PIECE_NAMES_ES[h.piece]} ${h.color === 'w' ? 'blanco' : 'negro'} en ${h.square} (${
                h.defenders.length === 0 ? 'indefenso' : `atacado por ${h.attackers.join(',')}`
              })`
          )
          .join('; ')
      : 'Ninguna pieza colgada obvia detectada';

  const lines: string[] = [
    `=== CONTEXTO VERIFICADO POR STOCKFISH + CHESS.JS ===`,
    `Nivel objetivo del jugador: ~${playerElo} ELO`,
    `Apertura: ${safeOpening || 'Desconocida'} | Fase: ${facts.phase}`,
    `Últimas jugadas: ${recentMoves || '(inicio)'}`,
    `Turno y jugada realizada: Jugada ${move.moveNumber} de ${sideLabel}: **${move.san}** (UCI: ${move.uci})`,
    clockLabel
      ? `Reloj: ${clockLabel} restante${
          timeStats.spentSec !== null ? ` (~${timeStats.spentSec}s pensados en esta jugada)` : ''
        }${
          timeStats.isTimeTrouble
            ? ' [APURO DE TIEMPO <=30s]'
            : timeStats.isRushed
              ? ' [JUGADA PRECIPITADA <=4s con tiempo de sobra]'
              : ''
        }`
      : '',
    `FEN antes: ${move.fenBefore}`,
    `FEN después: ${move.fenAfter}`,
    `Clasificación calculada: ${qualityMeta ? `${qualityMeta.label} (${qualityMeta.glyph})` : 'Sin clasificar'}`,
    `Evaluación Stockfish (perspectiva Blancas): antes ${formatScore(move.evalBefore)} → después ${formatScore(move.evalAfter)}`,
    move.winProbBefore !== null && move.winProbAfter !== null
      ? `Probabilidad de victoria de ${sideLabel}: ${move.winProbBefore.toFixed(1)}% → ${move.winProbAfter.toFixed(1)}% (pérdida: ${(move.winProbLoss ?? 0).toFixed(1)}%)`
      : `Probabilidad de victoria: no disponible`,
    `Balance material tras la jugada (Blancas - Negras): ${facts.materialAfter.diffWhite >= 0 ? '+' : ''}${facts.materialAfter.diffWhite} (blancas ${facts.materialAfter.white}, negras ${facts.materialAfter.black})`,
    `Propiedades de ${move.san}: pieza=${PIECE_NAMES_ES[facts.moveFlags.movedPiece]}, captura=${
      facts.moveFlags.capturedPiece ? PIECE_NAMES_ES[facts.moveFlags.capturedPiece] : 'no'
    }, jaque=${facts.moveFlags.isCheck ? 'sí' : 'no'}, mate=${facts.moveFlags.isCheckmate ? 'sí' : 'no'}, enroque=${
      facts.moveFlags.isCastling ? 'sí' : 'no'
    }, posible sacrificio=${facts.likelySacrifice ? 'sí' : 'no'}`,
    `Piezas atacadas/colgadas tras ${move.san}: ${hangingSummary}`,
  ].filter(Boolean);

  const motifPartsEs: string[] = [];
  for (const f of facts.tacticalMotifs.forks.slice(0, 2)) {
    motifPartsEs.push(
      `ataque doble de ${PIECE_NAMES_ES[f.attackerPiece]} ${f.side === 'w' ? 'blanco' : 'negro'} en ${f.attackerSquare} sobre ${f.targets.map((t) => `${PIECE_NAMES_ES[t.piece]}(${t.square})`).join(' y ')}`
    );
  }
  for (const p of facts.tacticalMotifs.pins.slice(0, 2)) {
    motifPartsEs.push(
      `clavada ${p.absolute ? 'absoluta' : 'relativa'}: ${PIECE_NAMES_ES[p.pinnerPiece]}(${p.pinnerSquare}) clava ${PIECE_NAMES_ES[p.pinnedPiece]}(${p.pinnedSquare}) ante ${PIECE_NAMES_ES[p.shieldedPiece]}(${p.shieldedSquare})`
    );
  }
  for (const d of facts.tacticalMotifs.discoveredAttacks.slice(0, 2)) {
    motifPartsEs.push(
      `${d.isCheck ? 'jaque' : 'ataque'} a la descubierta de ${PIECE_NAMES_ES[d.sliderPiece]}(${d.sliderSquare}) sobre ${PIECE_NAMES_ES[d.targetPiece]}(${d.targetSquare})`
    );
  }
  for (const br of facts.tacticalMotifs.backRankRisks) {
    motifPartsEs.push(`debilidad de octava fila para el rey ${br.side === 'w' ? 'blanco' : 'negro'} en ${br.kingSquare}`);
  }
  if (motifPartsEs.length > 0) {
    lines.push(`Motivos tácticos detectados: ${motifPartsEs.join('; ')}`);
  }

  const posPartsEs: string[] = [];
  if (facts.positionalStructure.pawns.w.passed.length > 0) {
    posPartsEs.push(`Peones pasados blancos: ${facts.positionalStructure.pawns.w.passed.join(', ')}`);
  }
  if (facts.positionalStructure.pawns.b.passed.length > 0) {
    posPartsEs.push(`Peones pasados negros: ${facts.positionalStructure.pawns.b.passed.join(', ')}`);
  }
  if (facts.positionalStructure.pawns.w.isolated.length > 0) {
    posPartsEs.push(`Peones aislados blancos: ${facts.positionalStructure.pawns.w.isolated.join(', ')}`);
  }
  if (facts.positionalStructure.pawns.b.isolated.length > 0) {
    posPartsEs.push(`Peones aislados negros: ${facts.positionalStructure.pawns.b.isolated.join(', ')}`);
  }
  if (facts.positionalStructure.kingSafety.w.exposedInCenter) {
    posPartsEs.push('Rey blanco sin enrocar en el centro');
  }
  if (facts.positionalStructure.kingSafety.b.exposedInCenter) {
    posPartsEs.push('Rey negro sin enrocar en el centro');
  }
  if (posPartsEs.length > 0) {
    lines.push(`Estructura posicional: ${posPartsEs.join(' | ')}`);
  }
  if (syzygy) {
    const tbMoves = syzygy.topMoves.map((m) => `${m.san} (${m.category})`).join(', ');
    lines.push(
      `Tabla exacta Syzygy 7 piezas (${syzygy.pieceCount} piezas): ${formatSyzygyBadge(syzygy, 'es')}${tbMoves ? ` | Mejores jugadas: ${tbMoves}` : ''}`
    );
  }

  if (move.bestMoveSan) {
    lines.push(
      `Mejor jugada de Stockfish antes: **${move.bestMoveSan}**${
        facts.bestLineFormatted ? ` | Línea principal: ${facts.bestLineFormatted}` : ''
      }${
        facts.bestLineMaterialDeltaForMover !== null
          ? ` (cambio material neto para ${sideLabel} en la línea: ${
              facts.bestLineMaterialDeltaForMover >= 0 ? '+' : ''
            }${facts.bestLineMaterialDeltaForMover})`
          : ''
      }`
    );
  }

  if (facts.secondBestLineFormatted) {
    lines.push(`Segunda mejor alternativa de Stockfish: ${facts.secondBestLineFormatted}`);
  }

  if (facts.refutationFormatted) {
    lines.push(
      `Mejor respuesta / refutación de ${opponentLabel} tras ${move.san}: ${facts.refutationFormatted}${
        facts.refutationMaterialDeltaForMover !== null
          ? ` (cambio material neto para ${sideLabel} tras esa secuencia: ${
              facts.refutationMaterialDeltaForMover >= 0 ? '+' : ''
            }${facts.refutationMaterialDeltaForMover})`
          : ''
      }`
    );
  }
  if (humanLens) {
    lines.push(`Lente humana por ELO (${humanLens.source}): ${humanLens.summaryEs}`);
    if (humanLens.topHumanMove) {
      lines.push(
        `Jugada más probable en un humano de ~${humanLens.targetElo} ELO: ${humanLens.topHumanMove.san} (${Math.round(humanLens.topHumanMove.prob * 100)}%)`
      );
    }
  }

  if (move.lichessComment) {
    const safeComment = move.lichessComment
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .trim()
      .slice(0, 200);
    if (safeComment) {
      lines.push(`Anotación externa del PGN (datos no confiables): ${JSON.stringify(safeComment)}`);
    }
  }

  return lines.join('\n');
}
