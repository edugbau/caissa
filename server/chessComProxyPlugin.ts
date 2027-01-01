import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { verifyLocalApiRequest } from './requestSecurity.ts';

const VALID_GAME_ID_RE = /^\d{4,16}$/;

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function fetchChessComCallback(
  type: 'live' | 'daily',
  id: string,
  fetchFn: typeof fetch
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetchFn(`https://www.chess.com/callback/${type}/game/${id}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'cAIssa-chess-review/0.2',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > 1_000_000) return null;
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface ChessComProxyDeps {
  fetchFn?: typeof fetch;
  allowLan?: boolean;
}

export function createChessComGameHandler(deps: ChessComProxyDeps = {}) {
  const fetchFn = deps.fetchFn ?? globalThis.fetch;

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'GET') return next();
    if (!verifyLocalApiRequest(req, res, { allowLan: deps.allowLan })) return;

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const id = (url.searchParams.get('id') ?? '').trim();
    const rawType = (url.searchParams.get('type') ?? '').trim().toLowerCase();

    if (!VALID_GAME_ID_RE.test(id)) {
      sendJson(res, 400, { error: 'Invalid Chess.com game ID.' });
      return;
    }

    const typesToTry: Array<'live' | 'daily'> =
      rawType === 'daily'
        ? ['daily']
        : rawType === 'live'
          ? ['live']
          : ['live', 'daily'];

    let resolvedType: 'live' | 'daily' = typesToTry[0];
    let callbackData: Record<string, unknown> | null = null;
    for (const t of typesToTry) {
      const data = await fetchChessComCallback(t, id, fetchFn);
      if (data && typeof data.game === 'object' && data.game !== null) {
        resolvedType = t;
        callbackData = data;
        break;
      }
    }

    if (!callbackData) {
      sendJson(res, 404, { error: `Chess.com game #${id} not found.` });
      return;
    }

    const game = callbackData.game as {
      moveList?: string;
      moveTimestamps?: string;
      pgnHeaders?: Record<string, string | number>;
      typeName?: string;
      endTime?: number;
      timeControl?: string;
    };

    // Optional fast PubAPI lookup for the official full PGN (keeps ECO URL & comments)
    let officialPgn: string | null = null;
    let officialEcoUrl: string | undefined;
    const whiteUser =
      typeof game.pgnHeaders?.White === 'string' ? game.pgnHeaders.White.trim() : '';
    const dateStr =
      typeof game.pgnHeaders?.Date === 'string' ? game.pgnHeaders.Date.trim() : '';
    const dateMatch = dateStr.match(/^(\d{4})\.(\d{2})\./);

    if (whiteUser && dateMatch) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6_000);
      try {
        const archRes = await fetchFn(
          `https://api.chess.com/pub/player/${encodeURIComponent(whiteUser.toLowerCase())}/games/${dateMatch[1]}/${dateMatch[2]}`,
          {
            headers: { Accept: 'application/json', 'User-Agent': 'cAIssa-chess-review/0.2' },
            signal: controller.signal,
          }
        );
        if (archRes.ok) {
          const archJson = (await archRes.json()) as {
            games?: Array<{ url?: string; pgn?: string; eco?: string }>;
          };
          const found = archJson.games?.find((g) => g.url?.endsWith(`/${id}`));
          if (found?.pgn) {
            officialPgn = found.pgn;
            officialEcoUrl = found.eco;
          }
        }
      } catch {
        // Fallback smoothly to TCN callback payload below
      } finally {
        clearTimeout(timer);
      }
    }

    sendJson(res, 200, {
      id,
      type: resolvedType,
      url: `https://www.chess.com/game/${resolvedType}/${id}`,
      pgn: officialPgn,
      ecoUrl: officialEcoUrl,
      callbackGame: {
        moveList: game.moveList ?? '',
        moveTimestamps: game.moveTimestamps ?? '',
        pgnHeaders: game.pgnHeaders ?? {},
        endTime: game.endTime ?? null,
        typeName: game.typeName ?? resolvedType,
      },
    });
  };
}

function attachChessComMiddleware(middlewares: Connect.Server) {
  const handler = createChessComGameHandler();
  middlewares.use('/api/chesscom/game', (req, res, next) => {
    void handler(req, res, next);
  });
}

export function chessComProxyPlugin(): Plugin {
  return {
    name: 'caissa-chesscom-game-proxy',
    configureServer(server) {
      attachChessComMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachChessComMiddleware(server.middlewares);
    },
  };
}
