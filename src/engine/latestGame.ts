import type { GameData, Side } from '../types/chess';
import { TRANSLATIONS, type Language } from '../config/i18n';
import type { ScanPlatform } from './batchScanner';
import { fetchChessComUserGames } from './chesscom';
import { lichessJsonToGameData, parsePgnToGameData } from './lichess';

export interface LatestGameResult {
  game: GameData;
  userSide: Side;
  gameId: string;
}

/**
 * Fetch the single most recently finished standard game for a Lichess or Chess.com username,
 * including server evaluations (when available on Lichess), clocks, and opening metadata.
 */
export async function fetchLatestGameForUser(
  platform: ScanPlatform,
  username: string,
  lang: Language = 'en',
  signal?: AbortSignal
): Promise<LatestGameResult> {
  const cleanUser = username.trim().replace(/^@/, '');
  if (!cleanUser) {
    throw new Error(
      platform === 'chesscom'
        ? lang === 'es'
          ? 'Introduce un usuario de Chess.com.'
          : 'Enter a Chess.com username.'
        : TRANSLATIONS[lang].errors.emptyUsername
    );
  }

  const lowerUser = cleanUser.toLowerCase();

  if (platform === 'lichess') {
    const errT = TRANSLATIONS[lang].errors;
    const res = await fetch(
      `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?max=1&evals=true&clocks=true&opening=true&pgnInJson=true&perfType=blitz,rapid,classical,bullet`,
      {
        headers: { Accept: 'application/x-ndjson' },
        signal,
      }
    );

    if (res.status === 404) throw new Error(errT.userNotFound(cleanUser));
    if (!res.ok) throw new Error(errT.lichessHttpError(res.status));

    const text = await res.text();
    const firstLine = text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean);

    if (!firstLine) {
      throw new Error(TRANSLATIONS[lang].importModal.noGamesFound);
    }

    const raw = JSON.parse(firstLine);
    const game = lichessJsonToGameData(raw);
    const userSide: Side = game.black.name.toLowerCase() === lowerUser ? 'b' : 'w';
    return { game, userSide, gameId: game.id };
  }

  const summaries = await fetchChessComUserGames(cleanUser, 1, lang, signal);
  const latest = summaries[0];
  if (!latest || !latest.pgn) {
    throw new Error(TRANSLATIONS[lang].importModal.noGamesFound);
  }

  const parsed = parsePgnToGameData(latest.pgn, 'pgn', lang);
  const game: GameData = {
    ...parsed,
    id: `cc-${latest.id}`,
    url: latest.url,
    speed: latest.speed,
    createdAt: latest.createdAt,
    opening: parsed.opening ?? latest.opening,
  };
  const userSide: Side =
    game.black.name.toLowerCase() === lowerUser ||
    latest.black.name.toLowerCase() === lowerUser
      ? 'b'
      : 'w';

  return { game, userSide, gameId: game.id };
}
