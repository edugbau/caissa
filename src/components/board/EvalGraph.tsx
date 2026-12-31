import { memo } from 'react';
import type { AnalyzedMove } from '../../types/chess';
import { MOVE_QUALITY_META, scoreToWhiteWinProb } from '../../engine/classification';

interface EvalGraphProps {
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export const EvalGraph = memo(function EvalGraph({
  moves,
  currentPly,
  onSelectPly,
}: EvalGraphProps) {
  const hasAnyEval = moves.some((m) => m.evalAfter !== null);
  if (!hasAnyEval || moves.length === 0) {
    return null;
  }

  const width = 440;
  const height = 52;
  const totalPlies = moves.length;

  const points: Array<{ ply: number; x: number; y: number; move?: AnalyzedMove }> = [
    { ply: 0, x: 0, y: height / 2 },
  ];

  for (let i = 0; i < totalPlies; i++) {
    const m = moves[i];
    const winWhite = m.evalAfter ? scoreToWhiteWinProb(m.evalAfter) : 50;
    const x = ((i + 1) / totalPlies) * width;
    const y = ((100 - winWhite) / 100) * height;
    points.push({ ply: i + 1, x, y, move: m });
  }

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const whiteAreaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
  const activePoint = points[Math.min(currentPly, points.length - 1)] ?? points[0];

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSelectPly(Math.round(ratio * totalPlies));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectPly(Math.max(0, currentPly - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectPly(Math.min(totalPlies, currentPly + 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSelectPly(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSelectPly(totalPlies);
    }
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Evaluation graph"
      aria-valuemin={0}
      aria-valuemax={totalPlies}
      aria-valuenow={currentPly}
      onKeyDown={handleKeyDown}
      className="relative h-14 w-full shrink-0"
      style={{
        borderBottom: '1px solid var(--border)',
        backgroundColor: 'var(--surface-2)',
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-full w-full cursor-pointer"
        preserveAspectRatio="none"
        aria-hidden="true"
        onClick={handleClick}
      >
        <path d={whiteAreaPath} fill="var(--graph-fill)" />
        <line
          x1={0}
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="var(--border-strong)"
          strokeDasharray="2 3"
          strokeWidth={0.8}
        />
        <path d={linePath} fill="none" stroke="var(--graph-stroke)" strokeWidth={1.35} />

        {points.map((p) => {
          const q = p.move?.quality;
          if (!q || !['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(q)) {
            return null;
          }
          return (
            <circle
              key={p.ply}
              cx={p.x}
              cy={p.y}
              r={2.5}
              fill={MOVE_QUALITY_META[q].color}
              stroke="var(--surface)"
              strokeWidth={0.7}
            />
          );
        })}

        <line
          x1={activePoint.x}
          y1={0}
          x2={activePoint.x}
          y2={height}
          stroke="var(--highlight)"
          strokeWidth={1.5}
        />
        <circle
          cx={activePoint.x}
          cy={activePoint.y}
          r={3.2}
          fill="var(--highlight)"
          stroke="var(--surface)"
          strokeWidth={1}
        />
      </svg>
    </div>
  );
});
