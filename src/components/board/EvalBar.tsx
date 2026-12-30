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
      ? score.value > 0
        ? 100
        : 0
      : Math.max(3, Math.min(97, whitePct));

  const label = formatScore(score);
  const whiteAhead = score ? score.value >= 0 : true;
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
      className="relative flex h-full w-8 shrink-0 flex-col overflow-hidden select-none"
      style={{
        backgroundColor: 'var(--eval-black)',
        borderRight: '1px solid var(--border)',
      }}
      title={`${t.board.evalTitle}: ${label}`}
    >
      {orientation === 'white' ? (
        <>
          <div className="flex-1 transition-all duration-300" />
          <div
            className="transition-all duration-300"
            style={{ height: whiteHeight, backgroundColor: 'var(--eval-white)' }}
          />
        </>
      ) : (
        <>
          <div
            className="transition-all duration-300"
            style={{ height: whiteHeight, backgroundColor: 'var(--eval-white)' }}
          />
          <div className="flex-1 transition-all duration-300" />
        </>
      )}

      <span
        className={`font-mono-num pointer-events-none absolute inset-x-0 text-center text-[10px] font-bold tracking-tight ${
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
