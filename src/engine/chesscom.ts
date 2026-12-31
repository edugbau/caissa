import { Chess } from 'chess.js';
import type { GameData, LichessGameSummary } from '../types/chess';
import type { Language } from '../config/i18n';
import { parsePgnToGameData } from './lichess';

interface ChessComArchiveResponse {
  archives?: string[];
}

interface ChessComGamePlayer {
  username?: string;
  rating?: number;
  result?: string;
}

interface ChessComRawGame {
  url?: string;
  pgn?: string;
  time_class?: string;
  rated?: boolean;
  end_time?: number;
  rules?: string;
  eco?: string;
  white?: ChessComGamePlayer;
  black?: ChessComGamePlayer;
}

interface ChessComMonthlyResponse {
  games?: ChessComRawGame[];
}

/**
 * Convert a Chess.com ECO URL such as
 * `https://www.chess.com/openings/Italian-Game-Two-Knights-Defense`
 * into a clean readable opening name (`Italian Game: Two Knights Defense`).
 */
export function parseChessComOpeningName(ecoUrl?: string): string | undefined {
  if (!ecoUrl) return undefined;
  try {
    const u = new URL(ecoUrl);
    const slug = u.pathname.split('/').filter(Boolean).pop();
    if (!slug) return undefined;
    // Strip trailing move notation suffixes like `-4.Ng5-d5` if present
    const cleaned = slug
      .replace(/-\d+\..*$/, '')
      .replace(/-/g, ' ')
      .trim();
    return cleaned || undefined;
  } catch {
    return undefined;
  }
}

export function mapChessComGamesToSummaries(
  rawGames: ChessComRawGame[],
  max = 15
): LichessGameSummary[] {
  const summaries: LichessGameSummary[] = [];

  // Process newest games first
  const sorted = [...rawGames].sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0));

  for (const g of sorted) {
    if (summaries.length >= max) break;
    if (g.rules && g.rules !== 'chess') continue;
    if (!g.pgn || !g.pgn.trim()) continue;

    const id = g.url?.split('/').filter(Boolean).pop() || `chesscom-${g.end_time ?? summaries.length}`;
    const openingName = parseChessComOpeningName(g.eco);
    const winner =
      g.white?.result === 'win'
        ? 'white'
        : g.black?.result === 'win'
          ? 'black'
          : undefined;

    summaries.push({
      id,
      url: g.url ?? 'https://www.chess.com',
      speed: g.time_class ?? 'rapid',
      rated: Boolean(g.rated),
      createdAt: (g.end_time ?? 0) * 1000,
      white: {
        name: g.white?.username || 'White',
        rating: g.white?.rating,
      },
      black: {
        name: g.black?.username || 'Black',
        rating: g.black?.rating,
      },
      winner,
      status: winner ? 'decisive' : 'draw',
      opening: openingName ? { name: openingName } : undefined,
      hasAnalysis: g.pgn.includes('[%eval '),
      platform: 'chesscom',
      pgn: g.pgn,
    });
  }

  return summaries;
}

/**
 * Fetch the most recent standard games for any public Chess.com username.
 * Uses Chess.com's free, CORS-open PubAPI (no auth / API key required).
 */
export async function fetchChessComUserGames(
  username: string,
  max = 15,
  lang: Language = 'en',
  signal?: AbortSignal
): Promise<LichessGameSummary[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) {
    throw new Error(lang === 'es' ? 'Introduce un usuario de Chess.com.' : 'Enter a Chess.com username.');
  }

  const archivesRes = await fetch(
    `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`,
    { headers: { Accept: 'application/json' }, signal }
  );

  if (archivesRes.status === 404) {
    throw new Error(
      lang === 'es'
        ? `Usuario de Chess.com "${cleanUser}" no encontrado.`
        : `Chess.com user "${cleanUser}" not found.`
    );
  }
  if (!archivesRes.ok) {
    throw new Error(
      lang === 'es'
        ? `Error de Chess.com (HTTP ${archivesRes.status}).`
        : `Chess.com API error (HTTP ${archivesRes.status}).`
    );
  }

  const archivesData = (await archivesRes.json()) as ChessComArchiveResponse;
  const archiveUrls = Array.isArray(archivesData.archives) ? archivesData.archives : [];
  if (archiveUrls.length === 0) return [];

  // Pull from up to the 2 most recent monthly archives so we fill `max` even on the 1st of a month
  const recentArchives = archiveUrls.slice(-2).reverse();
  const collected: ChessComRawGame[] = [];

  for (const url of recentArchives) {
    try {
      const parsed = new URL(url);
      if (parsed.hostname !== 'api.chess.com' || parsed.protocol !== 'https:') continue;
    } catch {
      continue;
    }

    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    if (!res.ok) continue;
    const monthData = (await res.json()) as ChessComMonthlyResponse;
    if (Array.isArray(monthData.games)) {
      collected.push(...monthData.games);
    }
    if (collected.length >= max * 2) break;
  }

  return mapChessComGamesToSummaries(collected, max);
}

