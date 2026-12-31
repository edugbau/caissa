import { describe, expect, it } from 'vitest';
import { resolveHoveredNotation, tokenizeChessProse } from '../../src/ai/notationHover';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';

describe('ai/notationHover', () => {
  it('tokenizes EN/ES chess prose into moves and standalone squares and resolves hover annotations honestly', () => {
    const tokens = tokenizeChessProse('10.Qb3+ forks the king on f7 and the loose knight on b4.');
    expect(tokens.filter((t) => t.type !== 'text')).toEqual([
      { type: 'move', text: '10.Qb3+' },
      { type: 'square', text: 'f7' },
      { type: 'square', text: 'b4' },
    ]);

    const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const fenAfterNxe4 = game.moves[13].fenAfter; // White to move after 7...Nxe4

    // Legal move on visible board -> full from/to preview arrow + target square
    const legalHover = resolveHoveredNotation('move', '8.Bxb4', fenAfterNxe4);
    expect(legalHover).toEqual({ square: 'b4', from: 'd2', to: 'b4', label: 'Bxb4' });

    // Future move (not legal on visible board) -> honest target square pulse only, no fake arrow
    const futureHover = resolveHoveredNotation('move', '10.Qb3+', fenAfterNxe4);
    expect(futureHover).toEqual({ square: 'b3', label: 'Qb3+' });

    // Standalone square -> square pulse only (never invents a pawn arrow)
    const sqHover = resolveHoveredNotation('square', 'f7', fenAfterNxe4);
    expect(sqHover).toEqual({ square: 'f7', label: 'f7' });

    // Spanish piece notation (`8.Axb4`, `Axf7+`) resolves cleanly to real board arrows!
    const esTokens = tokenizeChessProse('Tras 8.Axb4 y Axf7+, la dama salta a b3.');
    expect(esTokens.filter((t) => t.type !== 'text')).toEqual([
      { type: 'move', text: '8.Axb4' },
      { type: 'move', text: 'Axf7+' },
      { type: 'square', text: 'b3' },
    ]);
    expect(resolveHoveredNotation('move', '8.Axb4', fenAfterNxe4)).toEqual({
      square: 'b4',
      from: 'd2',
      to: 'b4',
      label: 'Axb4',
    });
    expect(resolveHoveredNotation('move', 'Axf7+', fenAfterNxe4)).toEqual({
      square: 'f7',
      from: 'c4',
      to: 'f7',
      label: 'Axf7+',
    });
  });

  it('recognizes both solid and outlined figurine notation in interactive hover tokenizer & resolver', () => {
    const tokens = tokenizeChessProse('Play 8.♝xb4 then ♘f3 or f7');
    const moveTokens = tokens.filter((t) => t.type === 'move').map((t) => t.text);
    const squareTokens = tokens.filter((t) => t.type === 'square').map((t) => t.text);
    expect(moveTokens).toEqual(['8.♝xb4', '♘f3']);
    expect(squareTokens).toEqual(['f7']);

    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(resolveHoveredNotation('move', '♞f3', startFen)).toEqual({
      square: 'f3',
      from: 'g1',
      to: 'f3',
      label: '♞f3',
    });
    expect(resolveHoveredNotation('move', '♘f3', startFen)).toEqual({
      square: 'f3',
      from: 'g1',
      to: 'f3',
      label: '♘f3',
    });
  });
});
