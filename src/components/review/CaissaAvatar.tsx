interface CaissaAvatarProps {
  thinking?: boolean;
  size?: 'sm' | 'md';
}

/**
 * Minimalist chess-knight medallion representing cAIssa in the coach chat.
 * Inherits active theme tokens so it stays WCAG AA compliant across all 4 themes.
 */
export function CaissaAvatar({ thinking = false, size = 'sm' }: CaissaAvatarProps) {
  const dim = size === 'md' ? 'h-7 w-7' : 'h-6 w-6';
  const iconDim = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';

  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex ${dim} shrink-0 items-center justify-center rounded-full shadow-xs ${
        thinking ? 'animate-pulse' : ''
      }`}
      style={{
        backgroundColor: 'var(--accent)',
        color: 'var(--accent-fg)',
        boxShadow: thinking ? '0 0 0 2px var(--accent-soft)' : undefined,
      }}
    >
      <svg
        viewBox="0 0 24 24"
        className={iconDim}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 20h14" />
        <path d="M6 17h12l-1.2-3.5c2.2-1.8 2.8-5 1.3-7.4C17 4.4 15.2 3.5 13 3.5l-1 1.5c-2.5.4-4.6 2-5.5 4.2l3.1 1-2.4 2.8L6 17Z" />
      </svg>
    </span>
  );
}
