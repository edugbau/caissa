import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatMoveSequence, formatSan } from '../src/engine/notation';
import { resolveHoveredNotation, tokenizeChessProse } from '../src/ai/notationHover';
import {
  DEFAULT_WATCH_PROFILE,
  loadWatchProfile,
  saveWatchProfile,
} from '../src/config/watchProfile';
import { fetchLatestGameForUser } from '../src/engine/latestGame';

describe('Phase 3: Global Chess Notation Formatting', () => {
  it('formats single SAN moves across EN, ES, and Figurine styles', () => {
    expect(formatSan('Nf3', 'san-en')).toBe('Nf3');
    expect(formatSan('Nf3', 'san-es')).toBe('Cf3');
    expect(formatSan('Nf3', 'figurine')).toBe('♞f3');

    expect(formatSan('8.Bxb4+', 'san-es')).toBe('8.Axb4+');
    expect(formatSan('8.Bxb4+', 'figurine')).toBe('8.♝xb4+');

    expect(formatSan('7...Qxd1#', 'san-es')).toBe('7...Dxd1#');
    expect(formatSan('7...Qxd1#', 'figurine')).toBe('7...♛xd1#');

    expect(formatSan('Nbd7', 'san-es')).toBe('Cbd7');
    expect(formatSan('Nbd7', 'figurine')).toBe('♞bd7');

    expect(formatSan('Rfe1', 'san-es')).toBe('Tfe1');
    expect(formatSan('Rfe1', 'figurine')).toBe('♜fe1');

    expect(formatSan('Kf1', 'san-es')).toBe('Rf1');
    expect(formatSan('Kf1', 'figurine')).toBe('♚f1');
  });

  it('preserves pawn moves, castling, and transforms promotions cleanly', () => {
    expect(formatSan('e4', 'san-es')).toBe('e4');
    expect(formatSan('e4', 'figurine')).toBe('e4');
    expect(formatSan('bxc6', 'san-es')).toBe('bxc6');
    expect(formatSan('bxc6', 'figurine')).toBe('bxc6');

    expect(formatSan('O-O', 'san-es')).toBe('O-O');
    expect(formatSan('O-O', 'figurine')).toBe('O-O');
    expect(formatSan('12.O-O-O', 'san-es')).toBe('12.O-O-O');
    expect(formatSan('12.O-O-O', 'figurine')).toBe('12.O-O-O');

    expect(formatSan('e8=Q+', 'san-es')).toBe('e8=D+');
    expect(formatSan('e8=Q+', 'figurine')).toBe('e8=♛+');
    expect(formatSan('axb1=N', 'san-es')).toBe('axb1=C');
    expect(formatSan('axb1=N', 'figurine')).toBe('axb1=♞');
  });

  it('formats full PV move sequences without breaking spacing or move numbers', () => {
    const pv = '8.Bxb4 Nxb4 9.Bxf7+ Kxf7 10.O-O e8=Q';
    expect(formatMoveSequence(pv, 'san-en')).toBe(pv);
    expect(formatMoveSequence(pv, 'san-es')).toBe('8.Axb4 Cxb4 9.Axf7+ Rxf7 10.O-O e8=D');
    expect(formatMoveSequence(pv, 'figurine')).toBe('8.♝xb4 ♞xb4 9.♝xf7+ ♚xf7 10.O-O e8=♛');
  });

  it('recognizes figurine notation in interactive hover tokenizer & resolver', () => {
    const tokens = tokenizeChessProse('Play 8.♝xb4 then ♘f3 or f7');
    const moveTokens = tokens.filter((t) => t.type === 'move').map((t) => t.text);
    const squareTokens = tokens.filter((t) => t.type === 'square').map((t) => t.text);
    expect(moveTokens).toEqual(['8.♝xb4', '♘f3']);
    expect(squareTokens).toEqual(['f7']);

    // Starting position: ♞f3 and ♘f3 both resolve cleanly to g1->f3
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

describe('Phase 3: WatchProfile Storage & Latest Game Fetcher', () => {
  const store = new Map<string, string>();
  const origLocalStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: origLocalStorage,
    });
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('persists and loads WatchProfile safely with fallback defaults', () => {
    expect(loadWatchProfile()).toEqual(DEFAULT_WATCH_PROFILE);

    saveWatchProfile({
      platform: 'chesscom',
      username: '  Hikaru  ',
      autoWatch: true,
    });
    expect(loadWatchProfile()).toEqual({
      platform: 'chesscom',
      username: 'Hikaru',
      autoWatch: true,
    });

    store.set('caissa:watch-profile:v1', '{broken json');
    expect(loadWatchProfile()).toEqual(DEFAULT_WATCH_PROFILE);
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
});
