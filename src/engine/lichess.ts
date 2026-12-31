import { Chess } from 'chess.js';
import type {
  AnalyzedMove,
  GameData,
  LichessGameSummary,
  Score,
} from '../types/chess';
import { TRANSLATIONS, type Language } from '../config/i18n';
import { classifyMove } from './classification';
import { detectLikelySacrifice } from './boardFacts';
import { detectOpeningFromMoves } from './openingBook';
import { uciPvToSan } from './stockfish';

interface LichessAnalysisEntry {
  eval?: number;
  mate?: number;
  best?: string;
  variation?: string;
  judgment?: {
    name?: string;
    comment?: string;
  };
}

interface LichessApiGame {
  id: string;
  rated?: boolean;
  speed?: string;
  createdAt?: number;
  status?: string;
  winner?: 'white' | 'black';
  players?: {
    white?: { user?: { name?: string }; rating?: number; aiLevel?: number };
    black?: { user?: { name?: string }; rating?: number; aiLevel?: number };
  };
  opening?: {
    eco?: string;
    name?: string;
    ply?: number;
  };
  moves?: string;
  pgn?: string;
  clocks?: number[];
  analysis?: LichessAnalysisEntry[];
  initialFen?: string;
}

/**
 * Extract an 8-character Lichess game ID from a URL or bare ID.
 */
export function extractLichessGameId(input: string): string | null {
  const trimmed = input.trim();
  // Bare 8-char or 12-char Lichess game ID (first 8 chars are the game ID)
  if (/^[a-zA-Z0-9]{8,12}$/.test(trimmed)) {
    return trimmed.slice(0, 8);
  }
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (!url.hostname.includes('lichess.org')) return null;
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return null;
    // Handle /game/export/{id} or /{id} or /{id}/black
    const candidate =
      segments[0] === 'game' && segments[1] === 'export' ? segments[2] : segments[0];
    if (candidate && /^[a-zA-Z0-9]{8,12}$/.test(candidate)) {
      return candidate.slice(0, 8);
    }
  } catch {
    return null;
  }
  return null;
}

