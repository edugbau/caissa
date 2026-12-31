import { ArrowRight, BookMarked, CheckCircle2, Eye, Lightbulb, Loader2, RotateCcw } from 'lucide-react';
import type { MistakeEntry } from '../../notebook/types';
import { formatSan, type NotationStyle } from '../../engine/notation';
import { MoveQualityBadge } from '../board/MoveQualityBadge';
import { TRANSLATIONS, type Language } from '../../config/i18n';

interface DrillPanelProps {
  lang: Language;
  notationStyle?: NotationStyle;
  noHintMode?: boolean;
  stepCurrent?: number;
  stepTotal?: number;
  entry: MistakeEntry;
  index: number;
  total: number;
  status: 'solving' | 'solved' | 'revealed';
  checking: boolean;
  feedback: string | null;
  hintVisible: boolean;
  onShowHint: () => void;
  onRevealSolution: () => void;
  onNext: () => void;
  onExit: () => void;
}

export function DrillPanel({
  lang,
  notationStyle = 'san-en',
  noHintMode = false,
  stepCurrent = 1,
  stepTotal = 1,
  entry,
  index,
  total,
  status,
  checking,
  feedback,
  hintVisible,
  onShowHint,
  onRevealSolution,
  onNext,
  onExit,
}: DrillPanelProps) {
  const t = TRANSLATIONS[lang];
  const moveLabel = `${entry.moveNumber}${entry.side === 'w' ? '.' : '...'}${formatSan(entry.playedSan, notationStyle)}`;
  const bestLabel = formatSan(entry.bestMoveSan, notationStyle);
  const isDone = status !== 'solving';
  const kindLabel =
    entry.drillKind === 'quiet'
      ? lang === 'es'
        ? 'Mejora tranquila'
        : 'Quiet improvement'
      : entry.drillKind === 'tactic'
        ? lang === 'es'
          ? 'Golpe táctico'
          : 'Tactical strike'
        : lang === 'es'
          ? 'Defensa precisa'
          : 'Defensive save';

  return (
    <div
      className="flex h-full flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)',
      }}
    >
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-4 py-3"
        style={{
          backgroundColor: 'var(--surface-2)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-2">
          <BookMarked className="h-4 w-4" style={{ color: 'var(--highlight)' }} />
          <span
            className="font-mono-num text-xs font-semibold"
            style={{ color: 'var(--highlight)' }}
          >
            {t.notebook.drillTag(index, total)}
          </span>
          {noHintMode && (
            <span
              className="px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--text-secondary)',
                borderRadius: 'var(--radius)',
              }}
            >
              {lang === 'es' ? 'Sin pista' : 'No-Hint'}
            </span>
          )}
          {stepTotal > 1 && status === 'solving' && (
            <span
              className="font-mono-num px-1.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--highlight)',
                borderRadius: 'var(--radius)',
              }}
            >
              {lang === 'es' ? `Jugada ${stepCurrent}/${stepTotal}` : `Move ${stepCurrent}/${stepTotal}`}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition hover:opacity-80"
          style={{
            backgroundColor: 'var(--surface)',
            color: 'var(--text-muted)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
          }}
        >
          <RotateCcw className="h-3 w-3" />
          {t.notebook.drillReturnAnalysis}
        </button>
      </div>

      {/* Progress hairline */}
      <div className="h-1 w-full shrink-0" style={{ backgroundColor: 'var(--surface-2)' }}>
        <div
          className="h-full transition-[width] duration-150"
          style={{
            backgroundColor: 'var(--highlight)',
            width: `${Math.round(((index + (isDone ? 1 : 0.25)) / Math.max(1, total)) * 100)}%`,
          }}
        />
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col justify-between gap-5 overflow-y-auto px-5 py-5">
        <div className="space-y-4">
          {/* Context */}
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <span
                className="h-2.5 w-2.5 rounded-[2px]"
                style={{
                  backgroundColor: entry.side === 'w' ? '#ffffff' : '#1c1917',
                  border: '1px solid var(--border-strong)',
                }}
              />
              <span className="font-semibold" style={{ color: 'var(--text)' }}>
                {t.notebook.drillPlayingAs(entry.side === 'w' ? 'white' : 'black')}
              </span>
              {entry.opening && (
                <>
                  <span>·</span>
                  <span>{entry.opening}</span>
                </>
              )}
            </div>
            <h2 className="font-display text-2xl leading-snug font-semibold tracking-tight">
              {noHintMode && !isDone
                ? lang === 'es'
                  ? 'Encuentra la mejor jugada: ¿táctica, defensa o mejora tranquila?'
                  : 'Find the strongest move: tactic, defense, or quiet improvement?'
                : t.notebook.drillPrompt(moveLabel)}
            </h2>
          </div>

          {/* Original blunder card (hidden during solving in No-Hint mode so player has zero spoiler) */}
          {(!noHintMode || isDone) && entry.drillKind !== 'quiet' && (
            <div
              className="flex items-center justify-between gap-3 p-3"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
              }}
            >
              <div className="space-y-0.5">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t.notebook.drillPlayedInGame}
                </div>
                <div className="flex items-center gap-2">
                  <MoveQualityBadge
                    quality={entry.quality}
                    size="sm"
                    label={t.qualities[entry.quality].label}
                  />
                  <span className="font-mono-num text-sm font-bold">{moveLabel}</span>
                  {entry.evalBefore && entry.evalAfter && (
                    <span className="font-mono-num text-xs" style={{ color: 'var(--text-muted)' }}>
                      ({entry.evalBefore} → {entry.evalAfter})
                    </span>
                  )}
                </div>
              </div>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {entry.gameTitle}
              </span>
            </div>
          )}

          {/* Live feedback */}
          {checking && (
            <div
              className="flex items-center gap-2 p-3 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t.notebook.drillChecking}
            </div>
          )}

          {!checking && feedback && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2.5 p-3.5 text-sm font-semibold"
              style={{
                backgroundColor:
                  status === 'solved'
                    ? 'var(--accent-soft)'
                    : status === 'revealed'
                      ? 'var(--surface-2)'
                      : 'var(--status-error-bg)',
                color:
                  status === 'solved'
                    ? 'var(--status-ok)'
                    : status === 'revealed'
                      ? 'var(--text)'
                      : 'var(--status-error-fg)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
              }}
            >
              {status === 'solved' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
              <span>{feedback}</span>
            </div>
          )}

          {/* Spoiler-free Hint (actually useful during a drill!) */}
          {status === 'solving' && hintVisible && entry.hint && (
            <div
              className="flex items-start gap-2.5 p-3 text-sm leading-relaxed"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderLeft: '3px solid var(--highlight)',
                borderRadius: 'var(--radius)',
              }}
            >
              <Lightbulb
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: 'var(--highlight)' }}
              />
              <span className="font-coach" style={{ color: 'var(--text-secondary)' }}>
                {entry.hint}
              </span>
            </div>
          )}

          {/* Post-solve / revealed explanation & pattern tags */}
          {isDone && (
            <div
              className="space-y-3 p-4"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderLeft: '3px solid var(--highlight)',
                borderRadius: 'var(--radius)',
              }}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="text-xs font-semibold"
                    style={{ color: 'var(--highlight)' }}
                  >
                    {t.notebook.betterLabel} <span className="font-mono-num">{bestLabel}</span>
                  </div>
                  {noHintMode && (
                    <span
                      className="px-1.5 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: 'var(--surface)',
                        color: 'var(--text-secondary)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      {kindLabel}
                    </span>
                  )}
                </div>
                <p className="font-coach text-base leading-relaxed" style={{ color: 'var(--text)' }}>
                  {entry.betterPlanCaption || entry.headline}
                </p>
                {entry.betterPlanCaption && entry.headline && (
                  <p className="font-coach text-sm leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {entry.headline}
                  </p>
                )}
              </div>

              {entry.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {entry.tags.map((tag) => (
                    <span
                      key={tag}
                      className="font-mono-num px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--surface)',
                        color: 'var(--text)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-4"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          {status === 'solving' ? (
            <>
              <div className="flex items-center gap-2">
                {entry.hint && !hintVisible && (
                  <button
                    type="button"
                    onClick={onShowHint}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--highlight)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    {t.notebook.drillHintBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRevealSolution}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {t.notebook.drillRevealBtn}
                </button>
              </div>
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t.notebook.solvedBadge(entry.practiceSolved, entry.practiceAttempts)}
              </span>
            </>
          ) : (
            <button
              type="button"
              onClick={onNext}
              className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
                borderRadius: 'var(--radius)',
              }}
            >
              <span>
                {index + 1 < total ? t.notebook.drillNextBtn : t.notebook.drillFinishBtn}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
