import { memo } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { HighlightStyleOption } from '../../config/preferences';
import type { HoverBoardAnnotation } from '../../ai/notationHover';

interface BoardAnnotationsOverlayProps {
  shapes: DrawShape[];
  orientation: 'white' | 'black';
  highlightStyle: HighlightStyleOption;
  hoverAnnotation?: HoverBoardAnnotation | null;
}

const SQ = 100; // 800x800 viewBox => 100 units per square

function squareToGrid(sq: string, orientation: 'white' | 'black'): { col: number; row: number } | null {
  if (!sq || sq.length !== 2) return null;
  const file = sq.charCodeAt(0) - 97; // a=0..h=7
  const rank = parseInt(sq[1], 10) - 1; // 1=0..8=7
  if (file < 0 || file > 7 || rank < 0 || rank > 7 || Number.isNaN(rank)) return null;
  return {
    col: orientation === 'white' ? file : 7 - file,
    row: orientation === 'white' ? 7 - rank : rank,
  };
}

function squareCenter(sq: string, orientation: 'white' | 'black'): { x: number; y: number } | null {
  const g = squareToGrid(sq, orientation);
  if (!g) return null;
  return { x: g.col * SQ + SQ / 2, y: g.row * SQ + SQ / 2 };
}

export function isKnightVector(fromSq: string, toSq: string): boolean {
  if (fromSq.length !== 2 || toSq.length !== 2) return false;
  const df = Math.abs(fromSq.charCodeAt(0) - toSq.charCodeAt(0));
  const dr = Math.abs(parseInt(fromSq[1], 10) - parseInt(toSq[1], 10));
  return (df === 1 && dr === 2) || (df === 2 && dr === 1);
}

function resolveBrushStyle(brush?: string): { color: string; opacity: number } {
  switch (brush) {
    case 'green':
      return { color: 'var(--arrow-green)', opacity: 0.86 };
    case 'paleGreen':
      return { color: 'var(--arrow-green)', opacity: 0.82 };
    case 'red':
      return { color: 'var(--arrow-red)', opacity: 0.86 };
    case 'yellow':
      return { color: 'var(--arrow-yellow)', opacity: 0.88 };
    case 'blue':
      return { color: 'var(--arrow-blue)', opacity: 0.86 };
    case 'paleBlue':
      return { color: 'var(--arrow-engine)', opacity: 0.72 };
    case 'paleGrey':
      return { color: 'var(--arrow-engine-alt)', opacity: 0.46 };
    default:
      return { color: 'var(--arrow-engine)', opacity: 0.75 };
  }
}

/**
 * Refined straight arrow polygon with smart origin/tip inset so arrowheads
 * stay clear of piece silhouettes and highlighted target square borders.
 */
function buildStraightArrowPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  shaftWidth: number,
  destInset: number
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return '';
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const startInset = Math.min(24, len * 0.22);
  const endInset = Math.min(destInset, len * 0.25);
  const headLen = Math.min(Math.max(26, shaftWidth * 2.15), len * 0.45);
  const headHalf = shaftWidth * 1.38;
  const hw = shaftWidth / 2;

  const sx = x1 + ux * startInset;
  const sy = y1 + uy * startInset;
  const tx = x2 - ux * endInset;
  const ty = y2 - uy * endInset;
  const bx = tx - ux * headLen;
  const by = ty - uy * headLen;

  const pts: Array<[number, number]> = [
    [sx + px * hw, sy + py * hw],
    [bx + px * hw, by + py * hw],
    [bx + px * headHalf, by + py * headHalf],
    [tx, ty],
    [bx - px * headHalf, by - py * headHalf],
    [bx - px * hw, by - py * hw],
    [sx - px * hw, sy - py * hw],
  ];

  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

/**
 * Chess.com-style rounded L-shaped knight arrow (long leg first, smooth rounded elbow,
 * crisp arrowhead entering the destination square).
 */
