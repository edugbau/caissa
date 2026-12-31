import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { createChessComGameHandler } from '../../server/chessComProxyPlugin';

function makeReq(url: string, opts: { remoteAddress?: string; headers?: Record<string, string> } = {}): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = 'GET';
  req.url = url;
  req.headers = { host: '127.0.0.1:5173', ...(opts.headers ?? {}) };
  (req as unknown as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: opts.remoteAddress ?? '127.0.0.1',
  };
  return req;
}

function makeRes() {
  let body = '';
  let status = 200;
  let resolveDone!: (v: { status: number; body: string }) => void;
  const done = new Promise<{ status: number; body: string }>((r) => {
    resolveDone = r;
  });
  const res = {
    get statusCode() {
      return status;
    },
    set statusCode(v: number) {
      status = v;
    },
    setHeader() {},
    end(chunk?: string | Buffer) {
      if (chunk) body += chunk.toString();
      resolveDone({ status, body });
    },
  } as unknown as ServerResponse;
  return { res, done };
}

describe('server/chessComProxyPlugin', () => {
  it('returns official PubAPI PGN when available and falls back to TCN callback payload cleanly', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/callback/live/game/191440040566')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              game: {
                moveList: 'mC0Z',
                moveTimestamps: '1800,1790',
                pgnHeaders: { White: 'Alice', Black: 'Bob', Date: '2026.12.31', Result: '1-0' },
                typeName: 'blitz',
                endTime: 1798740000,
              },
            }),
        };
      }
      if (url.includes('/pub/player/alice/games/2026/12')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            games: [
              {
                url: 'https://www.chess.com/game/live/191440040566',
                pgn: '[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5 1-0',
                eco: 'https://www.chess.com/openings/Kings-Pawn-Opening',
              },
            ],
          }),
        };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    const handler = createChessComGameHandler({ fetchFn: fetchMock as unknown as typeof fetch });
    const { res, done } = makeRes();
    await handler(makeReq('/?type=live&id=191440040566'), res, () => {});
    const out = await done;
    expect(out.status).toBe(200);
    const json = JSON.parse(out.body);
    expect(json.pgn).toContain('1. e4 e5');
    expect(json.ecoUrl).toContain('Kings-Pawn-Opening');
  });

  it('rejects non-numeric IDs (SSRF prevention) and blocks remote LAN callers by default', async () => {
    const handler = createChessComGameHandler({ allowLan: false });

    const badId = makeRes();
    await handler(makeReq('/?type=live&id=../../etc/passwd'), badId.res, () => {});
    expect((await badId.done).status).toBe(400);

    const lanReq = makeRes();
    await handler(
      makeReq('/?type=live&id=191440040566', { remoteAddress: '192.168.1.50' }),
      lanReq.res,
      () => {}
    );
    expect((await lanReq.done).status).toBe(403);
  });
});
