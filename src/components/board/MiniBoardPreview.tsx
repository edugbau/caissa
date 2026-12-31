import { createElement, memo, useMemo } from 'react';
import { Chess, type PieceSymbol } from 'chess.js';
import type { Side } from '../../types/chess';

const PIECE_CLASS: Record<PieceSymbol, string> = {
  k: 'king',
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn',
};

interface MiniBoardPreviewProps {
  fen: string;
  orientation?: Side;
  size?: number;
  className?: string;
}

/**
 * Lightweight, zero-JS-engine chessboard thumbnail using the active theme's
 * `--board-svg` squares and Chessground's crisp cburnett SVG piece sprites.
 */
export const MiniBoardPreview = memo(function MiniBoardPreview({
  fen,
  orientation = 'w',
  size,
  className = '',
}: MiniBoardPreviewProps) {
  const resolvedSize = size ?? (className ? undefined : 96);
  const pieces = useMemo(() => {
    try {
      const chess = new Chess(fen);
      const board = chess.board();
      const items: Array<{
        key: string;
        leftPct: number;
        topPct: number;
        colorClass: 'white' | 'black';
        roleClass: string;
      }> = [];

      for (let displayRow = 0; displayRow < 8; displayRow++) {
        for (let displayCol = 0; displayCol < 8; displayCol++) {
          const boardRow = orientation === 'w' ? displayRow : 7 - displayRow;
          const boardCol = orientation === 'w' ? displayCol : 7 - displayCol;
          const cell = board[boardRow]?.[boardCol];
          if (!cell) continue;
          items.push({
            key: `${displayRow}-${displayCol}`,
            leftPct: displayCol * 12.5,
            topPct: displayRow * 12.5,
            colorClass: cell.color === 'w' ? 'white' : 'black',
            roleClass: PIECE_CLASS[cell.type],
          });
        }
      }
      return items;
    } catch {
      return [];
    }
  }, [fen, orientation]);

  return (
    <div
      aria-hidden="true"
      className={`relative shrink-0 overflow-hidden select-none ${className}`}
      style={{
        ...(resolvedSize !== undefined
          ? { width: `${resolvedSize}px`, height: `${resolvedSize}px` }
          : {}),
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius)',
      }}
    >
      <div
        className="cg-wrap relative h-full w-full"
        style={{
          backgroundImage: 'var(--board-svg)',
          backgroundSize: '25% 25%',
        }}
      >
        {pieces.map((p) =>
          createElement('piece', {
            key: p.key,
            className: `${p.colorClass} ${p.roleClass}`,
            style: {
              position: 'absolute',
              width: '12.5%',
              height: '12.5%',
              left: `${p.leftPct}%`,
              top: `${p.topPct}%`,
              backgroundSize: 'cover',
              pointerEvents: 'none',
            },
          })
        )}
      </div>
    </div>
  );
});