export function buildKnightArrowSvg(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  shaftWidth: number,
  destInset: number
): { pathD: string; headPoints: string } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const horizontalFirst = Math.abs(dx) > Math.abs(dy);

  // Corner point along the longer leg first
  const cx = horizontalFirst ? x2 : x1;
  const cy = horizontalFirst ? y1 : y2;

  // Unit vectors for leg 1 (start -> corner) and leg 2 (corner -> end)
  const u1x = Math.sign(cx - x1);
  const u1y = Math.sign(cy - y1);
  const u2x = Math.sign(x2 - cx);
  const u2y = Math.sign(y2 - cy);

  const startInset = 24;
  const cornerRadius = 22;
  const headLen = Math.max(25, shaftWidth * 2.05);
  const headHalf = shaftWidth * 1.38;

  const sx = x1 + u1x * startInset;
  const sy = y1 + u1y * startInset;

  const preCx = cx - u1x * cornerRadius;
  const preCy = cy - u1y * cornerRadius;
  const postCx = cx + u2x * cornerRadius;
  const postCy = cy + u2y * cornerRadius;

  // Tip & arrowhead base along leg 2
  const tx = x2 - u2x * destInset;
  const ty = y2 - u2y * destInset;
  const bx = tx - u2x * headLen;
  const by = ty - u2y * headLen;

  // Slight overlap (2px) so stroke joins arrowhead seamlessly
  const shaftEndX = bx + u2x * 2;
  const shaftEndY = by + u2y * 2;

  const pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${preCx.toFixed(1)} ${preCy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${postCx.toFixed(1)} ${postCy.toFixed(1)} L ${shaftEndX.toFixed(1)} ${shaftEndY.toFixed(1)}`;

  const px = -u2y;
  const py = u2x;
  const headPoints = [
    [tx, ty],
    [bx + px * headHalf, by + py * headHalf],
    [bx - px * headHalf, by - py * headHalf],
  ]
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');

  return { pathD, headPoints };
}

/**
 * Custom crisp SVG overlay for Stockfish & Coach arrows and target square highlights.
 * Supports Chess.com-style rounded knight L-arrows, theme-harmonized colors, subtle depth shadow,
 * and 3 selectable square highlight styles (soft tint, thin ring, tactical corners).
 */
export const BoardAnnotationsOverlay = memo(function BoardAnnotationsOverlay({
  shapes,
  orientation,
  highlightStyle,
  hoverAnnotation = null,
}: BoardAnnotationsOverlayProps) {
  if (shapes.length === 0 && !hoverAnnotation) return null;

  const squareShapes = shapes.filter((s) => s.orig && !s.dest);
  const arrowShapes = shapes.filter((s) => s.orig && s.dest && s.orig !== s.dest);
  const highlightedDestSet = new Set(squareShapes.map((s) => s.orig));

  return (
    <svg
      viewBox="0 0 800 800"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full select-none"
      aria-hidden="true"
    >
      <defs>
        <filter id="caissa-arrow-shadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.4" floodColor="#000000" floodOpacity="0.26" />
        </filter>
      </defs>

      {/* 1. Target square highlights (rendered cleanly beneath arrows) */}
      {squareShapes.map((shape, idx) => {
        const g = squareToGrid(shape.orig, orientation);
        if (!g) return null;
        const x = g.col * SQ;
        const y = g.row * SQ;
        const { color } = resolveBrushStyle(shape.brush);
        const key = `sq-${shape.orig}-${shape.brush}-${idx}`;

        if (highlightStyle === 'ring') {
          return (
            <g key={key} className="caissa-shape-enter">
              <circle
                cx={x + SQ / 2}
                cy={y + SQ / 2}
                r={40}
                fill={color}
                fillOpacity={0.1}
                stroke={color}
                strokeWidth={5.5}
                strokeOpacity={0.85}
              />
            </g>
          );
        }

        if (highlightStyle === 'corners') {
          const pad = 7;
          const arm = 22;
          const x0 = x + pad;
          const y0 = y + pad;
          const x1 = x + SQ - pad;
          const y1 = y + SQ - pad;
          return (
            <g key={key} className="caissa-shape-enter">
              <rect
                x={x + 4}
                y={y + 4}
                width={SQ - 8}
                height={SQ - 8}
                rx={8}
                fill={color}
                fillOpacity={0.14}
              />
              <path
                d={`M ${x0} ${y0 + arm} L ${x0} ${y0} L ${x0 + arm} ${y0} M ${x1 - arm} ${y0} L ${x1} ${y0} L ${x1} ${y0 + arm} M ${x0} ${y1 - arm} L ${x0} ${y1} L ${x0 + arm} ${y1} M ${x1 - arm} ${y1} L ${x1} ${y1} L ${x1} ${y1 - arm}`}
                fill="none"
                stroke={color}
                strokeWidth={5.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.92}
              />
            </g>
          );
        }

        // Default: 'tint' — Chess.com-style soft translucent tint + refined inset rounded frame
        return (
          <g key={key} className="caissa-shape-enter">
            <rect
              x={x + 4}
              y={y + 4}
              width={SQ - 8}
              height={SQ - 8}
              rx={10}
              fill={color}
              fillOpacity={0.22}
              stroke={color}
              strokeWidth={4}
              strokeOpacity={0.82}
            />
          </g>
        );
      })}

      {/* 2. Arrows (straight + rounded L-shaped knight arrows) */}
      <g filter="url(#caissa-arrow-shadow)">
        {arrowShapes.map((shape, idx) => {
          const from = squareCenter(shape.orig, orientation);
          const to = shape.dest ? squareCenter(shape.dest, orientation) : null;
          if (!from || !to || !shape.dest) return null;

          const { color, opacity } = resolveBrushStyle(shape.brush);
          const rawLineWidth = shape.modifiers?.lineWidth ?? 10;
          // Map Chessground's 6..12 width hints to crisp 800-unit SVG shaft widths
          const shaftWidth =
            rawLineWidth >= 11 ? 15.5 : rawLineWidth >= 9 ? 13.5 : rawLineWidth >= 7 ? 11 : 9;
          const destInset = highlightedDestSet.has(shape.dest) ? 24 : 17;
          const key = `ar-${shape.orig}-${shape.dest}-${shape.brush}-${idx}`;

          if (isKnightVector(shape.orig, shape.dest)) {
            const { pathD, headPoints } = buildKnightArrowSvg(
              from.x,
              from.y,
              to.x,
              to.y,
              shaftWidth,
              destInset
            );
            return (
              <g key={key} className="caissa-shape-enter" opacity={opacity}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={color}
                  strokeWidth={shaftWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polygon points={headPoints} fill={color} strokeLinejoin="round" />
              </g>
            );
          }

          const points = buildStraightArrowPoints(
            from.x,
            from.y,
            to.x,
            to.y,
            shaftWidth,
            destInset
          );
          if (!points) return null;

          return (
            <polygon
              key={key}
              className="caissa-shape-enter"
              points={points}
              fill={color}
              opacity={opacity}
            />
          );
        })}
      </g>

      {/* 3. Live hover preview when hovering a move or square in Coach text */}
      {hoverAnnotation && (() => {
        const sqGrid = squareToGrid(hoverAnnotation.square, orientation);
        if (!sqGrid) return null;
        const sx = sqGrid.col * SQ;
        const sy = sqGrid.row * SQ;

        const fromCenter = hoverAnnotation.from
          ? squareCenter(hoverAnnotation.from, orientation)
          : null;
        const toCenter = hoverAnnotation.to
          ? squareCenter(hoverAnnotation.to, orientation)
          : null;

        return (
          <g className="caissa-shape-enter">
            {/* Soft spotlight + expanding ripple pulse on target square */}
            <rect
              x={sx + 4}
              y={sy + 4}
              width={SQ - 8}
              height={SQ - 8}
              rx={10}
              fill="var(--highlight)"
              fillOpacity={0.22}
              stroke="var(--highlight)"
              strokeWidth={4.5}
              strokeOpacity={0.95}
            />
            <rect
              x={sx + 6}
              y={sy + 6}
              width={SQ - 12}
              height={SQ - 12}
              rx={12}
              fill="none"
              stroke="var(--highlight)"
              strokeWidth={4}
              className="caissa-hover-ping"
            />

            {/* Preview arrow when hovered SAN move is legal on the visible board */}
            {hoverAnnotation.from && hoverAnnotation.to && fromCenter && toCenter && (
              <g filter="url(#caissa-arrow-shadow)" opacity={0.92}>
                {isKnightVector(hoverAnnotation.from, hoverAnnotation.to) ? (
                  (() => {
                    const { pathD, headPoints } = buildKnightArrowSvg(
                      fromCenter.x,
                      fromCenter.y,
                      toCenter.x,
                      toCenter.y,
                      13.5,
                      24
                    );
                    return (
                      <>
                        <path
                          d={pathD}
                          fill="none"
                          stroke="var(--highlight)"
                          strokeWidth={13.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <polygon points={headPoints} fill="var(--highlight)" strokeLinejoin="round" />
                      </>
                    );
                  })()
                ) : (
                  <polygon
                    points={buildStraightArrowPoints(
                      fromCenter.x,
                      fromCenter.y,
                      toCenter.x,
                      toCenter.y,
                      13.5,
                      24
                    )}
                    fill="var(--highlight)"
                  />
                )}
              </g>
            )}
          </g>
        );
      })()}
    </svg>
  );
});
