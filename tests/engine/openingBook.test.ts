import { describe, expect, it } from 'vitest';
import { parsePgnToGameData } from '../../src/engine/lichess';
import { detectOpeningFromMoves } from '../../src/engine/openingBook';

describe('engine/openingBook', () => {
  it('detects openings and exact bookPlies offline via the local CC0 ECO book', () => {
    const italian = detectOpeningFromMoves([
      'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+', 'Bd2', 'Nxe4',
    ]);
    expect(italian).toEqual({
      eco: 'C54',
      name: 'Italian Game: Classical Variation',
      bookPlies: 13,
    });

    const najdorf = detectOpeningFromMoves([
      'e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'h3',
    ]);
    expect(najdorf).toEqual({
      eco: 'B90',
      name: 'Sicilian Defense: Najdorf Variation',
      bookPlies: 10,
    });

    // PGN without [Opening] header gets auto-classified cleanly
    const barePgn = parsePgnToGameData('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 *', 'pgn');
    expect(barePgn.opening?.eco).toBe('D30');
    expect(barePgn.opening?.name).toContain("Queen's Gambit");

    // Non-standard FEN never falsely matches opening book
    expect(
      detectOpeningFromMoves(['e4'], '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')
    ).toBeNull();
  });
});
