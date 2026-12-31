import type { GameData } from '../types/chess';
import type { Language } from '../config/i18n';
import type { MistakeEntry } from './types';

/**
 * Curated quiet & defensive club positions mixed into "No-Hint" drills when the user's
 * current game doesn't supply enough quiet positions. Every position has a clear, practical
 * best move that is NOT a forcing sacrifice — training the player to evaluate honestly
 * instead of assuming "there must be a tactic here".
 */
const CURATED_QUIET_POSITIONS: Array<{
  id: string;
  opening: string;
  phase: 'opening' | 'middlegame' | 'endgame';
  side: 'w' | 'b';
  moveNumber: number;
  fenBefore: string;
  bestMoveUci: string;
  bestMoveSan: string;
  bestLineUci?: string[];
  bestLineSan?: string[];
  drillKind: 'quiet' | 'defense';
  headlineEn: string;
  headlineEs: string;
  hintEn: string;
  hintEs: string;
}> = [
  {
    id: 'nohint:quiet-italian-castle',
    opening: 'C50 Italian Game',
    phase: 'opening',
    side: 'w',
    moveNumber: 5,
    fenBefore: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R w KQkq - 1 5',
    bestMoveUci: 'e1g1',
    bestMoveSan: 'O-O',
    drillKind: 'quiet',
    headlineEn: 'No forcing tactic exists here — calm king safety with O-O is strongest.',
    headlineEs: 'No hay táctica forzada aquí: poner el rey a salvo con O-O es lo más sólido.',
    hintEn: 'Check whether any forcing tactic exists, or if a simple developing move is best.',
    hintEs: 'Comprueba si existe alguna táctica o si una jugada tranquila de desarrollo es mejor.',
  },
  {
    id: 'nohint:defense-back-rank-luft',
    opening: 'Rook Endgame',
    phase: 'endgame',
    side: 'w',
    moveNumber: 34,
    fenBefore: '4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 34',
    bestMoveUci: 'g2g3',
    bestMoveSan: 'g3',
    drillKind: 'defense',
    headlineEn: 'Creating luft (g3 or h3) neutralizes the back-rank mate threat cleanly.',
    headlineEs: 'Dar aire al rey (g3 o h3) neutraliza la amenaza de mate en la primera fila.',
    hintEn: 'Look at your king on the first rank before pushing forward.',
    hintEs: 'Fíjate en la seguridad de tu rey en la primera fila antes de atacar.',
  },
  {
    id: 'nohint:quiet-centralize-rook',
    opening: 'D30 Queen\'s Gambit Declined',
    phase: 'middlegame',
    side: 'b',
    moveNumber: 12,
    fenBefore: 'r1bq1rk1/pppn1ppp/4pn2/3p4/2PP4/2N1PN2/PP2BPPP/R1BQ1RK1 b - - 6 8',
    bestMoveUci: 'c7c6',
    bestMoveSan: 'c6',
    drillKind: 'quiet',
    headlineEn: 'Reinforcing the d5 center with c6 (or b6) maintains a solid structure without overextending.',
    headlineEs: 'Reforzar el centro en d5 con c6 (o b6) mantiene una estructura sólida sin debilitarse.',
    hintEn: 'No immediate tactic — focus on reinforcing your central pawn chain.',
    hintEs: 'Sin táctica inmediata: céntrate en reforzar tu cadena central de peones.',
  },
];

/**
 * Extract up to 2 quiet / solid positions from the currently loaded analyzed game
 * (moves classified as `best` or `excellent` with low swing) for No-Hint interleaving.
 */
