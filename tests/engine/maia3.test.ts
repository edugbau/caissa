import { describe, expect, it } from 'vitest';
import { buildCoachContextText, extractBoardFacts } from '../../src/engine/boardFacts';
import { parsePgnToGameData } from '../../src/engine/lichess';
import {
  adjustEloForMaia3,
  decodeMaiaValue,
  encodeFenToMaia3Tokens,
  evaluateHumanFindability,
  MAIA3_NUM_CHANNELS,
  MAIA3_NUM_SQUARES,
  MAIA3_VOCAB_SIZE,
  maia3IndexToUci,
  mirrorSquare,
  mirrorUci,
  softmaxLegalMoves,
  uciToMaia3Index,
  type MaiaPrediction,
} from '../../src/engine/maia3Codec';

describe('engine/maia3Codec', () => {
  it('mirrors squares/UCIs and roundtrips standard + promotion indices across all 4,352 classes', () => {
    expect(mirrorSquare('e2')).toBe('e7');
    expect(mirrorSquare('a1')).toBe('a8');
    expect(mirrorUci('e7e5')).toBe('e2e4');
    expect(mirrorUci('a2b1q')).toBe('a7b8q');

    // Standard White move e2e4: e2 = rank 1, file 4 -> 12; e4 = rank 3, file 4 -> 28
    const e2e4Idx = uciToMaia3Index('e2e4', 'w');
    expect(e2e4Idx).toBe(12 * 64 + 28);
    expect(maia3IndexToUci(e2e4Idx, 'w')).toBe('e2e4');

    // Standard Black move e7e5 mirrors to e2e4
    expect(uciToMaia3Index('e7e5', 'b')).toBe(e2e4Idx);
    expect(maia3IndexToUci(e2e4Idx, 'b')).toBe('e7e5');

    // White promotion a7a8q = 4096, h7h8n = 4351
    expect(uciToMaia3Index('a7a8q', 'w')).toBe(4096);
    expect(uciToMaia3Index('h7h8n', 'w')).toBe(MAIA3_VOCAB_SIZE - 1);
    expect(maia3IndexToUci(4096, 'w')).toBe('a7a8q');
    expect(maia3IndexToUci(4351, 'w')).toBe('h7h8n');

    // Black promotion a2a1q mirrors to a7a8q = 4096
    expect(uciToMaia3Index('a2a1q', 'b')).toBe(4096);
    expect(maia3IndexToUci(4096, 'b')).toBe('a2a1q');
  });

  it('encodes FEN into [64, 12] tokens with vertical mirroring for Black to move', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const whiteEnc = encodeFenToMaia3Tokens(startFen);
    expect(whiteEnc.side).toBe('w');
    expect(whiteEnc.tokens.length).toBe(MAIA3_NUM_SQUARES * MAIA3_NUM_CHANNELS);
    expect(whiteEnc.legalMoves).toHaveLength(20);

    // White Rook on a1 (sq 0) -> self rook channel 3
    expect(whiteEnc.tokens[0 * 12 + 3]).toBe(1);
    // White King on e1 (sq 4) -> self king channel 5
    expect(whiteEnc.tokens[4 * 12 + 5]).toBe(1);
    // Black King on e8 (sq 60) -> opponent king channel 11
    expect(whiteEnc.tokens[60 * 12 + 11]).toBe(1);

    // After 1. e4, Black is to move -> mirrored vertically & colors swapped
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const blackEnc = encodeFenToMaia3Tokens(afterE4);
    expect(blackEnc.side).toBe('b');
    // Black King on e8 mirrors to e1 (sq 4) as SELF king (channel 5)
    expect(blackEnc.tokens[4 * 12 + 5]).toBe(1);
    // White pawn on e4 (rank 3, file 4) mirrors to e5 (rank 4, file 4 -> sq 36) as OPPONENT pawn (channel 6)
    expect(blackEnc.tokens[36 * 12 + 6]).toBe(1);
  });

  it('normalizes legal-move softmax and WDL value probabilities cleanly', () => {
    const enc = encodeFenToMaia3Tokens('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const logits = new Float32Array(MAIA3_VOCAB_SIZE);
    const e2e4 = uciToMaia3Index('e2e4', 'w');
    const d2d4 = uciToMaia3Index('d2d4', 'w');
    logits[e2e4] = 4.0;
    logits[d2d4] = 3.0;

    const probs = softmaxLegalMoves(logits, enc.legalMoves);
    expect(probs[0].uci).toBe('e2e4');
    expect(probs[1].uci).toBe('d2d4');
    const total = probs.reduce((s, p) => s + p.prob, 0);
    expect(total).toBeCloseTo(1.0, 5);

    const wdl = decodeMaiaValue(new Float32Array([0, 0, 2]));
    expect(wdl.loss + wdl.draw + wdl.win).toBeCloseTo(1.0, 5);
    expect(wdl.win).toBeGreaterThan(0.7);
  });

  it('adjusts Chess.com ELO with +360 empirical offset and classifies findable vs engine-only + practical alternative', () => {
    expect(adjustEloForMaia3(1200, 'lichess')).toBe(1200);
    expect(adjustEloForMaia3(1200, 'chesscom')).toBe(1560);
    expect(adjustEloForMaia3(2500, 'chesscom')).toBe(2600);
    expect(adjustEloForMaia3(300, 'lichess')).toBe(600);

    const fen = 'r1bqk2r/pppp1ppp/2n5/2b5/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5';
    const maiaPred: MaiaPrediction = {
      fen,
      elo: 1200,
      side: 'w',
      moves: [
        { uci: 'e1g1', san: 'O-O', prob: 0.58 },
        { uci: 'c2c3', san: 'c3', prob: 0.25 },
        { uci: 'a2a4', san: 'a4', prob: 0.01 },
      ],
      probByUci: { e1g1: 0.58, c2c3: 0.25, a2a4: 0.01 },
      value: { loss: 0.25, draw: 0.25, win: 0.5, expectedScore: 0.625 },
    };

    const lens = evaluateHumanFindability({
      fenBefore: fen,
      moverSide: 'w',
      playedUci: 'h2h3',
      bestMoveUci: 'a2a4',
      bestMoveSan: 'a4',
      topLinesBefore: [
        { multipv: 1, depth: 14, score: { type: 'cp', value: 120 }, pvUci: ['a2a4'], pvSan: ['a4'] },
        { multipv: 2, depth: 14, score: { type: 'cp', value: 105 }, pvUci: ['e1g1'], pvSan: ['O-O'] },
      ],
      targetElo: 1200,
      platform: 'lichess',
      maiaPrediction: maiaPred,
    });

    expect(lens.source).toBe('maia3');
    expect(lens.verdict).toBe('engine_only');
    expect(lens.practicalAlternative?.san).toBe('O-O');
    expect(lens.summaryEn).toContain('O-O');

    // Verify buildCoachContextText injects Maia-3 lens cleanly
    const game = parsePgnToGameData('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. h3 *', 'pgn');
    const move = game.moves[game.moves.length - 1];
    const ctx = buildCoachContextText(game, move, extractBoardFacts(move), 1200, 'en', lens);
    expect(ctx).toContain('Human ELO lens (maia3)');
    expect(ctx).toContain('Most likely move by a ~1200 ELO human: O-O (58%)');
  });

  it('never recommends playedUci as practicalAlternative and inspects 3rd PV line', () => {
    const fen = 'r1bqk2r/pppp1ppp/2n5/2b5/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5';
    const maiaPred: MaiaPrediction = {
      fen,
      elo: 1200,
      side: 'w',
      moves: [
        { uci: 'e1g1', san: 'O-O', prob: 0.55 },
        { uci: 'c2c3', san: 'c3', prob: 0.32 },
        { uci: 'a2a4', san: 'a4', prob: 0.01 },
      ],
      probByUci: { e1g1: 0.55, c2c3: 0.32, a2a4: 0.01 },
      value: { loss: 0.25, draw: 0.25, win: 0.5, expectedScore: 0.625 },
    };

    const lens = evaluateHumanFindability({
      fenBefore: fen,
      moverSide: 'w',
      playedUci: 'e1g1', // Player already played #2 (O-O)!
      bestMoveUci: 'a2a4',
      bestMoveSan: 'a4',
      topLinesBefore: [
        { multipv: 1, depth: 14, score: { type: 'cp', value: 120 }, pvUci: ['a2a4'], pvSan: ['a4'] },
        { multipv: 2, depth: 14, score: { type: 'cp', value: 110 }, pvUci: ['e1g1'], pvSan: ['O-O'] },
        { multipv: 3, depth: 14, score: { type: 'cp', value: 105 }, pvUci: ['c2c3'], pvSan: ['c3'] },
      ],
      targetElo: 1200,
      platform: 'lichess',
      maiaPrediction: maiaPred,
    });

    expect(lens.practicalAlternative?.uci).toBe('c2c3');
    expect(lens.practicalAlternative?.san).toBe('c3');
  });
});
