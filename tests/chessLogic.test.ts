import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  computeSideAccuracy,
  formatScore,
  scoreToWhiteWinProb,
} from '../src/engine/classification';
import {
  exportAnnotatedPgn,
  extractLichessGameId,
  isLikelyFen,
  parseFenToGameData,
  parsePgnToGameData,
  SAMPLE_CLUB_GAME_PGN,
  SAMPLE_OPERA_GAME_PGN,
} from '../src/engine/lichess';
import { mapChessComGamesToSummaries, parseChessComOpeningName } from '../src/engine/chesscom';
import {
  clearEvalCacheMemory,
  getCachedEngineLines,
  normalizeFenForCache,
  setCachedEngineLines,
} from '../src/engine/evalCache';
import { analyzeFullGameWithStockfish } from '../src/engine/gameAnalyzer';
import { detectOpeningFromMoves } from '../src/engine/openingBook';
import {
  computeGameSummary,
  computeTimeSpentForMove,
  formatClockCompact,
  getClocksAtPly,
} from '../src/engine/gameSummary';
import { formatPvWithNumbers, parseUciInfoLine, StockfishEngine } from '../src/engine/stockfish';
import { parsePartialCoachOutput } from '../src/ai/coachSchema';
import { Chess } from 'chess.js';
import { buildCoachContextText, extractBoardFacts, findHangingPieces } from '../src/engine/boardFacts';
import { detectLanguageFromList } from '../src/config/i18n';
import { buildSyncedArrows } from '../src/components/board/ChessBoardPanel';
import { buildKnightArrowSvg, isKnightVector } from '../src/components/board/BoardAnnotationsOverlay';
import { resolveHoveredNotation, tokenizeChessProse } from '../src/ai/notationHover';
import { buildCliInvocation, buildCliPrompt } from '../server/localCliPlugin';

describe('classification & win probability', () => {
  it('converts cp and mate scores cleanly to White Win%', () => {
    expect(scoreToWhiteWinProb({ type: 'cp', value: 0 })).toBeCloseTo(50, 1);
    expect(scoreToWhiteWinProb({ type: 'cp', value: 300 })).toBeGreaterThan(70);
    expect(scoreToWhiteWinProb({ type: 'cp', value: -300 })).toBeLessThan(30);
    expect(scoreToWhiteWinProb({ type: 'mate', value: 2 })).toBe(100);
    expect(scoreToWhiteWinProb({ type: 'mate', value: -1 })).toBe(0);
  });

  it('classifies best, inaccuracy, mistake, and blunder accurately', () => {
    const best = classifyMove({
      color: 'w',
      uci: 'e2e4',
      bestMoveUci: 'e2e4',
      evalBefore: { type: 'cp', value: 25 },
      evalAfter: { type: 'cp', value: 25 },
    });
    expect(best.quality).toBe('best');

    const blunder = classifyMove({
      color: 'b',
      uci: 'f6e4',
      bestMoveUci: 'b4d2',
      evalBefore: { type: 'cp', value: 5 },
      evalAfter: { type: 'cp', value: 350 },
    });
    expect(blunder.quality).toBe('blunder');
    expect(blunder.winProbLoss).toBeGreaterThan(20);
  });

  it('classifies Brilliant (!!) sacrifices and Great (!) only moves like Chess.com', () => {
    // Brilliant (!!) sacrifice with decisive gap over 2nd best
    const brilliant = classifyMove({
      color: 'w',
      uci: 'b3b8',
      bestMoveUci: 'b3b8',
      evalBefore: { type: 'mate', value: 2 },
      evalAfter: { type: 'mate', value: 1 },
      secondBestEval: { type: 'cp', value: 50 },
      isSacrifice: true,
    });
    expect(brilliant.quality).toBe('brilliant');

    // Great (!) only move maintaining a decisive advantage
    const great = classifyMove({
      color: 'w',
      uci: 'd1b3',
      bestMoveUci: 'd1b3',
      evalBefore: { type: 'cp', value: 320 },
      evalAfter: { type: 'cp', value: 320 },
      secondBestEval: { type: 'cp', value: 40 },
    });
    expect(great.quality).toBe('great');
  });

  it('formats centipawn and mate scores', () => {
    expect(formatScore({ type: 'cp', value: 145 })).toBe('+1.5');
    expect(formatScore({ type: 'cp', value: -230 })).toBe('-2.3');
    expect(formatScore({ type: 'mate', value: 3 })).toBe('M3');
    expect(formatScore({ type: 'mate', value: -2 })).toBe('-M2');
    expect(formatScore({ type: 'mate', value: 0, winner: 'w' })).toBe('#');
    expect(formatScore({ type: 'mate', value: 0, winner: 'b' })).toBe('#');
  });

  it('classifies delivering checkmate ([%eval #0]) as best with 0% win loss for both White and Black', () => {
    const opera = parsePgnToGameData(SAMPLE_OPERA_GAME_PGN, 'sample');
    const mateMove = opera.moves[opera.moves.length - 1];
    expect(mateMove.san).toBe('Rd8#');
    expect(mateMove.evalAfter).toEqual({ type: 'mate', value: 0, winner: 'w' });
    expect(mateMove.quality).toBe('best');
    expect(mateMove.winProbAfter).toBe(100);
    expect(mateMove.winProbLoss).toBe(0);
    expect(scoreToWhiteWinProb(mateMove.evalAfter!)).toBe(100);

    // Fool's mate delivered by Black (2...Qh4#)
    const foolsMate = parsePgnToGameData(
      '1. f3 { [%eval -0.50] } 1... e5 { [%eval -0.50] } 2. g4 { [%eval #-1] } 2... Qh4# { [%eval #0] } 0-1',
      'pgn'
    );
    const blackMate = foolsMate.moves[foolsMate.moves.length - 1];
    expect(blackMate.san).toBe('Qh4#');
    expect(blackMate.evalAfter).toEqual({ type: 'mate', value: 0, winner: 'b' });
    expect(blackMate.quality).toBe('best');
    expect(blackMate.winProbAfter).toBe(100);
    expect(blackMate.winProbLoss).toBe(0);
    expect(scoreToWhiteWinProb(blackMate.evalAfter!)).toBe(0);
  });
});

