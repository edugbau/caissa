import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeSideAccuracy } from '../../src/engine/classification';
import {
  exportAnnotatedPgn,
  extractLichessGameId,
  isLikelyFen,
  parseFenToGameData,
  parsePgnToGameData,
  SAMPLE_CLUB_GAME_PGN,
  SAMPLE_OPERA_GAME_PGN,
} from '../../src/engine/lichess';
import {
  buildPgnFromChessComCallback,
  decodeChessComTcnMoves,
  extractChessComGameRef,
  fetchChessComGameByUrl,
  mapChessComGamesToSummaries,
  parseChessComOpeningName,
} from '../../src/engine/chesscom';
import { fetchLatestGameForUser } from '../../src/engine/latestGame';

describe('engine/lichess, engine/chesscom & engine/latestGame', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('extracts Lichess game IDs from various formats', () => {
    expect(extractLichessGameId('https://lichess.org/AbCd1234')).toBe('AbCd1234');
    expect(extractLichessGameId('https://lichess.org/AbCd12349999/black#24')).toBe('AbCd1234');
    expect(extractLichessGameId('AbCd1234')).toBe('AbCd1234');
    expect(extractLichessGameId('https://chess.com/game/live/123')).toBeNull();
  });

  it('parses sample PGNs with eval annotations and computes accuracy', () => {
    const club = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    expect(club.moves.length).toBeGreaterThan(30);
    expect(club.opening?.name).toBe('Italian Game');
    expect(computeSideAccuracy(club.moves, 'w')).toBeGreaterThan(60);
    expect(computeSideAccuracy(club.moves, 'b')).toBeLessThan(95);

    const opera = parsePgnToGameData(SAMPLE_OPERA_GAME_PGN, 'sample');
    expect(opera.moves[opera.moves.length - 1].san).toBe('Rd8#');
  });

  it('maps Chess.com archive games & opening slugs cleanly', () => {
    expect(
      parseChessComOpeningName('https://www.chess.com/openings/Italian-Game-Giuoco-Piano-4.c3-Nf6')
    ).toBe('Italian Game Giuoco Piano');

    const mapped = mapChessComGamesToSummaries([
      {
        url: 'https://www.chess.com/game/live/12345',
        pgn: '[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5 *',
        time_class: 'rapid',
        rated: true,
        end_time: 1700000100,
        rules: 'chess',
        eco: 'https://www.chess.com/openings/Italian-Game',
        white: { username: 'Alice', rating: 1450, result: 'win' },
        black: { username: 'Bob', rating: 1420, result: 'resigned' },
      },
      {
        url: 'https://www.chess.com/game/live/99999',
        pgn: '1. e4 e5 *',
        rules: 'chess960', // should be filtered out
        end_time: 1700000200,
      },
    ]);

    expect(mapped).toHaveLength(1);
    expect(mapped[0].id).toBe('12345');
    expect(mapped[0].platform).toBe('chesscom');
    expect(mapped[0].opening?.name).toBe('Italian Game');
    expect(mapped[0].winner).toBe('white');
  });

  it('loads standalone FEN positions and exports annotated PGN with [%eval] and [%clk]', () => {
    const fen = 'r1bqk2r/pppp1ppp/2n5/2b5/2BPP3/5N2/PPP2PPP/RNBQK2R b KQkq - 0 5';
    expect(isLikelyFen(fen)).toBe(true);
    expect(isLikelyFen('1. e4 e5 2. Nf3')).toBe(false);

    const fenGame = parseFenToGameData(fen, 'en');
    expect(fenGame.source).toBe('fen');
    expect(fenGame.initialFen).toBe(fen);
    expect(fenGame.moves).toHaveLength(0);

    const sample = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const pgnOut = exportAnnotatedPgn(sample);
    expect(pgnOut).toContain('[White "ClubPlayerA"]');
    expect(pgnOut).toContain('[%eval ');
    expect(pgnOut).toContain('7... Nxe4');
  });

  it('fetches latest Lichess game and detects userSide (white or black)', async () => {
    const ndjson = JSON.stringify({
      id: 'ab12cd34',
      speed: 'blitz',
      createdAt: 1735600000000,
      players: {
        white: { user: { name: 'OpponentA' }, rating: 1500 },
        black: { user: { name: 'DrNykterstein' }, rating: 2900 },
      },
      opening: { eco: 'C50', name: 'Italian Game' },
      moves: 'e4 e5 Nf3 Nc6',
      analysis: [{ eval: 20 }, { eval: 18 }, { eval: 22 }, { eval: 25 }],
      clocks: [30000, 30000, 29800, 29500],
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => `${ndjson}\n`,
    }) as unknown as typeof fetch;

    const result = await fetchLatestGameForUser('lichess', '@drnykterstein', 'en');
    expect(result.gameId).toBe('ab12cd34');
    expect(result.userSide).toBe('b');
    expect(result.game.moves.length).toBe(4);
    expect(result.game.white.name).toBe('OpponentA');
    expect(result.game.black.name).toBe('DrNykterstein');
  });

  it('throws clear user-not-found error on Lichess 404', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => '',
    }) as unknown as typeof fetch;

    await expect(fetchLatestGameForUser('lichess', 'nobody_999', 'en')).rejects.toThrow(
      /nobody_999/i
    );
  });

  it('fetches latest Chess.com game from archives and sets cc- prefix & userSide', async () => {
    const pgn = `[Event "Live Chess"]
[White "Hikaru"]
[Black "Challenger"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 1-0`;

    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/games/archives')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            archives: ['https://api.chess.com/pub/player/hikaru/games/2026/12'],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          games: [
            {
              url: 'https://www.chess.com/game/live/99887766',
              pgn,
              time_class: 'blitz',
              rules: 'chess',
              end_time: 1735600000,
              white: { username: 'Hikaru', rating: 3200, result: 'win' },
              black: { username: 'Challenger', rating: 2800, result: 'resigned' },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const result = await fetchLatestGameForUser('chesscom', 'hikaru', 'en');
    expect(result.gameId).toBe('cc-99887766');
    expect(result.userSide).toBe('w');
    expect(result.game.moves.length).toBe(4);
    expect(result.game.url).toBe('https://www.chess.com/game/live/99887766');
  });

  it('extracts Chess.com game refs from all URL variants and decodes TCN callback moves + clocks', async () => {
    expect(extractChessComGameRef('https://www.chess.com/game/live/191440040566')).toEqual({
      id: '191440040566',
      type: 'live',
    });
    expect(extractChessComGameRef('https://www.chess.com/game/daily/987654321')).toEqual({
      id: '987654321',
      type: 'daily',
    });
    expect(extractChessComGameRef('https://www.chess.com/analysis/game/live/191440040566?tab=review')).toEqual({
      id: '191440040566',
      type: 'live',
    });
    expect(extractChessComGameRef('https://www.chess.com/live/game/191440040566')).toEqual({
      id: '191440040566',
      type: 'live',
    });
    expect(extractChessComGameRef('https://lichess.org/AbCd1234')).toBeNull();

    // TCN decode: e2e4 (12='m', 28='C') then e7e5 (52='0', 36='K')
    const decoded = decodeChessComTcnMoves('mC0K');
    expect(decoded).toEqual([
      { from: 'e2', to: 'e4', promotion: undefined },
      { from: 'e7', to: 'e5', promotion: undefined },
    ]);

    const pgn = buildPgnFromChessComCallback({
      moveList: 'mC0K',
      moveTimestamps: '1800,1795',
      pgnHeaders: { White: 'Alice', Black: 'Bob', Result: '*' },
    });
    expect(pgn).toContain('1. e4 { [%clk 0:03:00] } e5 { [%clk 0:02:59.5] }');

    // Mock local /api/chesscom/game endpoint
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: '191440040566',
        type: 'live',
        url: 'https://www.chess.com/game/live/191440040566',
        pgn: null,
        callbackGame: {
          moveList: 'mC0K',
          moveTimestamps: '1800,1795',
          pgnHeaders: { White: 'Alice', Black: 'Bob', Result: '*' },
          typeName: 'blitz',
        },
      }),
    }) as unknown as typeof fetch;

    const loaded = await fetchChessComGameByUrl('https://www.chess.com/game/live/191440040566', 'en');
    expect(loaded.id).toBe('cc-191440040566');
    expect(loaded.source).toBe('chesscom');
    expect(loaded.moves.map((m) => m.san)).toEqual(['e4', 'e5']);
    expect(loaded.moves[0].clock).toBe('0:03:00');
  });
});
