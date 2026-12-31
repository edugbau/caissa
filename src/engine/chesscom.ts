import type { LichessGameSummary } from '../types/chess';
import type { Language } from '../config/i18n';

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
