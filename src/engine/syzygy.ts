import type { Language } from '../config/i18n';

export type SyzygyCategory =
  | 'win'
  | 'maybe-win'
  | 'cursed-win'
  | 'draw'
  | 'blessed-loss'
  | 'maybe-loss'
  | 'loss';

export interface SyzygyMove {
  uci: string;
  san: string;
  category: SyzygyCategory;
  dtz: number | null;
  dtm: number | null;
}

export interface SyzygyResult {
  fen: string;
  pieceCount: number;
  category: SyzygyCategory;
  dtz: number | null;
  dtm: number | null;
  checkmate: boolean;
  stalemate: boolean;
  insufficientMaterial: boolean;
  topMoves: SyzygyMove[];
}

const SYZYGY_CACHE_MAX = 120;
const syzygyCache = new Map<string, SyzygyResult | null>();

export function clearSyzygyCache(): void {
  syzygyCache.clear();
}

/**
 * Count total pieces (including kings) on the board from a FEN string.
 */
export function countPiecesOnBoard(fen: string): number {
  const boardPart = fen.split(' ')[0] ?? '';
  let count = 0;
  for (const ch of boardPart) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      count += 1;
    }
  }
  return count;
}

/**
 * Invert move category from opponent's reply perspective back to the side-to-move's perspective.
 * In Lichess Syzygy JSON, each `moves[i].category` is the resulting position's verdict for the
 * *opponent* (next player to move), so `'loss'` on a move means the mover WINS!
 */
function invertCategory(cat: string): SyzygyCategory {
  switch (cat) {
    case 'loss':
      return 'win';
    case 'maybe-loss':
      return 'maybe-win';
    case 'blessed-loss':
      return 'cursed-win';
    case 'win':
      return 'loss';
    case 'maybe-win':
      return 'maybe-loss';
    case 'cursed-win':
      return 'blessed-loss';
    default:
      return 'draw';
  }
}

function normalizeCategory(cat: string): SyzygyCategory {
  switch (cat) {
    case 'win':
    case 'maybe-win':
    case 'cursed-win':
    case 'draw':
    case 'blessed-loss':
    case 'maybe-loss':
    case 'loss':
      return cat;
    default:
      return 'draw';
  }
}

/**
 * Query Lichess's public 7-piece Syzygy tablebase when <= 7 pieces remain.
 * Returns `null` cleanly for > 7 pieces, offline environments, or rate limits.
 */
export async function fetchSyzygyTablebase(
  fen: string,
  signal?: AbortSignal
): Promise<SyzygyResult | null> {
  const pieceCount = countPiecesOnBoard(fen);
  if (pieceCount < 2 || pieceCount > 7) return null;

  const cacheKey = fen.split(' ').slice(0, 4).join(' ');
  if (syzygyCache.has(cacheKey)) {
    return syzygyCache.get(cacheKey) ?? null;
  }

  try {
    const res = await fetch(
      `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`,
      {
        headers: { Accept: 'application/json' },
        signal,
      }
    );
    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as {
      category?: string;
      dtz?: number | null;
      dtm?: number | null;
      checkmate?: boolean;
      stalemate?: boolean;
      insufficient_material?: boolean;
      moves?: Array<{
        uci?: string;
        san?: string;
        category?: string;
        dtz?: number | null;
        dtm?: number | null;
      }>;
    };

    const result: SyzygyResult = {
      fen,
      pieceCount,
      category: normalizeCategory(data.category ?? 'draw'),
      dtz: typeof data.dtz === 'number' ? data.dtz : null,
      dtm: typeof data.dtm === 'number' ? data.dtm : null,
      checkmate: Boolean(data.checkmate),
      stalemate: Boolean(data.stalemate),
      insufficientMaterial: Boolean(data.insufficient_material),
      topMoves: Array.isArray(data.moves)
        ? data.moves
            .filter((m) => typeof m.uci === 'string' && typeof m.san === 'string')
            .slice(0, 3)
            .map((m) => ({
              uci: m.uci!,
              san: m.san!,
              category: invertCategory(m.category ?? 'draw'),
              dtz: typeof m.dtz === 'number' ? Math.abs(m.dtz) : null,
              dtm: typeof m.dtm === 'number' ? Math.abs(m.dtm) : null,
            }))
        : [],
    };

    if (syzygyCache.size >= SYZYGY_CACHE_MAX) {
      const oldest = syzygyCache.keys().next().value;
      if (oldest) syzygyCache.delete(oldest);
    }
    syzygyCache.set(cacheKey, result);
    return result;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return null;
  }
}

export function formatSyzygyBadge(result: SyzygyResult, lang: Language = 'en'): string {
  const verdict =
    result.category === 'win' || result.category === 'maybe-win'
      ? lang === 'es'
        ? 'GANADO'
        : 'WIN'
      : result.category === 'cursed-win'
        ? lang === 'es'
          ? 'TABLAS (50 jug.)'
          : 'CURSED WIN'
        : result.category === 'loss' || result.category === 'maybe-loss'
          ? lang === 'es'
            ? 'PERDIDO'
            : 'LOSS'
          : result.category === 'blessed-loss'
            ? lang === 'es'
              ? 'TABLAS (50 jug.)'
              : 'BLESSED LOSS'
            : lang === 'es'
              ? 'TABLAS'
              : 'DRAW';

  if (result.dtm !== null) {
    return `Syzygy: ${verdict} · DTM ${Math.abs(result.dtm)}`;
  }
  if (result.dtz !== null) {
    return `Syzygy: ${verdict} · DTZ ${Math.abs(result.dtz)}`;
  }
  return `Syzygy: ${verdict}`;
}