describe('Lichess URL & PGN parsing', () => {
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
});

describe('Stockfish UCI parser & PV formatting', () => {
  it('normalizes Stockfish score to White perspective when Black is to move', () => {
    const blackToMoveFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const line =
      'info depth 14 seldepth 18 multipv 1 score cp 45 nodes 12345 pv e7e5 g1f3 b8c6';
    const parsed = parseUciInfoLine(line, blackToMoveFen);
    expect(parsed).not.toBeNull();
    // +45 cp for Black to move => -45 cp from White perspective
    expect(parsed?.score).toEqual({ type: 'cp', value: -45 });
    expect(parsed?.pvSan).toEqual(['e5', 'Nf3', 'Nc6']);
    expect(formatPvWithNumbers(blackToMoveFen, parsed!.pvSan, 3)).toBe('1...e5 2.Nf3 Nc6');
  });
});

describe('Anti-hallucination board facts extractor', () => {
  it('extracts deterministic board facts and coach context text', () => {
    const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const blunderMove = game.moves[13]; // 7...Nxe4
    const facts = extractBoardFacts(blunderMove);

    expect(facts.moverSide).toBe('b');
    expect(facts.moveFlags.isCapture).toBe(true);
    expect(facts.moveFlags.capturedPiece).toBe('p');
    expect(facts.materialDeltaForMover).toBe(1);

    const contextEn = buildCoachContextText(game, blunderMove, facts, 1200, 'en');
    expect(contextEn).toContain('VERIFIED CONTEXT FROM STOCKFISH');
    expect(contextEn).toContain('Nxe4');
    expect(contextEn).toContain('~1200 ELO');

    const contextEs = buildCoachContextText(game, blunderMove, facts, 1200, 'es');
    expect(contextEs).toContain('CONTEXTO VERIFICADO POR STOCKFISH');
  });

  it('detects undefended hanging pieces accurately', () => {
    // Black knight on e4 attacked by White queen on e2 with no defenders
    const chess = new Chess('r1bqkb1r/pppp1ppp/2n5/8/4n3/8/PPPPQPPP/RNB1KBNR w KQkq - 0 4');
    const hanging = findHangingPieces(chess);
    expect(hanging.some((h) => h.square === 'e4' && h.color === 'b' && h.piece === 'n')).toBe(true);
  });
});

describe('i18n language auto-detection', () => {
  it('defaults to English unless user primary browser language is Spanish', () => {
    expect(detectLanguageFromList(['es-ES', 'en-US'])).toBe('es');
    expect(detectLanguageFromList(['es'])).toBe('es');
    expect(detectLanguageFromList(['en-US', 'es-ES'])).toBe('en');
    expect(detectLanguageFromList(['fr-FR', 'de-DE'])).toBe('en');
    expect(detectLanguageFromList([])).toBe('en');
  });
});

