import { describe, expect, it } from 'vitest';
import { buildKnightArrowSvg, isKnightVector } from '../../src/components/board/BoardAnnotationsOverlay';
import { buildSyncedArrows } from '../../src/components/board/ChessBoardPanel';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';

describe('board/annotations', () => {
  it('only draws arrows legal for the side to move on displayFen', () => {
    // Position after 7...Nxe4: it is WHITE to move
    const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const fenAfterNxe4 = game.moves[13].fenAfter;

    const shapes = buildSyncedArrows(
      fenAfterNxe4,
      [
        // Legal White move (8.Bxb4)
        { multipv: 1, score: { type: 'cp', value: 150 }, depth: 14, pvUci: ['d2b4'], pvSan: ['Bxb4'] },
        // Stale Black move from previous ply (7...Bxd2+) — MUST be rejected!
        { multipv: 2, score: { type: 'cp', value: 10 }, depth: 14, pvUci: ['b4d2'], pvSan: ['Bxd2+'] },
      ],
      3,
      null
    );

    expect(shapes).toHaveLength(1);
    expect(shapes[0].orig).toBe('d2');
    expect(shapes[0].dest).toBe('b4');
    expect(shapes[0].brush).toBe('paleBlue');
  });

  it('detects knight vectors and generates rounded L-shaped SVG geometry', () => {
    expect(isKnightVector('c6', 'b4')).toBe(true);
    expect(isKnightVector('g1', 'f3')).toBe(true);
    expect(isKnightVector('b3', 'f7')).toBe(false);
    expect(isKnightVector('d2', 'b4')).toBe(false);

    const geom = buildKnightArrowSvg(250, 250, 150, 450, 14, 20);
    expect(geom.pathD).toContain(' Q '); // smooth quadratic elbow
    expect(geom.headPoints.split(' ')).toHaveLength(3);
  });
});