export interface ChessComGameRef {
  id: string;
  type: 'live' | 'daily' | 'unknown';
}

/**
 * Parse a Chess.com game URL into `{ id, type }`. Supports:
 * - https://www.chess.com/game/live/191440040566
 * - https://www.chess.com/game/daily/123456789
 * - https://www.chess.com/live/game/191440040566
 * - https://www.chess.com/daily/game/123456789
 * - https://www.chess.com/analysis/game/live/191440040566
 * - https://www.chess.com/game/191440040566
 */
export function extractChessComGameRef(input: string): ChessComGameRef | null {
  const trimmed = input.trim();
  if (!trimmed || !/chess\.com/i.test(trimmed)) return null;

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    if (!/(^|\.)chess\.com$/i.test(u.hostname)) return null;

    const match = u.pathname.match(
      /^\/(?:analysis\/)?(?:(live|daily)\/game|game(?:\/(live|daily))?)\/(\d{4,16})(?:\/|$)/i
    );
    if (!match) return null;

    const rawType = (match[1] ?? match[2] ?? '').toLowerCase();
    const type: 'live' | 'daily' | 'unknown' =
      rawType === 'daily' ? 'daily' : rawType === 'live' ? 'live' : 'unknown';

    return { id: match[3], type };
  } catch {
    return null;
  }
}

const TCN_CHARS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=';
const TCN_PROMOS = 'qnrbkp';

export interface DecodedTcnMove {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}

/**
 * Decode Chess.com's 2-character TCN `moveList` into `{ from, to, promotion }` moves.
 */
export function decodeChessComTcnMoves(moveList: string): DecodedTcnMove[] {
  const moves: DecodedTcnMove[] = [];
  if (!moveList) return moves;
  const sq = (n: number) => `${'abcdefgh'[n % 8]}${Math.floor(n / 8) + 1}`;

  for (let i = 0; i + 1 < moveList.length; i += 2) {
    const fromIdx = TCN_CHARS.indexOf(moveList[i]);
    let toIdx = TCN_CHARS.indexOf(moveList[i + 1]);
    if (fromIdx < 0 || toIdx < 0 || fromIdx > 63) break;

    let promotion: 'q' | 'r' | 'b' | 'n' | undefined;
    if (toIdx > 63) {
      const promoChar = TCN_PROMOS[Math.floor((toIdx - 64) / 3)];
      if (promoChar === 'q' || promoChar === 'r' || promoChar === 'b' || promoChar === 'n') {
        promotion = promoChar;
      }
      toIdx = fromIdx + (fromIdx < 16 ? -8 : 8) + ((toIdx - 64) % 3) - 1;
    }
    if (toIdx < 0 || toIdx > 63) break;
    moves.push({ from: sq(fromIdx), to: sq(toIdx), promotion });
  }
  return moves;
}

function formatTenthsToClk(tenths: number): string {
  const totalSec = Math.max(0, tenths / 10);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = Math.floor(totalSec % 60);
  const frac = Math.round((totalSec - Math.floor(totalSec)) * 10);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return frac > 0 ? `${hours}:${mm}:${ss}.${frac}` : `${hours}:${mm}:${ss}`;
}

export interface ChessComCallbackPayload {
  moveList?: string;
  moveTimestamps?: string;
  pgnHeaders?: Record<string, string | number>;
  endTime?: number | null;
  typeName?: string;
}

/**
 * Reconstruct a valid PGN (with headers and `[%clk]` annotations) directly from
 * a Chess.com callback payload when the official PubAPI monthly archive does not
 * have the game yet.
 */
