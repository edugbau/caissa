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
 * Matches SAN chess moves (with optional move numbers like `8.Bxb4`, `7...Bxd2+`, `O-O`, `Nxb4`, `exd5`)
 * as well as standalone square coordinates (`f7`, `b4`, `e4`, `d5`).
 * Move patterns come first so `8.Bxb4` or `7...Nxe4` matches as one move token, not a move + square.
 */
const CHESS_PROSE_TOKEN_RE =
  /(\b\d{1,3}\.{1,3}(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?![A-Za-z0-9])|\b(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][18]=[QRBN][+#]?)(?![A-Za-z0-9])|\b[a-h][1-8]\b(?![A-Za-z0-9]))/g;

const STANDALONE_SQUARE_RE = /^[a-h][1-8]$/;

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
      const moved = chess.move(cleanSan);
      const checkSuffixMatches =
        (!cleanSan.endsWith('+') || moved.san.endsWith('+') || moved.san.endsWith('#')) &&
        (!cleanSan.endsWith('#') || moved.san.endsWith('#'));
      if (moved && checkSuffixMatches) {
        return {
          square: moved.to,
          from: moved.from,
          to: moved.to,
          label: cleanSan,
        };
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

  const destMatch = cleanSan.match(/([a-h][1-8])(?=(?:=[QRBN])?[+#]?$)/);
  if (destMatch) {
    return { square: destMatch[1], label: cleanSan };
  }

  return null;
}