function formatCentisecondsClock(cs: number): string {
  const totalSec = Math.max(0, Math.floor(cs / 100));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function analysisEntryToScore(entry?: LichessAnalysisEntry): Score | null {
  if (!entry) return null;
  if (typeof entry.mate === 'number') {
    return { type: 'mate', value: entry.mate };
  }
  if (typeof entry.eval === 'number') {
    return { type: 'cp', value: entry.eval };
  }
  return null;
}

function uciToSingleSan(fen: string, uci?: string): string | null {
  if (!uci || uci.length < 4) return null;
  const res = uciPvToSan(fen, [uci], 1);
  return res[0] ?? null;
}

export function lichessJsonToGameData(data: LichessApiGame): GameData {
  const initialFen =
    data.initialFen && data.initialFen !== 'startpos'
      ? data.initialFen
      : new Chess().fen();

  const chess = new Chess(initialFen);
  const sanList = (data.moves ?? '').trim().split(/\s+/).filter(Boolean);
  const analysis = data.analysis ?? [];
  const clocks = data.clocks ?? [];
  const localBook = detectOpeningFromMoves(sanList, initialFen);
  const openingPly = Math.max(data.opening?.ply ?? 0, localBook?.bookPlies ?? 0);

  const moves: AnalyzedMove[] = [];

  for (let i = 0; i < sanList.length; i++) {
    const fenBefore = chess.fen();
    const moveObj = chess.move(sanList[i]);
    if (!moveObj) break;
    const fenAfter = chess.fen();

    const ply = i + 1;
    const uci = `${moveObj.from}${moveObj.to}${moveObj.promotion ?? ''}`;

    // Lichess analysis[i] evaluates the position AFTER ply (i+1)
    const evalBefore: Score | null =
      i === 0
        ? analysis.length > 0
          ? { type: 'cp', value: 20 }
          : null
        : analysisEntryToScore(analysis[i - 1]);
    const isCheckmate = chess.isCheckmate();
    const rawEvalAfter = analysisEntryToScore(analysis[i]);
    const evalAfter: Score | null = isCheckmate
      ? { type: 'mate', value: 0, winner: moveObj.color }
      : rawEvalAfter ?? (chess.isDraw() && analysis.length > 0 ? { type: 'cp', value: 0 } : null);

    const entryAfter = analysis[i];
    const bestMoveUci = entryAfter?.best ?? null;
    const bestMoveSan = bestMoveUci ? uciToSingleSan(fenBefore, bestMoveUci) : null;

    let quality = null;
    let winProbBefore = null;
    let winProbAfter = null;
    let winProbLoss = null;

    if (evalBefore && evalAfter) {
      const classified = classifyMove({
        color: moveObj.color,
        uci,
        evalBefore,
        evalAfter,
        bestMoveUci,
        isBook: openingPly > 0 && ply <= Math.min(openingPly, 10),
        isSacrifice: detectLikelySacrifice(fenBefore, uci, moveObj.color),
        isCheckmate,
      });
      quality = classified.quality;
      winProbBefore = classified.winProbBefore;
      winProbAfter = classified.winProbAfter;
      winProbLoss = classified.winProbLoss;
    }

    // If Lichess gave a variation string (SAN moves starting from fenBefore), store as topLine
    const variationSan = entryAfter?.variation
      ? entryAfter.variation.trim().split(/\s+/).filter(Boolean)
      : [];

    const topLinesBefore =
      bestMoveUci && evalBefore
        ? [
            {
              multipv: 1,
              score: evalBefore,
              depth: 18,
              pvUci: [bestMoveUci],
              pvSan: variationSan.length > 0 ? variationSan : bestMoveSan ? [bestMoveSan] : [],
            },
          ]
        : [];

    moves.push({
      ply,
      moveNumber: Math.floor(i / 2) + 1,
      color: moveObj.color,
      san: moveObj.san,
      uci,
      from: moveObj.from,
      to: moveObj.to,
      fenBefore,
      fenAfter,
      evalBefore,
      evalAfter,
      winProbBefore,
      winProbAfter,
      winProbLoss,
      quality,
      bestMoveUci,
      bestMoveSan,
      topLinesBefore,
      refutationLine: null,
      clock: typeof clocks[i] === 'number' ? formatCentisecondsClock(clocks[i]) : null,
      lichessComment: entryAfter?.judgment?.comment ?? null,
    });
  }

  const whiteName =
    data.players?.white?.user?.name ??
    (data.players?.white?.aiLevel ? `Stockfish Lv.${data.players.white.aiLevel}` : 'White');
  const blackName =
    data.players?.black?.user?.name ??
    (data.players?.black?.aiLevel ? `Stockfish Lv.${data.players.black.aiLevel}` : 'Black');

  const result =
    data.winner === 'white'
      ? '1-0'
      : data.winner === 'black'
        ? '0-1'
        : data.status === 'draw' || data.status === 'stalemate'
          ? '1/2-1/2'
          : '*';

  return {
    id: data.id,
    source: 'lichess',
    url: `https://lichess.org/${data.id}`,
    white: { name: whiteName, rating: data.players?.white?.rating },
    black: { name: blackName, rating: data.players?.black?.rating },
    result,
    opening: data.opening?.name
      ? { eco: data.opening.eco, name: data.opening.name }
      : localBook
        ? { eco: localBook.eco, name: localBook.name }
        : undefined,
    speed: data.speed,
    createdAt: data.createdAt,
    pgn: data.pgn ?? chess.pgn(),
    initialFen,
    moves,
  };
}

/**
 * Fetch a single public Lichess game by URL or ID, including existing Stockfish evals.
 */
export async function fetchLichessGame(
  urlOrId: string,
  lang: Language = 'en'
): Promise<GameData> {
  const errT = TRANSLATIONS[lang].errors;
  const id = extractLichessGameId(urlOrId);
  if (!id) {
    throw new Error(errT.invalidLichessUrl);
  }

  const res = await fetch(
    `https://lichess.org/game/export/${id}?evals=true&clocks=true&opening=true&literate=true&pgnInJson=true`,
    {
      headers: { Accept: 'application/json' },
    }
  );

  if (res.status === 404) {
    throw new Error(errT.gameNotFound(id));
  }
  if (!res.ok) {
    throw new Error(errT.lichessHttpError(res.status));
  }

  const json = (await res.json()) as LichessApiGame;
  return lichessJsonToGameData(json);
}

/**
 * Fetch recent public games for a Lichess username (NDJSON stream).
 */
export async function fetchLichessUserGames(
  username: string,
  max = 15,
  lang: Language = 'en'
): Promise<LichessGameSummary[]> {
  const errT = TRANSLATIONS[lang].errors;
  const clean = username.trim().replace(/^@/, '');
  if (!clean) {
    throw new Error(errT.emptyUsername);
  }

  const res = await fetch(
    `https://lichess.org/api/games/user/${encodeURIComponent(clean)}?max=${max}&evals=true&opening=true&moves=false`,
    {
      headers: { Accept: 'application/x-ndjson' },
    }
  );

  if (res.status === 404) {
    throw new Error(errT.userNotFound(clean));
  }
  if (!res.ok) {
    throw new Error(errT.lichessHttpError(res.status));
  }

  const text = await res.text();
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const g = JSON.parse(line) as LichessApiGame;
    return {
      id: g.id,
      url: `https://lichess.org/${g.id}`,
      speed: g.speed ?? 'rapid',
      rated: Boolean(g.rated),
      createdAt: g.createdAt ?? Date.now(),
      white: {
        name: g.players?.white?.user?.name ?? 'Anonymous',
        rating: g.players?.white?.rating,
      },
      black: {
        name: g.players?.black?.user?.name ?? 'Anonymous',
        rating: g.players?.black?.rating,
      },
      winner: g.winner,
      status: g.status ?? 'unknown',
      opening: g.opening?.name ? { eco: g.opening.eco, name: g.opening.name } : undefined,
      hasAnalysis: Array.isArray(g.analysis) && g.analysis.length > 0,
    };
  });
}

