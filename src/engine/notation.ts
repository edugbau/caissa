/**
 * Global chess notation formatter supporting:
 * - 'san-en'   : International algebraic (K Q R B N)
 * - 'san-es'   : Spanish algebraic (R D T A C)
 * - 'figurine' : Figurine algebraic (♔ ♕ ♖ ♗ ♘)
 *
 * Pure and safe: only transforms uppercase English piece letters at the start of a
 * SAN move token or right after `=` (promotions), never altering file letters (`a-h`),
 * castling (`O-O`, `O-O-O`), move numbers, or punctuation.
 */

export type NotationStyle = 'san-en' | 'san-es' | 'figurine';

const EN_TO_ES: Record<string, string> = {
  K: 'R',
  Q: 'D',
  R: 'T',
  B: 'A',
  N: 'C',
};

// Solid filled chess figurines (U+265A..U+265E) stay crisp and legible at 11-13px
// in monospace PV lines and move tables where outlined glyphs (♔♕♖♗♘) look faint.
const EN_TO_FIGURINE: Record<string, string> = {
  K: '♚',
  Q: '♛',
  R: '♜',
  B: '♝',
  N: '♞',
};

/**
 * Format a single international SAN move (with optional leading move number like `7...Nxe4`
 * or `8.Bxb4`) according to the chosen `NotationStyle`.
 */
export function formatSan(san: string, style: NotationStyle): string {
  if (!san || style === 'san-en') return san;
  const map = style === 'san-es' ? EN_TO_ES : EN_TO_FIGURINE;

  // Preserve optional move number prefix (e.g. "7...", "12.")
  const match = san.match(/^(\d+\.{1,3}\s*)(.*)$/);
  const prefix = match ? match[1] : '';
  const body = match ? match[2] : san;

  if (!body || body.startsWith('O-O')) return san;

  const formattedBody = body
    .replace(/^[KQRBN]/, (ch) => map[ch] ?? ch)
    .replace(/=([QRBN])/, (_m, p: string) => `=${map[p] ?? p}`);

  return `${prefix}${formattedBody}`;
}

/**
 * Format a space-separated move sequence or PV string (e.g. `8.Bxb4 Nxb4 9.Bxf7+ Kxf7`)
 * according to the chosen `NotationStyle`.
 */
export function formatMoveSequence(sequence: string, style: NotationStyle): string {
  if (!sequence || style === 'san-en') return sequence;
  return sequence
    .split(/(\s+)/)
    .map((part) => (part.trim() ? formatSan(part, style) : part))
    .join('');
}