describe('Lichess-style synced board arrows', () => {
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

  it('tokenizes chess prose into moves and standalone squares and resolves hover annotations honestly', () => {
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

  it('decodes \\uXXXX escapes cleanly during progressive partial JSON streaming', () => {
    const partial = parsePartialCoachOutput('{"headline":"Pe\\u00f3n colgado en e4', {});
    expect(partial.kind).toBe('partial');
    if (partial.kind === 'partial') {
      expect(partial.data.headline).toBe('Peón colgado en e4');
    }
  });

  it('recovers StockfishEngine cleanly after init failure and resets MultiPV after terminate()', async () => {
    let attempts = 0;
    const sentCommands: string[] = [];

    class FakeWorker {
      private listeners = new Map<string, Set<(ev: unknown) => void>>();
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(fn);
      }
      removeEventListener(type: string, fn: (ev: unknown) => void) {
        this.listeners.get(type)?.delete(fn);
      }
      emit(type: string, ev: unknown) {
        for (const fn of Array.from(this.listeners.get(type) ?? [])) fn(ev);
      }
      postMessage(cmd: string) {
        sentCommands.push(cmd);
        queueMicrotask(() => {
          if (cmd === 'uci') this.emit('message', { data: 'uciok' });
          else if (cmd === 'isready') this.emit('message', { data: 'readyok' });
          else if (cmd.startsWith('go ')) {
            this.emit('message', {
              data: 'info depth 10 multipv 1 score cp 25 pv e2e4 e7e5\nbestmove e2e4',
            });
          }
        });
      }
      terminate() {}
    }

    const engine = new StockfishEngine(() => {
      attempts += 1;
      if (attempts === 1) throw new Error('Simulated WASM load failure');
      return new FakeWorker() as unknown as Worker;
    });

    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    // 1. First call fails to construct worker -> must NOT permanently poison readyPromise
    await expect(engine.analyzePosition(startFen, { multipv: 3, depth: 10 })).rejects.toThrow(
      'Simulated WASM load failure'
    );

    // 2. Second call spawns a fresh worker and sets MultiPV=3
    const lines = await engine.analyzePosition(startFen, { multipv: 3, depth: 10 });
    expect(lines[0].pvSan[0]).toBe('e4');
    expect(sentCommands.filter((c) => c === 'setoption name MultiPV value 3')).toHaveLength(1);

    // 3. terminate() resets currentMultiPv so next worker re-sends MultiPV=3
    engine.terminate();
    const lines2 = await engine.analyzePosition(startFen, { multipv: 3, depth: 10 });
    expect(lines2[0].pvSan[0]).toBe('e4');
    expect(sentCommands.filter((c) => c === 'setoption name MultiPV value 3')).toHaveLength(2);
  });
});

describe('Local CLI subscription bridge (agy, claude, codex, gemini)', () => {
  it('builds safe non-interactive invocations for all 4 official CLIs', () => {
    const prompt = buildCliPrompt([
      { role: 'system', content: 'You are cAIssa.' },
      { role: 'user', content: 'Explain 7...Nxe4' },
    ]);
    expect(prompt).toContain('You are cAIssa.');
    expect(prompt).toContain('Explain 7...Nxe4');

    const agy = buildCliInvocation('agy', '/home/user/.local/bin/agy', prompt, 'gemini-helium-low');
    expect(agy.args).toEqual([
      '--disable-slash-commands',
      '--output-format',
      'stream-json',
      '--model',
      'gemini-helium-low',
      '-p',
      prompt,
    ]);
    expect(agy.stdinText).toBeNull();

    const claude = buildCliInvocation('claude', '/usr/bin/claude', prompt, 'sonnet');
    expect(claude.args).toEqual(['-p', '--model', 'sonnet']);
    expect(claude.stdinText).toBe(prompt);

    const codex = buildCliInvocation('codex', '/usr/bin/codex', prompt, 'default');
    expect(codex.args).toEqual(['exec', '--skip-git-repo-check', '-']);
    expect(codex.stdinText).toBe(prompt);

    const gemini = buildCliInvocation('gemini', '/usr/bin/gemini', prompt, 'gemini-2.5-flash');
    expect(gemini.args).toEqual(['-p', prompt, '-m', 'gemini-2.5-flash']);
    expect(gemini.stdinText).toBeNull();
  });
});

describe('v0.2 Quick Wins: Chess.com, FEN/PGN export, clocks, and Game Summary', () => {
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

  it('computes clocks, time spent, phase accuracy, ACPL, and critical moments', () => {
    const pgnWithClocks = `[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 { [%eval 0.2] [%clk 0:05:00] } 1... e5 { [%eval 0.2] [%clk 0:05:00] }
2. Nf3 { [%eval 0.3] [%clk 0:04:58] } 2... f6 { [%eval 2.8] [%clk 0:04:57] } 1-0`;

    const game = parsePgnToGameData(pgnWithClocks, 'pgn');
    expect(formatClockCompact('0:04:58')).toBe('4:58');
    const clocks = getClocksAtPly(game.moves, 4);
    expect(clocks.white).toBe('4:58');
    expect(clocks.black).toBe('4:57');
    expect(clocks.whiteLow).toBe(false);

    // Move 4 (2...f6) spent 3s with 4:57 left -> flagged as rushed!
    const timeStats = computeTimeSpentForMove(game, game.moves[3]);
    expect(timeStats.spentSec).toBe(3);
    expect(timeStats.isRushed).toBe(true);
    expect(timeStats.isTimeTrouble).toBe(false);

    const summary = computeGameSummary(game);
    expect(summary.whiteAccuracy).toBeGreaterThan(90);
    expect(summary.phaseAccuracy.opening.w).toBeGreaterThan(90);
    expect(summary.blackAcpl).toBeGreaterThan(100);
    expect(summary.criticalMoments.some((m) => m.san === 'f6')).toBe(true);
  });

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

  it('caches Stockfish lines by normalized FEN and never downgrades deeper entries', async () => {
    clearEvalCacheMemory();
    const fenA = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const fenTransposed = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 4 12';
    expect(normalizeFenForCache(fenA)).toBe(normalizeFenForCache(fenTransposed));

    await setCachedEngineLines(fenA, 12, 2, [
      { multipv: 1, depth: 12, score: { type: 'cp', value: 22 }, pvUci: ['e7e5'], pvSan: ['e5'] },
      { multipv: 2, depth: 12, score: { type: 'cp', value: 28 }, pvUci: ['c7c5'], pvSan: ['c5'] },
    ]);

    // Satisfies shallower/narrower request via transposition FEN
    const hit1 = await getCachedEngineLines(fenTransposed, 10, 1);
    expect(hit1).toHaveLength(1);
    expect(hit1?.[0].pvSan[0]).toBe('e5');

    // Deeper request misses
    const missDeeper = await getCachedEngineLines(fenA, 16, 1);
    expect(missDeeper).toBeNull();

    // Wider MultiPV misses
    const missWider = await getCachedEngineLines(fenA, 10, 3);
    expect(missWider).toBeNull();

    // Shallower write must not downgrade cached depth 12 / multipv 2
    await setCachedEngineLines(fenA, 8, 1, [
      { multipv: 1, depth: 8, score: { type: 'cp', value: 99 }, pvUci: ['a7a6'], pvSan: ['a6'] },
    ]);
    const stillDeep = await getCachedEngineLines(fenA, 12, 2);
    expect(stillDeep).toHaveLength(2);
    expect(stillDeep?.[0].pvSan[0]).toBe('e5');
  });

  it('runs 2-pass Stockfish analysis (fast sweep + deep critical refine) and caches second run', async () => {
    clearEvalCacheMemory();
    const pgn = '1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5 *';
    const game = parsePgnToGameData(pgn, 'pgn');

    const calls: Array<{ depth: number; multipv: number; fen: string }> = [];
    // Simulate a big blunder on 2...f6 (ply 4, position index 4 jumps from +25cp to +360cp)
    const evalByFen = new Map<string, number>([
      [game.initialFen, 20],
      [game.moves[0].fenAfter, 20],
      [game.moves[1].fenAfter, 20],
      [game.moves[2].fenAfter, 25],
      [game.moves[3].fenAfter, 360], // 2...f6 blunder!
      [game.moves[4].fenAfter, 370],
      [game.moves[5].fenAfter, 420],
    ]);

    const fakeEngine = {
      async analyzePosition(fen: string, opts?: { depth?: number; multipv?: number }) {
        const depth = opts?.depth ?? 10;
        const multipv = opts?.multipv ?? 1;
        calls.push({ depth, multipv, fen });
        const cp = evalByFen.get(fen) ?? 0;
        const lines = [
          { multipv: 1, depth, score: { type: 'cp' as const, value: cp }, pvUci: ['b8c6'], pvSan: ['Nc6'] },
        ];
        if (multipv >= 2) {
          lines.push({
            multipv: 2,
            depth,
            score: { type: 'cp' as const, value: cp + 50 },
            pvUci: ['g8f6'],
            pvSan: ['Nf6'],
          });
        }
        return lines;
      },
    };

    const analyzed = await analyzeFullGameWithStockfish(game, {
      depth: 12,
      engine: fakeEngine,
    });

    // Pass 1 swept all 7 positions at depth 10, multipv 1
    const pass1Calls = calls.filter((c) => c.depth === 10 && c.multipv === 1);
    expect(pass1Calls).toHaveLength(7);

    // Pass 2 refined critical positions (such as 2...f6) at depth 12, multipv 2
    const pass2DeepMultiPv = calls.filter((c) => c.depth === 12 && c.multipv === 2);
    expect(pass2DeepMultiPv.length).toBeGreaterThanOrEqual(1);
    expect(analyzed[3].quality).toBe('blunder');

    // Second run on the exact same game hits evalCache with 0 engine calls!
    const callsBeforeSecondRun = calls.length;
    await analyzeFullGameWithStockfish(game, {
      depth: 12,
      engine: fakeEngine,
    });
    expect(calls.length).toBe(callsBeforeSecondRun);
  });
});
