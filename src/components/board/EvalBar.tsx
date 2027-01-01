import { memo } from 'react';
import type { Score } from '../../types/chess';
import type { Language } from '../../config/i18n';
import { TRANSLATIONS } from '../../config/i18n';
import { formatScore, scoreToWhiteWinProb } from '../../engine/classification';

interface EvalBarProps {
  score: Score | null;
  orientation: 'white' | 'black';
  lang: Language;
}

export const EvalBar = memo(function EvalBar({ score, orientation, lang }: EvalBarProps) {
  const t = TRANSLATIONS[lang];
  const whitePct = score ? scoreToWhiteWinProb(score) : 50;
  const clampedWhitePct =
    score?.type === 'mate'
      ? whitePct
      : Math.max(3, Math.min(97, whitePct));

  const label = formatScore(score);
  const whiteAhead = score ? whitePct >= 50 : true;
  const whiteHeight = `${clampedWhitePct}%`;

  const isTopLabel =
    (orientation === 'white' && !whiteAhead) ||
    (orientation === 'black' && whiteAhead);

  return (
    <div
      role="meter"
      aria-label={`${t.board.evalTitle}: ${label}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(whitePct)}
      className="relative flex w-6 shrink-0 self-stretch flex-col overflow-hidden select-none sm:w-8"
      style={{
        backgroundColor: 'var(--eval-black)',
        borderRight: '1px solid var(--border)',
      }}
      title={`${t.board.evalTitle}: ${label}`}
    >
      {orientation === 'white' ? (
        <div
          className="absolute inset-x-0 bottom-0 transition-[height] duration-150"
          style={{ height: whiteHeight, backgroundColor: 'var(--eval-white)' }}
        />
      ) : (
        <div
          className="absolute inset-x-0 top-0 transition-[height] duration-150"
          style={{ height: whiteHeight, backgroundColor: 'var(--eval-white)' }}
        />
      )}

      <span
        className={`font-mono-num pointer-events-none absolute inset-x-0 text-center text-[9px] font-bold tracking-tight sm:text-[10px] ${
          isTopLabel ? 'top-1.5' : 'bottom-1.5'
        }`}
        style={{
          color: whiteAhead ? 'var(--eval-white-text)' : 'var(--eval-black-text)',
        }}
      >
        {label}
      </span>
    </div>
  );
});