export function buildPgnFromChessComCallback(payload: ChessComCallbackPayload): string {
  const headers = payload.pgnHeaders ?? {};
  const headerLines: string[] = [];
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || v === null || String(v).trim() === '') continue;
    const safeVal = String(v).replace(/["\r\n]/g, ' ').trim();
    headerLines.push(`[${k} "${safeVal}"]`);
  }

  const startFen =
    typeof headers.FEN === 'string' && headers.FEN.trim() ? headers.FEN.trim() : undefined;
  const chess = startFen ? new Chess(startFen) : new Chess();
  const decoded = decodeChessComTcnMoves(payload.moveList ?? '');
  const timestamps = (payload.moveTimestamps ?? '')
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n));

  const moveTokens: string[] = [];
  for (let i = 0; i < decoded.length; i++) {
    const turn = chess.turn();
    const moveNum = chess.moveNumber();
    const m = chess.move({
      from: decoded[i].from,
      to: decoded[i].to,
      promotion: decoded[i].promotion,
    });
    if (!m) break;
    const prefix = turn === 'w' ? `${moveNum}. ` : i === 0 ? `${moveNum}... ` : '';
    const clk =
      typeof timestamps[i] === 'number' ? ` { [%clk ${formatTenthsToClk(timestamps[i])}] }` : '';
    moveTokens.push(`${prefix}${m.san}${clk}`);
  }

  const result = typeof headers.Result === 'string' ? headers.Result : '*';
  return `${headerLines.join('\n')}\n\n${moveTokens.join(' ')} ${result}`.trim();
}

/**
 * Fetch a single Chess.com game by URL (via local cAIssa proxy `/api/chesscom/game`).
 */
export async function fetchChessComGameByUrl(
  urlOrRef: string | ChessComGameRef,
  lang: Language = 'en',
  signal?: AbortSignal
): Promise<GameData> {
  const ref = typeof urlOrRef === 'string' ? extractChessComGameRef(urlOrRef) : urlOrRef;
  if (!ref) {
    throw new Error(
      lang === 'es'
        ? 'Enlace de Chess.com no reconocido. Ejemplo: https://www.chess.com/game/live/123456789'
        : 'Unrecognized Chess.com game URL. Example: https://www.chess.com/game/live/123456789'
    );
  }

  const qs = new URLSearchParams({ id: ref.id });
  if (ref.type !== 'unknown') qs.set('type', ref.type);

  const res = await fetch(`/api/chesscom/game?${qs.toString()}`, {
    headers: { Accept: 'application/json' },
    signal,
  });

  if (res.status === 404) {
    throw new Error(
      lang === 'es'
        ? `No se encontró la partida de Chess.com #${ref.id}.`
        : `Chess.com game #${ref.id} was not found.`
    );
  }
  if (!res.ok) {
    let errDetail = '';
    try {
      const errJson = (await res.json()) as { error?: string };
      errDetail = errJson.error ?? '';
    } catch {
      // ignore
    }
    throw new Error(
      errDetail ||
        (lang === 'es'
          ? `No se pudo importar la partida de Chess.com (HTTP ${res.status}). Si usas una build estática sin servidor local, pega el PGN o importa por usuario.`
          : `Could not import Chess.com game URL (HTTP ${res.status}). If running a static build without the local server, paste the PGN or import by username.`)
    );
  }

  const data = (await res.json()) as {
    id: string;
    type: 'live' | 'daily';
    url: string;
    pgn: string | null;
    ecoUrl?: string;
    callbackGame?: ChessComCallbackPayload;
  };

  const pgnText =
    data.pgn && data.pgn.trim()
      ? data.pgn
      : data.callbackGame
        ? buildPgnFromChessComCallback(data.callbackGame)
        : '';

  if (!pgnText) {
    throw new Error(
      lang === 'es'
        ? 'No se pudieron obtener las jugadas de esta partida de Chess.com.'
        : 'Could not retrieve moves for this Chess.com game.'
    );
  }

  const parsed = parsePgnToGameData(pgnText, 'chesscom', lang);
  const openingName = parseChessComOpeningName(data.ecoUrl);
  return {
    ...parsed,
    id: `cc-${data.id}`,
    url: data.url,
    speed: data.callbackGame?.typeName || parsed.speed || data.type,
    createdAt: data.callbackGame?.endTime ? data.callbackGame.endTime * 1000 : parsed.createdAt,
    opening: parsed.opening ?? (openingName ? { name: openingName } : undefined),
  };
}
