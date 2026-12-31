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
  xs: { box: 'h-[18px] w-[18px]', svg: 'h-3 w-3' },
  sm: { box: 'h-5 w-5', svg: 'h-3.5 w-3.5' },
  md: { box: 'h-7 w-7', svg: 'h-[18px] w-[18px]' },
  lg: { box: 'h-8 w-8', svg: 'h-5 w-5' },
  board: { box: 'h-5 w-5 sm:h-7 sm:w-7', svg: 'h-3.5 w-3.5 sm:h-[18px] sm:w-[18px]' },
};

/**
 * Chess.com-inspired bold geometric glyphs for all 10 move classifications.
 * Designed for crisp legibility from 18px move-sheet badges up to 32px verdict headers.
 */
function QualityGlyphSvg({ quality, className }: { quality: MoveQuality; className: string }) {
  switch (quality) {
    case 'brilliant':
      // Bold, centered Chess.com-style double exclamation "!!"
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M5.2 4.3a1.65 1.65 0 0 1 1.65-1.45h1.7a1.65 1.65 0 0 1 1.65 1.75l-.6 8.95a1.35 1.35 0 0 1-1.35 1.25H7.15a1.35 1.35 0 0 1-1.35-1.25l-.6-8.95a1.5 1.5 0 0 1 0-.3z" />
          <circle cx="7.7" cy="18.9" r="2.2" />
          <path d="M13.8 4.3a1.65 1.65 0 0 1 1.65-1.45h1.7a1.65 1.65 0 0 1 1.65 1.75l-.6 8.95a1.35 1.35 0 0 1-1.35 1.25h-1.1a1.35 1.35 0 0 1-1.35-1.25l-.6-8.95a1.5 1.5 0 0 1 0-.3z" />
          <circle cx="16.3" cy="18.9" r="2.2" />
        </svg>
      );

    case 'great':
      // Balanced tapered Chess.com-style single exclamation "!" (proportioned to sit cleanly below Brilliant)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M9.85 5.1a1.55 1.55 0 0 1 1.55-1.45h1.2a1.55 1.55 0 0 1 1.55 1.65l-.55 8.1a1.25 1.25 0 0 1-1.25 1.15h-.7a1.25 1.25 0 0 1-1.25-1.15l-.55-8.1a1.5 1.5 0 0 1 0-.2z" />
          <circle cx="12" cy="18.6" r="2.05" />
        </svg>
      );

    case 'best':
      // Plump soft-cornered Chess.com 5-point star
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3.3l2.65 5.45 6 .88-4.34 4.22 1.03 5.98L12 16.95l-5.34 2.88 1.03-5.98-4.34-4.22 6-.88z" />
        </svg>
      );

    case 'excellent':
      // Iconic Chess.com solid Thumbs-Up silhouette
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <rect x="3.2" y="10.8" width="3.8" height="9.2" rx="1.4" />
          <path d="M9.2 10.6l2.45-5.7a1.8 1.8 0 0 1 3.45.75v3.95h3.15a2.15 2.15 0 0 1 2.1 2.6l-1.1 5.3A2.5 2.5 0 0 1 16.8 20H9.4a1.2 1.2 0 0 1-1.2-1.2v-7c0-.46.36-.95 1-1.2z" />
        </svg>
      );

    case 'good':
      // Bold rounded checkmark
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5.2 12.6l4.6 4.6 9-9.4" />
        </svg>
      );

    case 'book':
      // Solid filled open-book silhouette (Chess.com theory book)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M3.1 6.3c0-.9.75-1.6 1.65-1.5 2.6.25 4.8.95 6.35 2.15v12.4c-1.55-1.05-3.75-1.65-6.35-1.8-.9-.05-1.65-.75-1.65-1.65V6.3z" />
          <path d="M20.9 6.3c0-.9-.75-1.6-1.65-1.5-2.6.25-4.8.95-6.35 2.15v12.4c1.55-1.05 3.75-1.65 6.35-1.8.9-.05 1.65-.75 1.65-1.65V6.3z" />
        </svg>
      );

    case 'inaccuracy':
      // Smooth geometric "?!" with clean circular arc + tapered "!"
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M5.3 8.2a3.35 3.35 0 1 1 5.25 2.75c-.85.55-1.35 1.05-1.35 2.05v.45"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.1"
            strokeLinecap="round"
          />
          <circle cx="9.2" cy="18.6" r="1.9" fill="currentColor" />
          <path
            d="M15.8 4.8a1.45 1.45 0 0 1 1.45-1.4h.9a1.45 1.45 0 0 1 1.45 1.5l-.45 8.5a1.2 1.2 0 0 1-1.2 1.15h-.5a1.2 1.2 0 0 1-1.2-1.15l-.45-8.6z"
            fill="currentColor"
          />
          <circle cx="17.7" cy="18.6" r="1.9" fill="currentColor" />
        </svg>
      );

    case 'mistake':
      // Bold, smooth geometric "?"
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M7.9 8.4a4.1 4.1 0 1 1 6.35 3.4c-1.05.65-2.05 1.25-2.05 2.55v.35"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <circle cx="12.2" cy="19.1" r="2.25" fill="currentColor" />
        </svg>
      );

    case 'miss':
      // Bold rounded "✕" cross (Chess.com Miss)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6" />
        </svg>
      );

    case 'blunder':
      // Twin bold, smooth geometric "??"
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M3.4 8.2a3.05 3.05 0 1 1 4.8 2.5c-.75.5-1.35.95-1.35 1.95v.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="6.85" cy="18.4" r="1.8" fill="currentColor" />
          <path
            d="M13.7 8.2a3.05 3.05 0 1 1 4.8 2.5c-.75.5-1.35.95-1.35 1.95v.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="17.15" cy="18.4" r="1.8" fill="currentColor" />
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
  const isWhiteGlyph = meta.badgeFg.toLowerCase() === '#ffffff';

  return (
    <span
      title={label ?? meta.label}
      aria-label={label ?? meta.label}
      className={`inline-flex ${dims.box} shrink-0 items-center justify-center rounded-full ${className}`}
      style={{
        backgroundColor: meta.color,
        backgroundImage:
          'linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 48%, rgba(0,0,0,0.14) 100%)',
        color: meta.badgeFg,
        boxShadow: ringColor
          ? `0 0 0 2px ${ringColor}, 0 2px 6px rgba(0,0,0,0.34), inset 0 -1.5px 0 rgba(0,0,0,0.26), inset 0 1px 0 rgba(255,255,255,0.32)`
          : 'inset 0 -1.5px 0 rgba(0,0,0,0.24), inset 0 1px 0 rgba(255,255,255,0.3), 0 1px 2px rgba(0,0,0,0.16)',
      }}
    >
      <span
        className="inline-flex items-center justify-center"
        style={
          isWhiteGlyph
            ? { filter: 'drop-shadow(0 0.75px 0.5px rgba(0,0,0,0.22))' }
            : undefined
        }
      >
        <QualityGlyphSvg quality={quality} className={dims.svg} />
      </span>
    </span>
  );
}