function parseEvalComment(comment: string): Score | null {
  const evalMatch = comment.match(/\[%eval\s+(#?-?\d+(?:\.\d+)?)\]/);
  if (!evalMatch) return null;
  const raw = evalMatch[1];
  if (raw.startsWith('#')) {
    const mateVal = parseInt(raw.slice(1), 10);
    if (!Number.isNaN(mateVal)) return { type: 'mate', value: mateVal };
    return null;
  }
  const pawns = parseFloat(raw);
  if (!Number.isNaN(pawns)) {
    return { type: 'cp', value: Math.round(pawns * 100) };
  }
  return null;
}

function parseClockComment(comment: string): string | null {
  const clkMatch = comment.match(/\[%clk\s+([^\]]+)\]/);
  return clkMatch ? clkMatch[1] : null;
}

/**
 * Detect whether a pasted string looks like a standalone FEN position (4-6 space-separated fields).
 */
export function isLikelyFen(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  const parts = trimmed.split(/\s+/);
  if (parts.length < 4 || parts.length > 6) return false;
  return (
    parts[0].split('/').length === 8 &&
    (parts[1] === 'w' || parts[1] === 'b')
  );
}

/**
 * Load a standalone FEN position as a playable/analyzable GameData object.
 */
export function parseFenToGameData(fenText: string, lang: Language = 'en'): GameData {
  const trimmed = fenText.trim();
  let chess: Chess;
  try {
    chess = new Chess(trimmed);
  } catch {
    throw new Error(
      lang === 'es' ? 'FEN inválido. Revisa la posición.' : 'Invalid FEN position.'
    );
  }

  return {
    id: `fen-${Date.now()}`,
    source: 'fen',
    white: { name: 'White' },
    black: { name: 'Black' },
    result: '*',
    opening: { name: lang === 'es' ? 'Posición FEN' : 'Custom FEN Position' },
    pgn: `[SetUp "1"]\n[FEN "${chess.fen()}"]\n\n*`,
    initialFen: chess.fen(),
    moves: [],
  };
}

/**
 * Export a GameData object as a clean annotated PGN with `[%eval ...]` and `[%clk ...]`
 * tags compatible with Lichess Studies and ChessBase.
 */
export function exportAnnotatedPgn(game: GameData): string {
  const headers: string[] = [
    `[Event "cAIssa Game Review"]`,
    game.url ? `[Site "${game.url}"]` : `[Site "cAIssa Local"]`,
    `[White "${game.white.name.replace(/"/g, '')}"]`,
    `[Black "${game.black.name.replace(/"/g, '')}"]`,
    game.white.rating ? `[WhiteElo "${game.white.rating}"]` : '',
    game.black.rating ? `[BlackElo "${game.black.rating}"]` : '',
    `[Result "${game.result || '*'}"]`,
    game.opening?.eco ? `[ECO "${game.opening.eco}"]` : '',
    game.opening?.name ? `[Opening "${game.opening.name.replace(/"/g, '')}"]` : '',
  ].filter(Boolean);

  const defaultStartFen = new Chess().fen();
  if (game.initialFen && game.initialFen !== defaultStartFen) {
    headers.push('[SetUp "1"]', `[FEN "${game.initialFen}"]`);
  }

  const tokens: string[] = [];
  let prevHadComment = false;
  for (const m of game.moves) {
    if (m.color === 'w') {
      tokens.push(`${m.moveNumber}. ${m.san}`);
    } else if (m.ply === 1 || prevHadComment) {
      tokens.push(`${m.moveNumber}... ${m.san}`);
    } else {
      tokens.push(m.san);
    }

    const annotations: string[] = [];
    if (m.evalAfter) {
      if (m.evalAfter.type === 'mate') {
        annotations.push(`[%eval #${m.evalAfter.value}]`);
      } else {
        annotations.push(`[%eval ${(m.evalAfter.value / 100).toFixed(2)}]`);
      }
    }
    if (m.clock) {
      annotations.push(`[%clk ${m.clock}]`);
    }
    if (annotations.length > 0) {
      tokens.push(`{ ${annotations.join(' ')} }`);
      prevHadComment = true;
    } else {
      prevHadComment = false;
    }
  }

  tokens.push(game.result || '*');
  return `${headers.join('\n')}\n\n${tokens.join(' ')}\n`;
}

/**
 * Parse any standard PGN (including Lichess / Chess.com PGNs with [%eval] tags) or standalone FEN.
 */
export function parsePgnToGameData(
  pgnText: string,
  source: GameData['source'] = 'pgn',
  lang: Language = 'en'
): GameData {
  if (isLikelyFen(pgnText)) {
    return parseFenToGameData(pgnText, lang);
  }
  const chess = new Chess();
  try {
    chess.loadPgn(pgnText.trim());
  } catch {
    throw new Error(TRANSLATIONS[lang].errors.invalidPgn);
  }

  const headers = chess.getHeaders();
  const commentsMap = new Map<string, string>();
  for (const c of chess.getComments()) {
    commentsMap.set(c.fen, c.comment);
  }

  const history = chess.history({ verbose: true });
  const initialFen = headers.FEN || new Chess().fen();
  const replay = new Chess(initialFen);

  const evals: (Score | null)[] = [];
  const clocks: (string | null)[] = [];
  const rawComments: (string | null)[] = [];

  for (const m of history) {
    replay.move(m.san);
    const comment = commentsMap.get(replay.fen()) ?? '';
    evals.push(comment ? parseEvalComment(comment) : null);
    clocks.push(comment ? parseClockComment(comment) : null);
    const cleanedComment = comment
      .replace(/\[%[^\]]+\]/g, '')
      .trim();
    rawComments.push(cleanedComment || null);
  }

  const hasAnyEval = evals.some((e) => e !== null);
  const localBook = detectOpeningFromMoves(
    history.map((h) => h.san),
    initialFen
  );
  const bookPlies = localBook?.bookPlies ?? 0;
  const replay2 = new Chess(initialFen);
  const moves: AnalyzedMove[] = [];

  for (let i = 0; i < history.length; i++) {
    const fenBefore = replay2.fen();
    const moveObj = replay2.move(history[i].san);
    const fenAfter = replay2.fen();
    const uci = `${moveObj.from}${moveObj.to}${moveObj.promotion ?? ''}`;

    const isCheckmate = replay2.isCheckmate();
    const evalBefore: Score | null =
      i === 0 ? (hasAnyEval ? { type: 'cp', value: 20 } : null) : evals[i - 1];
    const evalAfter: Score | null = isCheckmate
      ? { type: 'mate', value: 0, winner: moveObj.color }
      : evals[i] ?? (replay2.isDraw() && hasAnyEval ? { type: 'cp', value: 0 } : null);

    let quality = null;
    let winProbBefore = null;
    let winProbAfter = null;
    let winProbLoss = null;

    if (evalBefore && evalAfter) {
      const classified = classifyMove({
        color: moveObj.color,
        uci,
        evalBefore,
        evalAfter,
        isBook: bookPlies > 0 && i < bookPlies,
        isSacrifice: detectLikelySacrifice(fenBefore, uci, moveObj.color),
        isCheckmate,
      });
      quality = classified.quality;
      winProbBefore = classified.winProbBefore;
      winProbAfter = classified.winProbAfter;
      winProbLoss = classified.winProbLoss;
    }

    moves.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: moveObj.color,
      san: moveObj.san,
      uci,
      from: moveObj.from,
      to: moveObj.to,
      fenBefore,
      fenAfter,
      evalBefore,
      evalAfter,
      winProbBefore,
      winProbAfter,
      winProbLoss,
      quality,
      bestMoveUci: null,
      bestMoveSan: null,
      topLinesBefore: [],
      refutationLine: null,
      clock: clocks[i],
      lichessComment: rawComments[i],
    });
  }

  let safeUrl: string | undefined;
  if (headers.Site) {
    try {
      const parsed = new URL(headers.Site);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeUrl = parsed.toString();
      }
    } catch {
      safeUrl = undefined;
    }
  }

  return {
    id: headers.Site?.split('/').pop() || `pgn-${Date.now()}`,
    source,
    url: safeUrl,
    white: {
      name: headers.White || 'White',
      rating: headers.WhiteElo ? parseInt(headers.WhiteElo, 10) || undefined : undefined,
    },
    black: {
      name: headers.Black || 'Black',
      rating: headers.BlackElo ? parseInt(headers.BlackElo, 10) || undefined : undefined,
    },
    result: headers.Result || '*',
    opening: headers.Opening
      ? { eco: headers.ECO || localBook?.eco, name: headers.Opening }
      : localBook
        ? { eco: localBook.eco, name: localBook.name }
        : headers.ECO
          ? { eco: headers.ECO, name: headers.ECO }
          : undefined,
    pgn: pgnText.trim(),
    initialFen,
    moves,
  };
}

