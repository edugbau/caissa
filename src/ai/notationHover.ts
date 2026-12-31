import { Chess } from 'chess.js';

export interface ProseToken {
  type: 'text' | 'move' | 'square';
  text: string;
}

export interface HoverBoardAnnotation {
  /** Destination / referenced square (e.g. "f7", "b4") */
  square: string;
  /** Origin square when the hovered SAN move is legal on the visible board */
  from?: string;
  /** Destination square when the hovered SAN move is legal on the visible board */
  to?: string;
  /** Display label */
  label: string;
}

/**
 * Matches international SAN (`KQRBN`), Spanish SAN (`RDTAC`), and figurine SAN (`♔♕♖♗♘`)
 * chess moves (with optional move numbers like `8.Bxb4`, `8.Axb4`, `8.♗xb4`, `7...Cxd2+`, `O-O`)
 * as well as standalone square coordinates (`f7`, `b4`, `e4`, `d5`).
 */
const CHESS_PROSE_TOKEN_RE =
  /((?:\b\d{1,3}\.{1,3})?(?:O-O-O|O-O|[KQRBNDTAC♔♕♖♗♘♚♛♜♝♞][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBNDTAC♕♖♗♘♛♜♝♞])?[+#]?)(?![A-Za-z0-9])|\b\d{1,3}\.{1,3}(?:[a-h]?x?[a-h][1-8](?:=[QRBNDTAC♕♖♗♘♛♜♝♞])?[+#]?)(?![A-Za-z0-9])|\b(?:[a-h]x[a-h][1-8](?:=[QRBNDTAC♕♖♗♘♛♜♝♞])?[+#]?|[a-h][18]=[QRBNDTAC♕♖♗♘♛♜♝♞][+#]?)(?![A-Za-z0-9])|\b[a-h][1-8]\b(?![A-Za-z0-9]))/g;

const STANDALONE_SQUARE_RE = /^[a-h][1-8]$/;

const ES_TO_EN_PIECE: Record<string, string> = {
  R: 'K', // Rey -> King
  D: 'Q', // Dama -> Queen
  T: 'R', // Torre -> Rook
  A: 'B', // Alfil -> Bishop
  C: 'N', // Caballo -> Knight
};

const FIGURINE_TO_EN_PIECE: Record<string, string> = {
  '♔': 'K',
  '♕': 'Q',
  '♖': 'R',
  '♗': 'B',
  '♘': 'N',
  '♚': 'K',
  '♛': 'Q',
  '♜': 'R',
  '♝': 'B',
  '♞': 'N',
};

/**
 * Translate Spanish algebraic piece letters (D/T/A/C/R) and Unicode figurines (♔♕♖♗♘)
 * to international SAN (Q/R/B/N/K) so `chess.js` can validate legality cleanly.
 */
function buildSanCandidates(cleanSan: string): string[] {
  const normalizedFigurine = cleanSan
    .replace(/^[♔♕♖♗♘♚♛♜♝♞]/, (ch) => FIGURINE_TO_EN_PIECE[ch] ?? ch)
    .replace(/=([♕♖♗♘♛♜♝♞])/, (_m, p: string) => `=${FIGURINE_TO_EN_PIECE[p] ?? p}`);

  const candidates = [normalizedFigurine];
  const translated = normalizedFigurine
    .replace(/^[RDTAC]/, (ch) => ES_TO_EN_PIECE[ch] ?? ch)
    .replace(/=([DTAC])/, (_m, p: string) => `=${ES_TO_EN_PIECE[p] ?? p}`);
  if (translated !== normalizedFigurine) {
    candidates.push(translated);
  }
  return candidates;
}

export function tokenizeChessProse(text: string): ProseToken[] {
  if (!text) return [];
  const tokens: ProseToken[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(CHESS_PROSE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const raw = match[0];
    if (idx > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, idx) });
    }
    tokens.push({
      type: STANDALONE_SQUARE_RE.test(raw) ? 'square' : 'move',
      text: raw,
    });
    lastIndex = idx + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Resolve a hovered notation token against the currently displayed board FEN.
 * - For standalone squares (`f7`, `b4`): returns `{ square }` only (never invents a pawn arrow).
 * - For SAN moves (`8.Bxb4`, `Nxb4`, `10.Qb3+`, `O-O`): if the move is legal on `displayFen`,
 *   returns `{ square: to, from, to }` so the board can draw the exact arrow + target pulse.
 *   If it belongs to a future/other ply, returns `{ square: dest }` honestly without a fake arrow.
 */
export function resolveHoveredNotation(
  kind: 'move' | 'square',
  rawText: string,
  displayFen: string
): HoverBoardAnnotation | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (kind === 'square') {
    const sq = trimmed.toLowerCase();
    if (!STANDALONE_SQUARE_RE.test(sq)) return null;
    return { square: sq, label: sq };
  }

  const moveNumMatch = trimmed.match(/^(\d+)(\.{1,3})/);
  const explicitMoveNum = moveNumMatch ? parseInt(moveNumMatch[1], 10) : null;
  const isBlackNumbered = moveNumMatch?.[2] === '...';
  const isWhiteNumbered = moveNumMatch?.[2] === '.';
  const cleanSan = trimmed.replace(/^\d+\.{1,3}/, '');
  if (!cleanSan) return null;

  let turn: 'w' | 'b' = 'w';
  try {
    const chess = new Chess(displayFen);
    turn = chess.turn();
    // Only test legality if explicit move numbering (when present) matches the board's turn & move number
    const sideMatches =
      (!isBlackNumbered && !isWhiteNumbered) ||
      (isBlackNumbered && turn === 'b') ||
      (isWhiteNumbered && turn === 'w');
    const moveNumMatches = explicitMoveNum === null || explicitMoveNum === chess.moveNumber();

    if (sideMatches && moveNumMatches) {
      for (const candidate of buildSanCandidates(cleanSan)) {
        try {
          const probe = new Chess(displayFen);
          const moved = probe.move(candidate);
          const checkSuffixMatches =
            (!candidate.endsWith('+') || moved.san.endsWith('+') || moved.san.endsWith('#')) &&
            (!candidate.endsWith('#') || moved.san.endsWith('#'));
          if (moved && checkSuffixMatches) {
            return {
              square: moved.to,
              from: moved.from,
              to: moved.to,
              label: cleanSan,
            };
          }
        } catch {
          // Try next candidate
        }
      }
    }
  } catch {
    // Ignore invalid FEN or non-legal move in current ply — fall back to target square
  }

  // Fallback for future/non-legal moves: pulse the destination square honestly without an arrow
  const castleSide: 'w' | 'b' = isBlackNumbered ? 'b' : isWhiteNumbered ? 'w' : turn;
  if (cleanSan.startsWith('O-O-O')) {
    const sq = castleSide === 'w' ? 'c1' : 'c8';
    return { square: sq, label: cleanSan };
  }
  if (cleanSan.startsWith('O-O')) {
    const sq = castleSide === 'w' ? 'g1' : 'g8';
    return { square: sq, label: cleanSan };
  }

  const destMatch = cleanSan.match(/([a-h][1-8])(?=(?:=[QRBNDTAC♕♖♗♘♛♜♝♞])?[+#]?$)/);
  if (destMatch) {
    return { square: destMatch[1], label: cleanSan };
  }

  return null;
}
