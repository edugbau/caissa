import type { MoveQuality } from '../../types/chess';
import { MOVE_QUALITY_META } from '../../engine/classification';

interface MoveQualityBadgeProps {
  quality: MoveQuality;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'board';
  label?: string;
  ringColor?: string;
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg' | 'board', { box: string; svg: string }> = {
  xs: { box: 'h-4 w-4', svg: 'h-2.5 w-2.5' },
  sm: { box: 'h-5 w-5', svg: 'h-3 w-3' },
  md: { box: 'h-7 w-7', svg: 'h-4 w-4' },
  lg: { box: 'h-8 w-8', svg: 'h-[18px] w-[18px]' },
  board: { box: 'h-5 w-5 sm:h-7 sm:w-7', svg: 'h-3 w-3 sm:h-4 sm:w-4' },
};

/**
 * Crisp Chess.com-inspired vector glyph for each move quality classification.
 */
function QualityGlyphSvg({ quality, className }: { quality: MoveQuality; className: string }) {
  switch (quality) {
    case 'brilliant':
      // Bold double exclamation "!!" with crisp geometric proportion
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <rect x="5.2" y="3.5" width="4.4" height="11.5" rx="2.1" />
          <circle cx="7.4" cy="18.6" r="2.3" />
          <rect x="13.4" y="3.5" width="4.4" height="11.5" rx="2.1" />
          <circle cx="15.6" cy="18.6" r="2.3" />
          <path d="M20.5 2l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
        </svg>
      );

    case 'great':
      // Bold single exclamation "!"
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <rect x="9.6" y="3.2" width="4.8" height="12.2" rx="2.3" />
          <circle cx="12" cy="19" r="2.5" />
        </svg>
      );

    case 'best':
      // Crisp 5-point star
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M12 2.4l2.9 6 6.6.9-4.8 4.6 1.2 6.6L12 17.3l-5.9 3.2 1.2-6.6-4.8-4.6 6.6-.9z" />
        </svg>
      );

    case 'excellent':
      // Crisp bold checkmark (thumbs-up / double-strength check feel)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4.5 12.8l5 5L19.5 6.8" />
        </svg>
      );

    case 'good':
      // Lighter rounded check mark
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5.5 12.5l4.3 4.3L18.5 7.8" />
        </svg>
      );

    case 'book':
      // Open theory book icon
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 6.5c-2.2-1.4-5.2-1.7-8-1v12.5c2.8-.7 5.8-.4 8 1 2.2-1.4 5.2-1.7 8-1V5.5c-2.8-.7-5.8-.4-8 1z" />
          <path d="M12 6.5V19" />
        </svg>
      );

    case 'inaccuracy':
      // Crisp "?!" glyph
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M4.5 8.8C4.5 5.9 6.6 4 9.5 4c2.8 0 4.7 1.7 4.7 4.1 0 1.8-.9 2.9-2.3 3.8-.9.6-1.2 1-1.2 1.8v.4H7.6v-.7c0-1.5.6-2.4 1.9-3.3.9-.6 1.4-1.1 1.4-1.9 0-.9-.7-1.5-1.6-1.5-1 0-1.7.7-1.8 1.9H4.5z" />
          <circle cx="9.1" cy="18.3" r="2" />
          <rect x="16.1" y="4.2" width="3.5" height="10.2" rx="1.7" />
          <circle cx="17.85" cy="18.3" r="1.95" />
        </svg>
      );

    case 'mistake':
      // Bold "?" glyph
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M6.4 9.1C6.4 5.8 8.8 3.6 12.2 3.6c3.3 0 5.6 1.9 5.6 4.7 0 2.1-1.1 3.4-2.7 4.4-1.1.7-1.4 1.2-1.4 2.1v.5h-3.6v-.8c0-1.8.7-2.8 2.2-3.8 1.1-.7 1.6-1.3 1.6-2.2 0-1.1-.8-1.8-1.9-1.8-1.2 0-2 .8-2.1 2.2H6.4z" />
          <circle cx="11.9" cy="19.1" r="2.35" />
        </svg>
      );

    case 'miss':
      // Bold "✕" cross glyph
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      );

    case 'blunder':
      // Bold double question mark "??"
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M2.2 8.9C2.2 6.1 4.1 4.2 6.9 4.2c2.6 0 4.4 1.6 4.4 3.9 0 1.7-.9 2.7-2.1 3.5-.8.6-1.1 1-1.1 1.7v.4H5.3v-.6c0-1.4.6-2.2 1.8-3 .8-.5 1.2-1 1.2-1.8 0-.9-.6-1.4-1.4-1.4-.9 0-1.5.6-1.6 1.8H2.2z" />
          <circle cx="6.7" cy="18.2" r="1.9" />
          <path d="M12.7 8.9c0-2.8 1.9-4.7 4.7-4.7 2.6 0 4.4 1.6 4.4 3.9 0 1.7-.9 2.7-2.1 3.5-.8.6-1.1 1-1.1 1.7v.4h-2.8v-.6c0-1.4.6-2.2 1.8-3 .8-.5 1.2-1 1.2-1.8 0-.9-.6-1.4-1.4-1.4-.9 0-1.5.6-1.6 1.8h-3.1z" />
          <circle cx="17.2" cy="18.2" r="1.9" />
        </svg>
      );
  }
}

export function MoveQualityBadge({
  quality,
  size = 'md',
  label,
  ringColor,
  className = '',
}: MoveQualityBadgeProps) {
  const meta = MOVE_QUALITY_META[quality];
  const dims = SIZE_CLASSES[size];

  return (
    <span
      title={label ?? meta.label}
      aria-label={label ?? meta.label}
      className={`inline-flex ${dims.box} shrink-0 items-center justify-center rounded-full shadow-sm ${className}`}
      style={{
        backgroundColor: meta.color,
        color: meta.badgeFg,
        boxShadow: ringColor
          ? `0 0 0 2px ${ringColor}, 0 2px 6px rgba(0,0,0,0.28)`
          : 'inset 0 1px 0 rgba(255,255,255,0.22)',
      }}
    >
      <QualityGlyphSvg quality={quality} className={dims.svg} />
    </span>
  );
}