/**
 * Built-in instructive sample game (Opera Game - Morphy vs Duke Karl & Count Isouard, 1858)
 * with pre-populated Stockfish evaluations so cAIssa works immediately on first load.
 */
export const SAMPLE_OPERA_GAME_PGN = `[Event "Sample Game — The Opera Game (1858)"]
[Site "https://lichess.org/sample-opera"]
[White "Paul Morphy"]
[Black "Duke Karl & Count Isouard"]
[WhiteElo "2600"]
[BlackElo "1550"]
[Result "1-0"]
[ECO "C41"]
[Opening "Philidor Defense"]

1. e4 { [%eval 0.20] } 1... e5 { [%eval 0.22] } 2. Nf3 { [%eval 0.25] } 2... d6 { [%eval 0.55] } 3. d4 { [%eval 0.52] } 3... Bg4 { [%eval 1.15] } 4. dxe5 { [%eval 1.10] } 4... Bxf3 { [%eval 1.25] } 5. Qxf3 { [%eval 1.20] } 5... dxe5 { [%eval 1.25] } 6. Bc4 { [%eval 1.20] } 6... Nf6 { [%eval 1.35] } 7. Qb3 { [%eval 1.30] } 7... Qe7 { [%eval 1.90] } 8. Nc3 { [%eval 1.45] } 8... c6 { [%eval 1.85] } 9. Bg5 { [%eval 1.75] } 9... b5 { [%eval 4.20] } 10. Nxb5 { [%eval 4.35] } 10... cxb5 { [%eval 4.50] } 11. Bxb5+ { [%eval 4.60] } 11... Nbd7 { [%eval 4.70] } 12. O-O-O { [%eval 4.85] } 12... Rd8 { [%eval 5.90] } 13. Rxd7 { [%eval 6.10] } 13... Rxd7 { [%eval 6.30] } 14. Rd1 { [%eval 6.40] } 14... Qe6 { [%eval #3] } 15. Bxd7+ { [%eval #2] } 15... Nxd7 { [%eval #2] } 16. Qb8+ { [%eval #1] } 16... Nxb8 { [%eval #1] } 17. Rd8# { [%eval #0] } 1-0`;

