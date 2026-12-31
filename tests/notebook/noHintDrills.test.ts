import { describe, expect, it } from 'vitest';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';
import { buildNoHintDrillQueue, getDrillPlayerMoveTarget } from '../../src/notebook/noHintDrills';
import type { MistakeEntry } from '../../src/notebook/types';

function makeDummyMistake(id: string, bestLineUci?: string[]): MistakeEntry {
  return {
    id,
    createdAt: new Date().toISOString(),
    gameId: 'g1',
    gameTitle: 'A vs B',
    phase: 'middlegame',
    ply: 14,
    moveNumber: 7,
    side: 'b',
    playedSan: 'Nxe4',
    playedUci: 'f6e4',
    bestMoveSan: 'Bxd2+',
    bestMoveUci: 'b4d2',
    bestLineUci,
    fenBefore: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/1bBPP3/5N2/PP1B1PPP/RN1QK2R b KQkq - 0 7',
    fenAfter: 'r1bqk2r/pppp1ppp/2n5/2b1p3/1bBPn3/5N2/PP1B1PPP/RN1QK2R w KQkq - 0 8',
    quality: 'mistake',
    winProbLoss: 15,
    evalBefore: '+0.1',
    evalAfter: '+1.5',
    headline: 'Dropped advantage',
    tags: ['Tactic'],
    practiceAttempts: 0,
    practiceSolved: 0,
  };
}

describe('notebook/noHintDrills', () => {
  it('interleaves saved mistakes with quiet/defensive positions in No-Hint mode', () => {
    const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const queue = buildNoHintDrillQueue(
      [makeDummyMistake('m1'), makeDummyMistake('m2'), makeDummyMistake('m3')],
      game,
      'en'
    );

    expect(queue.length).toBeGreaterThan(3);
    expect(queue.some((e) => e.drillKind === 'quiet')).toBe(true);
    expect(queue.some((e) => e.id === 'm1')).toBe(true);
  });

  it('computes 1, 2, or 3 expected player moves from verified multi-ply PV', () => {
    expect(getDrillPlayerMoveTarget(makeDummyMistake('a'))).toBe(1);
    expect(getDrillPlayerMoveTarget(makeDummyMistake('b', ['b4d2', 'b1d2', 'd7d5']))).toBe(2);
    expect(
      getDrillPlayerMoveTarget(makeDummyMistake('c', ['b4d2', 'b1d2', 'd7d5', 'e4d5', 'f6d5']))
    ).toBe(3);
  });
});
