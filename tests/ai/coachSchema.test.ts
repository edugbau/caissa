import { describe, expect, it } from 'vitest';
import {
  annotationsToDrawShapes,
  buildVerifiedLineBundle,
  extractJsonObject,
  formatVerifiedLinesForPrompt,
  parseCoachOutput,
  parsePartialCoachOutput,
  resolveStepBoardState,
  resolveStepSequence,
} from '../../src/ai/coachSchema';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';
import type { AnalyzedMove } from '../../src/types/chess';

function getEnrichedSampleMove(): AnalyzedMove {
  const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
  const base = game.moves[13]; // 7...Nxe4
  return {
    ...base,
    bestMoveUci: 'b4d2',
    bestMoveSan: 'Bxd2+',
    topLinesBefore: [
      {
        multipv: 1,
        score: { type: 'cp', value: 10 },
        depth: 14,
        pvUci: ['b4d2', 'b1d2', 'd7d5', 'e4d5'],
        pvSan: ['Bxd2+', 'Nbxd2', 'd5', 'exd5'],
      },
    ],
    refutationLine: {
      multipv: 1,
      score: { type: 'cp', value: 150 },
      depth: 14,
      pvUci: ['d2b4', 'c6b4', 'c4f7', 'e8f7', 'd1b3'],
      pvSan: ['Bxb4', 'Nxb4', 'Bxf7+', 'Kxf7', 'Qb3+'],
    },
  };
}