function extractQuietFromGame(game: GameData, lang: Language): MistakeEntry[] {
  const candidates = game.moves.filter(
    (m) =>
      m.ply >= 8 &&
      m.bestMoveUci &&
      m.bestMoveSan &&
      (m.quality === 'best' || m.quality === 'excellent') &&
      (m.winProbLoss ?? 0) <= 1.5 &&
      !m.san.includes('x') &&
      !m.san.includes('+')
  );
  return candidates.slice(0, 2).map((m) => ({
    id: `nohint:game:${game.id}:${m.ply}`,
    createdAt: new Date().toISOString(),
    gameId: game.id,
    gameTitle: `${game.white.name} vs ${game.black.name}`,
    opening: game.opening?.name,
    phase: m.ply <= 20 ? 'opening' : 'middlegame',
    ply: m.ply,
    moveNumber: m.moveNumber,
    side: m.color,
    playedSan: m.san,
    playedUci: m.uci,
    bestMoveSan: m.bestMoveSan!,
    bestMoveUci: m.bestMoveUci!,
    fenBefore: m.fenBefore,
    fenAfter: m.fenAfter,
    quality: 'best',
    winProbLoss: 0,
    evalBefore: '',
    evalAfter: '',
    drillKind: 'quiet',
    headline:
      lang === 'es'
        ? `Posición tranquila de tu partida: ${m.bestMoveSan} mantiene la posición con solidez.`
        : `Quiet position from your game: ${m.bestMoveSan} keeps the position solid.`,
    hint:
      lang === 'es'
        ? 'No asumas que hay sacrificio: evalúa si basta una jugada sólida de mejora.'
        : 'Do not assume a tactic exists — check if a solid improving move is best.',
    tags: [lang === 'es' ? 'Posición tranquila' : 'Quiet position'],
    practiceAttempts: 0,
    practiceSolved: 0,
  }));
}

/**
 * Build a mixed "No-Hint" drill queue interleaving real Notebook mistakes with
 * quiet/defensive positions (~1 quiet per 2 mistakes) so the student must decide
 * whether a tactic exists at all.
 */
export function buildNoHintDrillQueue(
  mistakes: MistakeEntry[],
  currentGame: GameData | null,
  lang: Language = 'en'
): MistakeEntry[] {
  const quietPool: MistakeEntry[] = [
    ...(currentGame ? extractQuietFromGame(currentGame, lang) : []),
    ...CURATED_QUIET_POSITIONS.map((p): MistakeEntry => ({
      id: p.id,
      createdAt: new Date().toISOString(),
      gameId: 'curated',
      gameTitle: p.opening,
      opening: p.opening,
      phase: p.phase,
      ply: p.moveNumber * 2,
      moveNumber: p.moveNumber,
      side: p.side,
      playedSan: p.bestMoveSan,
      playedUci: p.bestMoveUci,
      bestMoveSan: p.bestMoveSan,
      bestMoveUci: p.bestMoveUci,
      bestLineUci: p.bestLineUci,
      bestLineSan: p.bestLineSan,
      drillKind: p.drillKind,
      fenBefore: p.fenBefore,
      fenAfter: p.fenBefore,
      quality: 'best',
      winProbLoss: 0,
      evalBefore: '0.0',
      evalAfter: '0.0',
      headline: lang === 'es' ? p.headlineEs : p.headlineEn,
      hint: lang === 'es' ? p.hintEs : p.hintEn,
      tags: [
        p.drillKind === 'defense'
          ? lang === 'es'
            ? 'Defensa'
            : 'Defense'
          : lang === 'es'
            ? 'Posición tranquila'
            : 'Quiet position',
      ],
      practiceAttempts: 0,
      practiceSolved: 0,
    })),
  ];

  if (mistakes.length === 0) {
    return quietPool.slice(0, 3);
  }

  const mixed: MistakeEntry[] = [];
  let quietIdx = 0;
  for (let i = 0; i < mistakes.length; i++) {
    const m = mistakes[i];
    mixed.push({
      ...m,
      drillKind: m.drillKind ?? (m.quality === 'miss' ? 'tactic' : 'defense'),
    });
    if ((i + 1) % 2 === 1 && quietIdx < quietPool.length) {
      mixed.push(quietPool[quietIdx++]);
    }
  }
  return mixed;
}

/**
 * Determine how many player moves (1..3) a drill entry expects based on its verified PV.
 */
export function getDrillPlayerMoveTarget(entry: MistakeEntry): number {
  const pv = entry.bestLineUci;
  if (!pv || pv.length < 3) return 1;
  // 3 plies = player move 1 + opp reply + player move 2 (2 player moves)
  // 5 plies = player move 1 + opp + player 2 + opp + player 3 (3 player moves)
  if (pv.length >= 5) return 3;
  return 2;
}
