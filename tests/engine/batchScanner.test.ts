import { describe, expect, it } from 'vitest';
import { scanRecentGames } from '../../src/engine/batchScanner';
import { clearEvalCacheMemory } from '../../src/engine/evalCache';
import { parsePgnToGameData } from '../../src/engine/lichess';
import type { MaiaPrediction } from '../../src/engine/maia3Codec';

describe('engine/batchScanner', () => {
  it('scans multiple games, detects opening leaks, clock habits, and prioritizes Maia-3 findable mistakes', async () => {
    clearEvalCacheMemory();

    // Game 1: Italian Game with a rushed opening blunder by Alice (White) on 4.Ke2
    const pgn1 = `[White "Alice"]
[Black "Opponent1"]
[WhiteElo "1200"]
[Result "0-1"]
[Opening "Italian Game"]

1. e4 { [%eval 0.2] [%clk 0:05:00] } 1... e5 { [%eval 0.2] [%clk 0:05:00] }
2. Nf3 { [%eval 0.25] [%clk 0:04:59] } 2... Nc6 { [%eval 0.25] [%clk 0:04:58] }
3. Bc4 { [%eval 0.2] [%clk 0:04:58] } 3... Bc5 { [%eval 0.2] [%clk 0:04:57] }
4. Ke2 { [%eval -2.9] [%clk 0:04:56] } 4... Nf6 { [%eval -2.8] [%clk 0:04:50] }
5. d3 { [%eval -2.7] [%clk 0:04:40] } 5... d6 { [%eval -2.7] [%clk 0:04:40] } 0-1`;

    // Game 2: Another Italian Game with a time-trouble blunder by Alice on 5.Kf1
    const pgn2 = `[White "Alice"]
[Black "Opponent2"]
[WhiteElo "1210"]
[Result "0-1"]
[Opening "Italian Game"]

1. e4 { [%eval 0.2] [%clk 0:05:00] } 1... e5 { [%eval 0.2] [%clk 0:05:00] }
2. Nf3 { [%eval 0.25] [%clk 0:04:50] } 2... Nc6 { [%eval 0.25] [%clk 0:04:50] }
3. Bc4 { [%eval 0.2] [%clk 0:04:40] } 3... Nf6 { [%eval 0.2] [%clk 0:04:40] }
4. d3 { [%eval 0.15] [%clk 0:00:25] } 4... Bc5 { [%eval 0.15] [%clk 0:04:30] }
5. Kf1 { [%eval -2.4] [%clk 0:00:18] } 5... O-O { [%eval -2.4] [%clk 0:04:20] } 0-1`;

    const game1 = { ...parsePgnToGameData(pgn1, 'pgn'), id: 'g1' };
    const game2 = { ...parsePgnToGameData(pgn2, 'pgn'), id: 'g2' };

    const fakePool = {
      async analyzePosition(_fen: string, opts?: { depth?: number; multipv?: number }) {
        const depth = opts?.depth ?? 11;
        return [
          { multipv: 1, depth, score: { type: 'cp' as const, value: 25 }, pvUci: ['c2c3'], pvSan: ['c3'] },
          { multipv: 2, depth, score: { type: 'cp' as const, value: 20 }, pvUci: ['e1g1'], pvSan: ['O-O'] },
        ];
      },
    };

    const fakeMaia = async (fen: string, elo: number): Promise<MaiaPrediction> => ({
      fen,
      elo,
      side: 'w',
      moves: [{ uci: 'c2c3', san: 'c3', prob: 0.65 }],
      probByUci: { c2c3: 0.65, e1g1: 0.25 },
      value: { loss: 0.3, draw: 0.3, win: 0.4, expectedScore: 0.55 },
    });

    const report = await scanRecentGames({
      platform: 'lichess',
      username: 'Alice',
      games: [
        { game: game1, userSide: 'w', userRating: 1200 },
        { game: game2, userSide: 'w', userRating: 1210 },
      ],
      targetElo: 1200,
      useMaia3: true,
      pool: fakePool,
      maiaPredictor: fakeMaia,
      useCache: false,
    });

    expect(report.gamesScanned).toBe(2);
    expect(report.usedMaia3).toBe(true);
    expect(report.totalMistakes).toBe(2);
    expect(report.findableMistakes).toBe(2);
    expect(report.openingLeaks).toHaveLength(1);
    expect(report.openingLeaks[0].opening).toBe('Italian Game');
    expect(report.openingLeaks[0].gamesAffected).toBe(2);
    expect(report.clockHabits.rushedMistakes).toBe(1);
    expect(report.clockHabits.timeTroubleMistakes).toBe(1);
    expect(report.topEntries).toHaveLength(2);
    expect(report.topEntries[0].tags).toContain('Human-findable');
  });
});