export const SAMPLE_CLUB_GAME_PGN = `[Event "Club Game (~1200 ELO) — Instructive Tactics"]
[White "ClubPlayerA"]
[Black "ClubPlayerB"]
[WhiteElo "1220"]
[BlackElo "1195"]
[Result "1-0"]
[ECO "C50"]
[Opening "Italian Game"]

1. e4 { [%eval 0.20] } 1... e5 { [%eval 0.22] } 2. Nf3 { [%eval 0.25] } 2... Nc6 { [%eval 0.24] } 3. Bc4 { [%eval 0.20] } 3... Bc5 { [%eval 0.22] } 4. c3 { [%eval 0.18] } 4... Nf6 { [%eval 0.15] } 5. d4 { [%eval 0.12] } 5... exd4 { [%eval 0.15] } 6. cxd4 { [%eval 0.10] } 6... Bb4+ { [%eval 0.15] } 7. Bd2 { [%eval 0.05] } 7... Nxe4 { [%eval 1.45] } 8. Bxb4 { [%eval 1.50] } 8... Nxb4 { [%eval 1.60] } 9. Bxf7+ { [%eval 1.75] } 9... Kxf7 { [%eval 1.80] } 10. Qb3+ { [%eval 1.90] } 10... d5 { [%eval 2.10] } 11. Ne5+ { [%eval 1.20] } 11... Kf8 { [%eval 3.40] } 12. Qxb4+ { [%eval 3.50] } 12... Qe7 { [%eval 3.30] } 13. Qb3 { [%eval 1.10] } 13... c6 { [%eval 1.25] } 14. O-O { [%eval 1.20] } 14... Bf5 { [%eval 2.90] } 15. f3 { [%eval 3.10] } 15... Nf6 { [%eval 3.40] } 16. Nc3 { [%eval 3.30] } 16... g6 { [%eval 4.80] } 17. Rae1 { [%eval 4.90] } 17... Kg7 { [%eval 7.50] } 18. Nxg6 { [%eval 7.80] } 1-0`;