describe('Structured JSON Coach schema & parser', () => {
  it('extracts JSON even when wrapped in markdown fences or CLI preamble', () => {
    const wrapped = `Here is your JSON:\n\`\`\`json\n{"headline":"Nxe4 drops f7.","tags":["Fork"]}\n\`\`\``;
    const obj = extractJsonObject(wrapped);
    expect(obj?.headline).toBe('Nxe4 drops f7.');
  });

  it('validates steps against verified Stockfish lines, clamps plies, and strips invalid squares', () => {
    const move = getEnrichedSampleMove();
    const bundle = buildVerifiedLineBundle(move);

    const raw = JSON.stringify({
      headline: 'Nxe4 runs into the f7 fork.',
      tags: ['Double attack', 'Weak f7'],
      steps: [
        {
          lineId: 'L_REF',
          fromPly: 0,
          toPly: 1,
          caption: 'Trades bishops and lures the knight to b4.',
          squares: [
            ['b4', 'yellow'],
            ['z9', 'red'], // invalid square -> must be dropped
          ],
          arrows: [
            ['d2', 'b4', 'red'],
            ['e4', 'e4', 'green'], // self-arrow -> must be dropped
          ],
        },
        {
          lineId: 'L_REF',
          fromPly: 2,
          toPly: 99, // out of bounds -> must clamp to 4
          caption: 'Bxf7+ exposes the king so Qb3+ forks king and knight.',
          arrows: [['b3', 'f7', 'green'], ['b3', 'b4', 'green']],
          squares: [['f7', 'red']],
        },
        {
          lineId: 'L_INVENTED', // invalid line ID -> must be dropped
          fromPly: 0,
          toPly: 1,
          caption: 'Hallucinated line',
        },
        {
          lineId: 'L_BEST', // timeline jump from L_REF to L_BEST -> must be dropped (belongs in betterPlan)
          fromPly: 0,
          toPly: 0,
          caption: 'Should not jump timelines inside steps',
        },
      ],
      betterPlan: {
        lineId: 'L_BEST',
        caption: 'Trade on d2 first and strike the center with d5.',
      },
      hint: 'Check what happens on f7 after the bishops come off.',
      followUps: ['What if 8...Nxd2 instead?', 'Why not 10...d5?'],
    });

    const parsed = parseCoachOutput(raw, bundle);
    expect(parsed.kind).toBe('structured');
    if (parsed.kind !== 'structured') return;

    expect(parsed.data.headline).toBe('Nxe4 runs into the f7 fork.');
    expect(parsed.data.tags).toEqual(['Double attack', 'Weak f7']);
    expect(parsed.data.steps).toHaveLength(2);
    expect(parsed.data.steps[0].squares).toEqual([{ square: 'b4', color: 'yellow' }]);
    expect(parsed.data.steps[0].arrows).toEqual([{ from: 'd2', to: 'b4', color: 'red' }]);
    expect(parsed.data.steps[1].toPly).toBe(4); // clamped cleanly
    expect(parsed.data.betterPlan?.lineId).toBe('L_BEST');
    expect(parsed.data.followUps).toHaveLength(2);

    // Replay step 2 on chess.js and verify resulting board position & shapes
    const resolved = resolveStepBoardState(parsed.data.steps[1], bundle);
    expect(resolved).not.toBeNull();
    expect(resolved?.lastFrom).toBe('d1');
    expect(resolved?.lastTo).toBe('b3');
    expect(resolved?.movesLabel).toContain('Bxf7+');
    expect(resolved?.movesLabel).toContain('Qb3+');
    // Replay step 2 into per-ply animated frames and verify preStepFen + sounds
    const seq = resolveStepSequence(parsed.data.steps[1], bundle);
    expect(seq).not.toBeNull();
    expect(seq?.frames).toHaveLength(3); // Bxf7+, Kxf7, Qb3+
    expect(seq?.frames.map((f) => f.san)).toEqual(['Bxf7+', 'Kxf7', 'Qb3+']);
    expect(seq?.frames[0].sound).toBe('check');
    expect(seq?.frames[1].sound).toBe('capture');
    expect(seq?.frames[2].sound).toBe('check');
  });

  it('detects evaluate_moves tool calls and falls back cleanly on plain text', () => {
    const move = getEnrichedSampleMove();
    const bundle = buildVerifiedLineBundle(move);

    const toolRes = parseCoachOutput(
      '{"tool":"evaluate_moves","from":"before","moves":["Bxd2+","Nbxd2"]}',
      bundle
    );
    expect(toolRes.kind).toBe('tool_call');
    if (toolRes.kind === 'tool_call' && toolRes.call.tool === 'evaluate_moves') {
      expect(toolRes.call.from).toBe('before');
      expect(toolRes.call.moves).toEqual(['Bxd2+', 'Nbxd2']);
    }

    const fallback = parseCoachOutput('Just plain text from a small model.', bundle);
    expect(fallback.kind).toBe('text');
  });

  it('parses evaluate_lines, inspect_game, and search_notebook tool calls cleanly', () => {
    const move = getEnrichedSampleMove();
    const bundle = buildVerifiedLineBundle(move);

    const multi = parseCoachOutput(
      JSON.stringify({
        tool: 'evaluate_lines',
        lines: [
          { from: 'before', moves: ['Bxd2+', 'Nbxd2'], label: 'Trade first' },
          { from: 'before', moves: ['O-O'] },
        ],
      }),
      bundle
    );
    expect(multi.kind).toBe('tool_call');
    if (multi.kind === 'tool_call' && multi.call.tool === 'evaluate_lines') {
      expect(multi.call.lines).toHaveLength(2);
      expect(multi.call.lines[0].moves).toEqual(['Bxd2+', 'Nbxd2']);
      expect(multi.call.lines[1].moves).toEqual(['O-O']);
    }

    const inspect = parseCoachOutput('{"tool":"inspect_game","focus":"critical"}', bundle);
    expect(inspect.kind).toBe('tool_call');
    if (inspect.kind === 'tool_call' && inspect.call.tool === 'inspect_game') {
      expect(inspect.call.focus).toBe('critical');
    }

    const inspectPly = parseCoachOutput('{"tool":"inspect_game","focus":"ply","ply":14}', bundle);
    expect(inspectPly.kind).toBe('tool_call');
    if (inspectPly.kind === 'tool_call' && inspectPly.call.tool === 'inspect_game') {
      expect(inspectPly.call.ply).toBe(14);
    }

    const nb = parseCoachOutput('{"tool":"search_notebook","tag":"Weak f7","query":"fork"}', bundle);
    expect(nb.kind).toBe('tool_call');
    if (nb.kind === 'tool_call' && nb.call.tool === 'search_notebook') {
      expect(nb.call.tag).toBe('Weak f7');
      expect(nb.call.query).toBe('fork');
    }
  });

  it('supports L_TOOL_1/L_TOOL_2 multi-line comparison steps, jumpPlies, and partial streaming', () => {
    const move = getEnrichedSampleMove();
    const bundle = {
      ...buildVerifiedLineBundle(move),
      L_TOOL_1: {
        id: 'L_TOOL_1' as const,
        startFen: move.fenBefore,
        pvUci: ['b4d2', 'b1d2', 'd7d5'],
        pvSan: ['Bxd2+', 'Nbxd2', 'd5'],
        score: { type: 'cp' as const, value: 10 },
        label: 'Bxd2+',
      },
      L_TOOL_2: {
        id: 'L_TOOL_2' as const,
        startFen: move.fenBefore,
        pvUci: ['e8g8', 'd2b4', 'c6b4'],
        pvSan: ['O-O', 'Bxb4', 'Nxb4'],
        score: { type: 'cp' as const, value: 35 },
        label: 'O-O',
      },
    };

    const raw = JSON.stringify({
      headline: 'Bxd2+ is cleaner than O-O.',
      reply: 'Trading bishops first eliminates White’s d2 bishop before striking in the center.',
      tags: ['Bishop trade', 'Center'],
      steps: [
        {
          lineId: 'L_TOOL_1',
          fromPly: 0,
          toPly: 2,
          caption: 'Bxd2+ Nbxd2 d5 equalizes comfortably.',
          arrows: [['b4', 'd2', 'green']],
          squares: [['d5', 'green']],
        },
        {
          lineId: 'L_TOOL_2',
          fromPly: 0,
          toPly: 2,
          caption: 'Castling right away lets White liquidate on b4.',
          arrows: [['d2', 'b4', 'yellow']],
        },
      ],
      betterPlan: {
        lineId: 'L_TOOL_1',
        caption: 'Start with Bxd2+ to take the sting out of Bxb4.',
      },
      jumpPlies: [
        { ply: 14, label: '7...Nxe4' },
        { ply: -1, label: 'Invalid' }, // must be dropped
      ],
      followUps: ['What after 8.Nbxd2 d5?'],
    });

    const parsed = parseCoachOutput(raw, bundle);
    expect(parsed.kind).toBe('structured');
    if (parsed.kind !== 'structured') return;

    // Both L_TOOL_1 and L_TOOL_2 steps are preserved side-by-side!
    expect(parsed.data.steps).toHaveLength(2);
    expect(parsed.data.steps[0].lineId).toBe('L_TOOL_1');
    expect(parsed.data.steps[1].lineId).toBe('L_TOOL_2');
    expect(parsed.data.betterPlan?.lineId).toBe('L_TOOL_1');
    expect(parsed.data.jumpPlies).toEqual([{ ply: 14, label: '7...Nxe4' }]);

    const seq = resolveStepSequence(parsed.data.steps[0], bundle);
    expect(seq?.frames.map((f) => f.san)).toEqual(['Bxd2+', 'Nbxd2', 'd5']);

    // Partial streaming recognizes L_TOOL_1 steps live
    const partial = parsePartialCoachOutput(
      '{"headline":"Bxd2+ is cleaner.","steps":[{"lineId":"L_TOOL_1","fromPly":0,"toPly":1,"caption":"Trades the bishops',
      bundle
    );
    expect(partial.kind).toBe('partial');
    if (partial.kind === 'partial') {
      expect(partial.data.steps).toHaveLength(1);
      expect(partial.data.steps[0].lineId).toBe('L_TOOL_1');
      expect(partial.data.steps[0].caption).toBe('Trades the bishops');
    }
  });

  it('formats verified Stockfish lines with 0-based indices and builds Chessground shapes', () => {
    const move = getEnrichedSampleMove();
    const bundle = buildVerifiedLineBundle(move);
    const text = formatVerifiedLinesForPrompt(bundle);
    expect(text).toContain('L_REF');
    expect(text).toContain('[0]Bxb4');
    expect(text).toContain('L_BEST');
    expect(text).toContain('[0]Bxd2+');

    const shapes = annotationsToDrawShapes(
      [{ from: 'b3', to: 'f7', color: 'green' }],
      [{ square: 'f7', color: 'red' }]
    );
    expect(shapes).toHaveLength(2);
    expect(shapes[0]).toEqual({ orig: 'f7', brush: 'red' });
    expect(shapes[1].orig).toBe('b3');
    expect(shapes[1].dest).toBe('f7');
  });

  it('progressively parses partial streaming JSON without flashing raw JSON or tool calls', () => {
    const move = getEnrichedSampleMove();
    const bundle = buildVerifiedLineBundle(move);

    // 1. Mid-headline streaming
    const p1 = parsePartialCoachOutput('{"headline":"Nxe4 walks into Bxf7', bundle);
    expect(p1.kind).toBe('partial');
    if (p1.kind === 'partial') {
      expect(p1.data.headline).toBe('Nxe4 walks into Bxf7');
      expect(p1.data.activeField).toBe('headline');
    }

    // 2. Completed tags + step 1 + actively-streaming step 2 caption!
    const p2 = parsePartialCoachOutput(
      '{"headline":"Nxe4 drops f7","tags":["Weak f7","Fork"],"steps":[{"lineId":"L_REF","fromPly":0,"toPly":1,"caption":"Trades on b4."},{"lineId":"L_REF","fromPly":2,"toPly":4,"caption":"Bxf7+ drags the king',
      bundle
    );
    expect(p2.kind).toBe('partial');
    if (p2.kind === 'partial') {
      expect(p2.data.tags).toEqual(['Weak f7', 'Fork']);
      expect(p2.data.steps).toHaveLength(2);
      expect(p2.data.steps[0].caption).toBe('Trades on b4.');
      expect(p2.data.steps[1].caption).toBe('Bxf7+ drags the king');
      expect(p2.data.activeField).toBe('step');
      expect(p2.data.streamingStepIndex).toBe(1);
    }

    // 2b. Actively-streaming betterPlan caption
    const p2b = parsePartialCoachOutput(
      '{"headline":"Nxe4 drops f7","tags":["Weak f7"],"steps":[],"betterPlan":{"lineId":"L_BEST","caption":"Trade bishops first with Bxd2',
      bundle
    );
    expect(p2b.kind).toBe('partial');
    if (p2b.kind === 'partial') {
      expect(p2b.data.betterPlan?.caption).toBe('Trade bishops first with Bxd2');
      expect(p2b.data.activeField).toBe('betterPlan');
    }

    // 3. Mid-reply streaming on follow-ups
    const p3 = parsePartialCoachOutput('```json\n{"reply":"7...d6 loses to 8.Bxb4', bundle);
    expect(p3.kind).toBe('partial');
    if (p3.kind === 'partial') {
      expect(p3.data.reply).toBe('7...d6 loses to 8.Bxb4');
      expect(p3.data.activeField).toBe('reply');
    }

    // 4. Tool call JSON detected immediately as tool_pending
    const p4 = parsePartialCoachOutput('{"tool":"evaluate_moves","from":"before"', bundle);
    expect(p4.kind).toBe('tool_pending');
  });

  it('decodes \\uXXXX escapes cleanly during progressive partial JSON streaming', () => {
    const partial = parsePartialCoachOutput('{"headline":"Pe\\u00f3n colgado en e4', {});
    expect(partial.kind).toBe('partial');
    if (partial.kind === 'partial') {
      expect(partial.data.headline).toBe('Peón colgado en e4');
    }
  });
});
