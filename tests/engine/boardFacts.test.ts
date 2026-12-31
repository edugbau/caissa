import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { buildCoachContextText, extractBoardFacts, findHangingPieces } from '../../src/engine/boardFacts';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';

describe('engine/boardFacts', () => {
  it('extracts deterministic board facts and coach context text', () => {
    const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const blunderMove = game.moves[13]; // 7...Nxe4
    const facts = extractBoardFacts(blunderMove);

    expect(facts.moverSide).toBe('b');
    expect(facts.moveFlags.isCapture).toBe(true);
    expect(facts.moveFlags.capturedPiece).toBe('p');
    expect(facts.materialDeltaForMover).toBe(1);

    const contextEn = buildCoachContextText(game, blunderMove, facts, 1200, 'en');
    expect(contextEn).toContain('VERIFIED CONTEXT FROM STOCKFISH');
    expect(contextEn).toContain('Nxe4');
    expect(contextEn).toContain('~1200 ELO');

    const contextEs = buildCoachContextText(game, blunderMove, facts, 1200, 'es');
    expect(contextEs).toContain('CONTEXTO VERIFICADO POR STOCKFISH');
  });

  it('detects undefended hanging pieces accurately', () => {
    // Black knight on e4 attacked by White queen on e2 with no defenders
    const chess = new Chess('r1bqkb1r/pppp1ppp/2n5/8/4n3/8/PPPPQPPP/RNB1KBNR w KQkq - 0 4');
    const hanging = findHangingPieces(chess);
    expect(hanging.some((h) => h.square === 'e4' && h.color === 'b' && h.piece === 'n')).toBe(true);
  });
});
