import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createNotebookHandlers,
  mistakeEntryFilename,
  renderMistakeMarkdown,
  renderPatternsSummaryMarkdown,
} from '../../server/notebookPlugin';
import {
  buildMistakeEntryFromMove,
  buildPlayerPatternMemory,
  computePatternStats,
  isMistakeDueForReview,
} from '../../src/notebook/notebookStore';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';
import type { AnalyzedMove } from '../../src/types/chess';

function createMockReq(
  method: string,
  url: string,
  body?: unknown,
  opts: {
    remoteAddress?: string;
    headers?: Record<string, string>;
    rawBody?: string;
  } = {}
): IncomingMessage {
  const emitter = new EventEmitter() as IncomingMessage;
  emitter.method = method;
  emitter.url = url;
  emitter.headers = {
    host: '127.0.0.1:5173',
    ...(body !== undefined || opts.rawBody !== undefined
      ? { 'content-type': 'application/json' }
      : {}),
    ...(opts.headers ?? {}),
  };
  (emitter as unknown as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: opts.remoteAddress ?? '127.0.0.1',
  };
  (emitter as unknown as { destroy: () => void }).destroy = () => {};
  if (opts.rawBody !== undefined) {
    queueMicrotask(() => {
      emitter.emit('data', Buffer.from(opts.rawBody!, 'utf8'));
      emitter.emit('end');
    });
  } else if (body !== undefined) {
    queueMicrotask(() => {
      emitter.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
      emitter.emit('end');
    });
  }
  return emitter;
}

function createMockRes(): {
  res: ServerResponse;
  done: Promise<{ status: number; body: string }>;
} {
  let body = '';
  let resolveDone!: (val: { status: number; body: string }) => void;
  const done = new Promise<{ status: number; body: string }>((resolve) => {
    resolveDone = resolve;
  });

  const emitter = new EventEmitter();
  const mockObj = Object.assign(emitter, {
    statusCode: 200,
    writableEnded: false,
    setHeader() {},
    write(chunk: string | Buffer) {
      body += chunk.toString();
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) body += chunk.toString();
      mockObj.writableEnded = true;
      resolveDone({ status: mockObj.statusCode, body });
      return mockObj;
    },
  });
  return { res: mockObj as unknown as ServerResponse, done };
}

function makeEnrichedBlunder() {
  const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
  const move: AnalyzedMove = {
    ...game.moves[13], // 7...Nxe4
    bestMoveUci: 'b4d2',
    bestMoveSan: 'Bxd2+',
    topLinesBefore: [
      {
        multipv: 1,
        score: { type: 'cp', value: 10 },
        depth: 14,
        pvUci: ['b4d2', 'b1d2', 'd7d5'],
        pvSan: ['Bxd2+', 'Nbxd2', 'd5'],
      },
    ],
  };
  return { game, move };
}

