import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  buildCoachContextText,
  detectLikelySacrifice,
  extractBoardFacts,
  findHangingPieces,
} from '../../src/engine/boardFacts';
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

  it('does NOT classify a defended check next to the enemy King as a sacrifice or hanging piece', () => {
    // White Queen moves to f7 giving check next to Black King on e8, protected by Bishop on c4.
    // Black King CANNOT legally capture Qxf7+, so it must NOT be flagged as a sacrifice.
    const fenBefore = 'r1bqk2r/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4';
    expect(detectLikelySacrifice(fenBefore, 'h5f7', 'w')).toBe(false);

    // Non-mate defended check: White Queen checks on g7 protected by Bishop on b2,
    // Black King on f8 can step to e8 (not checkmate) but CANNOT legally take Qxg7.
    const fenBeforeCheck = '5k2/8/8/8/8/6Q1/1B6/6K1 w - - 0 1';
    expect(detectLikelySacrifice(fenBeforeCheck, 'g3g7', 'w')).toBe(false);

    // Verify findHangingPieces also does NOT mark the defended Queen next to enemy King as hanging
    const chessAfter = new Chess(fenBeforeCheck);
    chessAfter.move('Qg7+');
    expect(chessAfter.isCheckmate()).toBe(false);
    const hanging = findHangingPieces(chessAfter);
    expect(hanging.some((h) => h.square === 'g7' && h.color === 'w' && h.piece === 'q')).toBe(false);

    // Defended Rook check next to King where enemy Queen can capture (Qxf7),
    // but White recaptures with Bishop (Bxf7) -> NOT a sacrifice
    const fenRookCheck = '4k3/3q1p2/8/8/2B5/8/5R2/6K1 w - - 0 1';
    expect(detectLikelySacrifice(fenRookCheck, 'f2f7', 'w')).toBe(false);
  });

  it('still detects genuine sacrifices (undefended King capture and lower-value legal captures)', () => {
    // Classic undefended 9.Bxf7+ where Black King CAN legally capture Kxf7
    const fenBxf7 = 'r1bqk2r/pppp1ppp/8/8/1nBPPn2/5N2/PP3PPP/RN1QK2R w KQkq - 0 9';
    expect(detectLikelySacrifice(fenBxf7, 'c4f7', 'w')).toBe(true);

    // Genuine Knight sacrifice 18.Nxg6 where Black h7 pawn can legally capture hxg6
    const fenNxg6 = '4r3/pp3pkp/2p2np1/3pNb2/1Q6/2N2P2/PP4PP/4RRK1 w - - 0 18';
    expect(detectLikelySacrifice(fenNxg6, 'e5g6', 'w')).toBe(true);

    // Pinned enemy attacker cannot legally capture -> NOT a sacrifice
    // White Rook moves to e6 defended by Pawn on d5; Black Pawn on f7 is pinned to Black King on f8 by White Rook on f1
    const fenPinned = '5k2/5p2/8/3P4/8/8/4R3/5RK1 w - - 0 1';
    expect(detectLikelySacrifice(fenPinned, 'e2e6', 'w')).toBe(false);
  });
});
