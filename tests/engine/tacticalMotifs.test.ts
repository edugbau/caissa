import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  analyzePositionalStructure,
  detectBackRankRisks,
  detectDiscoveredAttacks,
  detectForks,
  detectPins,
} from '../../src/engine/tacticalMotifs';
import { buildCoachContextText, extractBoardFacts } from '../../src/engine/boardFacts';
import { parsePgnToGameData } from '../../src/engine/lichess';

describe('engine/tacticalMotifs', () => {
  it('detects forks attacking king and rook simultaneously', () => {
    // White knight on c7 forks Black king on e8 and rook on a8
    const chess = new Chess('r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1');
    const forks = detectForks(chess);
    expect(forks).toHaveLength(1);
    expect(forks[0].attackerSquare).toBe('c7');
    expect(forks[0].targets.map((t) => t.square).sort()).toEqual(['a8', 'e8']);
  });

  it('detects absolute pins to the king and relative pins to the queen', () => {
    // White bishop on b5 pins Black knight on c6 to king on e8; White rook on d1 pins Black knight on d5 to queen on d8
    const chess = new Chess('3qk3/8/2n5/1B1n4/8/8/8/3RK3 b - - 0 1');
    const pins = detectPins(chess);
    const absPin = pins.find((p) => p.pinnedSquare === 'c6');
    const relPin = pins.find((p) => p.pinnedSquare === 'd5');

    expect(absPin).toBeDefined();
    expect(absPin?.absolute).toBe(true);
    expect(absPin?.pinnerSquare).toBe('b5');
    expect(absPin?.shieldedSquare).toBe('e8');

    expect(relPin).toBeDefined();
    expect(relPin?.absolute).toBe(false);
    expect(relPin?.pinnerSquare).toBe('d1');
    expect(relPin?.shieldedSquare).toBe('d8');
  });

  it('detects discovered checks when a blocking piece vacates a ray', () => {
    // White rook on e1, White bishop moves from e4 to b7 uncovering discovered check on e8
    const chessAfter = new Chess('4k3/1B6/8/8/8/8/8/4R1K1 b - - 0 1');
    const discovered = detectDiscoveredAttacks(chessAfter, 'w', 'e4', 'b7');
    expect(discovered).toHaveLength(1);
    expect(discovered[0]).toMatchObject({
      side: 'w',
      sliderSquare: 'e1',
      sliderPiece: 'r',
      targetSquare: 'e8',
      targetPiece: 'k',
      isCheck: true,
    });
  });

  it('detects back-rank mate vulnerability when king is boxed in by own pawns', () => {
    const chess = new Chess('4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 34');
    const risks = detectBackRankRisks(chess);
    expect(risks.map((r) => r.side).sort()).toEqual(['b', 'w']);
  });

  it('detects passed, isolated, doubled pawns and uncastled center king, and injects them into Coach context', () => {
    // White has a passed pawn on d6, isolated/doubled pawns on a2 & a4, and king still on e1 at move 12
    const chess = new Chess('r4rk1/5ppp/3P4/8/P7/8/P4PPP/R3K2R w KQ - 0 12');
    const pos = analyzePositionalStructure(chess, 12);
    expect(pos.pawns.w.passed).toContain('d6');
    expect(pos.pawns.w.isolated).toEqual(expect.arrayContaining(['a2', 'a4', 'd6']));
    expect(pos.pawns.w.doubledFiles).toEqual(['a']);
    expect(pos.kingSafety.w.exposedInCenter).toBe(true);
    expect(pos.kingSafety.b.castled).toBe(true);
    expect(pos.kingSafety.b.pawnShieldCount).toBe(3);

    // Ensure extractBoardFacts + buildCoachContextText surfaces motifs cleanly
    const game = parsePgnToGameData(
      '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 b5 5. Bb3 Nf6 6. O-O Be7 7. Re1 d6 8. c3 O-O 9. h3 Na5 10. Bc2 c5 *',
      'pgn'
    );
    const facts = extractBoardFacts(game.moves[game.moves.length - 1]);
    expect(facts.positionalStructure.kingSafety.w.castled).toBe(true);
    const ctx = buildCoachContextText(game, game.moves[game.moves.length - 1], facts, 1400, 'en');
    expect(ctx).toContain('VERIFIED CONTEXT FROM STOCKFISH');
  });
});