describe('Local Mistake & Pattern Notebook (filesystem plugin + analytics + memory)', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caissa-notebook-test-'));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('builds a MistakeEntry from an analyzed move + structured coach response and computes pattern stats', () => {
    const { game, move } = makeEnrichedBlunder();
    const entry = buildMistakeEntryFromMove(game, move, {
      headline: 'Nxe4 runs into Bxf7+ and Qb3+.',
      tags: ['Weak f7', 'Double attack'],
      steps: [],
      betterPlan: { lineId: 'L_BEST', caption: 'Trade bishops with Bxd2+ first.' },
      hint: 'Check what happens on f7 after Bxb4.',
      followUps: [],
      arrows: [],
      squares: [],
    });

    expect(entry).not.toBeNull();
    expect(entry?.bestMoveSan).toBe('Bxd2+');
    expect(entry?.tags).toEqual(['Weak f7', 'Double attack']);
    expect(isMistakeDueForReview(entry!)).toBe(true);

    const stats = computePatternStats([
      entry!,
      { ...entry!, id: 'g2:10', tags: ['weak f7', 'Hanging piece'], winProbLoss: 30 },
    ]);
    expect(stats[0].tag).toBe('Weak f7');
    expect(stats[0].count).toBe(2);

    // Markdown & summary rendering
    const md = renderMistakeMarkdown(entry!);
    expect(md).toContain('best_move: Bxd2+');
    expect(md).toContain('Nxe4 runs into Bxf7+ and Qb3+.');

    const summary = renderPatternsSummaryMarkdown([entry!]);
    expect(summary).toContain('| Weak f7 | 1 |');
  });

  it('persists entries as Markdown + index.json + patterns.md, tracks spaced practice, and deletes cleanly', async () => {
    const handlers = createNotebookHandlers({ baseDir: tmpDir });
    const { game, move } = makeEnrichedBlunder();
    const entry = buildMistakeEntryFromMove(game, move, {
      headline: 'Nxe4 drops the knight on b4 via Bxf7+.',
      tags: ['Weak f7', 'Double attack'],
      steps: [],
      followUps: [],
      arrows: [],
      squares: [],
    })!;

    // 1. POST /entries
    const postRes = createMockRes();
    handlers.handleRequest(createMockReq('POST', '/entries', { entry }), postRes.res, () => {});
    const postOut = await postRes.done;
    expect(postOut.status).toBe(200);
    const postJson = JSON.parse(postOut.body);
    expect(postJson.storageMode).toBe('filesystem');
    expect(postJson.entries).toHaveLength(1);

    // Verify files written on disk inside isolated tmpDir
    const notePath = path.join(tmpDir, 'mistakes', mistakeEntryFilename(entry));
    expect(fs.existsSync(notePath)).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'index.json'))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'patterns.md'))).toBe(true);
    expect(fs.readFileSync(notePath, 'utf8')).toContain('best_move: Bxd2+');

    // 2. PATCH /entries/:id/practice (solved = true -> streak 1, then failed -> streak resets to 0!)
    const patchRes = createMockRes();
    handlers.handleRequest(
      createMockReq('PATCH', `/entries/${encodeURIComponent(entry.id)}/practice`, { solved: true }),
      patchRes.res,
      () => {}
    );
    const patchOut = await patchRes.done;
    expect(patchOut.status).toBe(200);
    const patchJson = JSON.parse(patchOut.body);
    expect(patchJson.entry.practiceAttempts).toBe(1);
    expect(patchJson.entry.practiceSolved).toBe(1);
    expect(patchJson.entry.practiceStreak).toBe(1);
    expect(patchJson.entry.nextReviewAt).toBeTruthy();
    expect(isMistakeDueForReview(patchJson.entry)).toBe(false);

    // Failing a drill resets practiceStreak to 0 so next solve schedules 1d (not jumping to 14d)
    const missRes = createMockRes();
    handlers.handleRequest(
      createMockReq('PATCH', `/entries/${encodeURIComponent(entry.id)}/practice`, { solved: false }),
      missRes.res,
      () => {}
    );
    const missJson = JSON.parse((await missRes.done).body);
    expect(missJson.entry.practiceStreak).toBe(0);
    expect(isMistakeDueForReview(missJson.entry)).toBe(true);

    // 3. GET / returns persisted entry
    const getRes = createMockRes();
    handlers.handleRequest(createMockReq('GET', '/'), getRes.res, () => {});
    const getOut = await getRes.done;
    expect(getOut.status).toBe(200);
    expect(JSON.parse(getOut.body).entries).toHaveLength(1);

    // 4. DELETE /entries/:id removes entry and markdown file
    const delRes = createMockRes();
    handlers.handleRequest(
      createMockReq('DELETE', `/entries/${encodeURIComponent(entry.id)}`),
      delRes.res,
      () => {}
    );
    const delOut = await delRes.done;
    expect(delOut.status).toBe(200);
    expect(JSON.parse(delOut.body).entries).toHaveLength(0);
    expect(fs.existsSync(notePath)).toBe(false);
  });

  it('builds concise personalized Coach memory excluding the current move', () => {
    const { game, move } = makeEnrichedBlunder();
    const currentEntry = buildMistakeEntryFromMove(game, move)!;
    const pastEntry1 = {
      ...currentEntry,
      id: 'past-game-1:12',
      gameId: 'past-game-1',
      tags: ['Weak f7', 'Hanging piece'],
      winProbLoss: 28,
    };
    const pastEntry2 = {
      ...currentEntry,
      id: 'past-game-2:18',
      gameId: 'past-game-2',
      tags: ['Weak f7'],
      winProbLoss: 22,
    };

    // Only current move in notebook -> empty memory (never echo current move as past)
    expect(buildPlayerPatternMemory([currentEntry], game, move, 'en')).toBe('');

    const memEn = buildPlayerPatternMemory([currentEntry, pastEntry1, pastEntry2], game, move, 'en');
    expect(memEn).toContain('STUDENT RECURRING MISTAKE PATTERNS');
    expect(memEn).toContain('Weak f7 (2x');
    expect(memEn).toContain('Italian Game');

    const memEs = buildPlayerPatternMemory([currentEntry, pastEntry1, pastEntry2], game, move, 'es');
    expect(memEs).toContain('PATRONES RECURRENTES DEL JUGADOR');
    expect(memEs).toContain('Weak f7 (2x');
  });

  it('rejects non-loopback requests, malformed percent-encoding, YAML injection, and oversize bodies', async () => {
    const handlers = createNotebookHandlers({ baseDir: tmpDir });

    // Non-loopback client -> 403
    const lanRes = createMockRes();
    handlers.handleRequest(
      createMockReq('GET', '/', undefined, { remoteAddress: '10.0.0.99' }),
      lanRes.res,
      () => {}
    );
    expect((await lanRes.done).status).toBe(403);

    // Malformed % in DELETE URL -> 400 (no uncaught URIError)
    const badUriRes = createMockRes();
    handlers.handleRequest(createMockReq('DELETE', '/entries/%E0%A4%A'), badUriRes.res, () => {});
    expect((await badUriRes.done).status).toBe(400);

    // Oversize body -> 413
    const bigRes = createMockRes();
    handlers.handleRequest(
      createMockReq('POST', '/entries', undefined, { rawBody: 'a'.repeat(270_000) }),
      bigRes.res,
      () => {}
    );
    expect((await bigRes.done).status).toBe(413);

    // Sparse entry missing tags/winProbLoss is safely sanitized and YAML-escaped without crashing
    const postRes = createMockRes();
    handlers.handleRequest(
      createMockReq('POST', '/entries', {
        entry: {
          id: 'sparse-1',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          bestMoveUci: 'e7e5',
          playedSan: 'a6',
          bestMoveSan: 'e5',
          phase: 'opening\ninjected: true',
          quality: 'blunder\nfoo: bar',
        },
      }),
      postRes.res,
      () => {}
    );
    const out = await postRes.done;
    expect(out.status).toBe(200);
    const parsed = JSON.parse(out.body);
    const saved = parsed.entries.find((e: { id: string }) => e.id === 'sparse-1');
    expect(saved.phase).toBe('middlegame'); // invalid enum coerced safely
    expect(saved.quality).toBe('mistake');
    expect(Array.isArray(saved.tags)).toBe(true);
  });
});
