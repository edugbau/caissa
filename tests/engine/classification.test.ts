import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  formatScore,
  scoreToWhiteWinProb,
} from '../../src/engine/classification';
import { parsePgnToGameData, SAMPLE_OPERA_GAME_PGN } from '../../src/engine/lichess';

describe('engine/classification', () => {
  it('converts cp and mate scores cleanly to White Win%', () => {
    expect(scoreToWhiteWinProb({ type: 'cp', value: 0 })).toBeCloseTo(50, 1);
    expect(scoreToWhiteWinProb({ type: 'cp', value: 300 })).toBeGreaterThan(70);
    expect(scoreToWhiteWinProb({ type: 'cp', value: -300 })).toBeLessThan(30);
    expect(scoreToWhiteWinProb({ type: 'mate', value: 2 })).toBe(100);
    expect(scoreToWhiteWinProb({ type: 'mate', value: -1 })).toBe(0);
  });

  it('classifies best, inaccuracy, mistake, and blunder accurately', () => {
    const best = classifyMove({
      color: 'w',
      uci: 'e2e4',
      bestMoveUci: 'e2e4',
      evalBefore: { type: 'cp', value: 25 },
      evalAfter: { type: 'cp', value: 25 },
    });
    expect(best.quality).toBe('best');

    const blunder = classifyMove({
      color: 'b',
      uci: 'f6e4',
      bestMoveUci: 'b4d2',
      evalBefore: { type: 'cp', value: 5 },
      evalAfter: { type: 'cp', value: 350 },
    });
    expect(blunder.quality).toBe('blunder');
    expect(blunder.winProbLoss).toBeGreaterThan(20);
  });

  it('classifies Brilliant (!!) sacrifices and Great (!) only moves like Chess.com', () => {
    // Brilliant (!!) sacrifice with decisive gap over 2nd best
    const brilliant = classifyMove({
      color: 'w',
      uci: 'b3b8',
      bestMoveUci: 'b3b8',
      evalBefore: { type: 'mate', value: 2 },
      evalAfter: { type: 'mate', value: 1 },
      secondBestEval: { type: 'cp', value: 50 },
      isSacrifice: true,
    });
    expect(brilliant.quality).toBe('brilliant');

    // Great (!) only move maintaining a decisive advantage
    const great = classifyMove({
      color: 'w',
      uci: 'd1b3',
      bestMoveUci: 'd1b3',
      evalBefore: { type: 'cp', value: 320 },
      evalAfter: { type: 'cp', value: 320 },
      secondBestEval: { type: 'cp', value: 40 },
    });
    expect(great.quality).toBe('great');
  });

  it('formats centipawn and mate scores', () => {
    expect(formatScore({ type: 'cp', value: 145 })).toBe('+1.5');
    expect(formatScore({ type: 'cp', value: -230 })).toBe('-2.3');
    expect(formatScore({ type: 'mate', value: 3 })).toBe('M3');
    expect(formatScore({ type: 'mate', value: -2 })).toBe('-M2');
    expect(formatScore({ type: 'mate', value: 0, winner: 'w' })).toBe('#');
    expect(formatScore({ type: 'mate', value: 0, winner: 'b' })).toBe('#');
  });

  it('classifies delivering checkmate ([%eval #0]) as best with 0% win loss for both White and Black', () => {
    const opera = parsePgnToGameData(SAMPLE_OPERA_GAME_PGN, 'sample');
    const mateMove = opera.moves[opera.moves.length - 1];
    expect(mateMove.san).toBe('Rd8#');
    expect(mateMove.evalAfter).toEqual({ type: 'mate', value: 0, winner: 'w' });
    expect(mateMove.quality).toBe('best');
    expect(mateMove.winProbAfter).toBe(100);
    expect(mateMove.winProbLoss).toBe(0);
    expect(scoreToWhiteWinProb(mateMove.evalAfter!)).toBe(100);

    // Fool's mate delivered by Black (2...Qh4#)
    const foolsMate = parsePgnToGameData(
      '1. f3 { [%eval -0.50] } 1... e5 { [%eval -0.50] } 2. g4 { [%eval #-1] } 2... Qh4# { [%eval #0] } 0-1',
      'pgn'
    );
    const blackMate = foolsMate.moves[foolsMate.moves.length - 1];
    expect(blackMate.san).toBe('Qh4#');
    expect(blackMate.evalAfter).toEqual({ type: 'mate', value: 0, winner: 'b' });
    expect(blackMate.quality).toBe('best');
    expect(blackMate.winProbAfter).toBe(100);
    expect(blackMate.winProbLoss).toBe(0);
    expect(scoreToWhiteWinProb(blackMate.evalAfter!)).toBe(0);
  });
});
