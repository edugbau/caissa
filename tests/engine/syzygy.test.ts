import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSyzygyCache,
  countPiecesOnBoard,
  fetchSyzygyTablebase,
  formatSyzygyBadge,
} from '../../src/engine/syzygy';

describe('engine/syzygy', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    clearSyzygyCache();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('counts pieces on board and skips API calls when > 7 pieces remain', async () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(countPiecesOnBoard(startFen)).toBe(32);

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const res = await fetchSyzygyTablebase(startFen);
    expect(res).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fetches 7-piece Syzygy verdict, inverts opponent move categories, formats badge, and caches result', async () => {
    const endgameFen = '8/8/8/8/4k3/8/4P3/4K2R w - - 0 50';
    expect(countPiecesOnBoard(endgameFen)).toBe(4);

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        category: 'win',
        dtz: 14,
        dtm: 21,
        checkmate: false,
        stalemate: false,
        insufficient_material: false,
        moves: [
          { uci: 'h1h4', san: 'Rh4+', category: 'loss', dtz: -13, dtm: -20 },
          { uci: 'e1f2', san: 'Kf2', category: 'draw', dtz: 0, dtm: null },
        ],
      }),
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const first = await fetchSyzygyTablebase(endgameFen);
    expect(first).not.toBeNull();
    expect(first?.category).toBe('win');
    expect(first?.dtm).toBe(21);
    expect(first?.topMoves[0]).toMatchObject({ san: 'Rh4+', category: 'win', dtm: 20 });
    expect(first?.topMoves[1]).toMatchObject({ san: 'Kf2', category: 'draw' });
    expect(formatSyzygyBadge(first!, 'en')).toBe('Syzygy: WIN · DTM 21');
    expect(formatSyzygyBadge(first!, 'es')).toBe('Syzygy: GANADO · DTM 21');

    // Second call hits memory cache without another fetch
    const second = await fetchSyzygyTablebase(endgameFen);
    expect(second).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
