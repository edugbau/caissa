import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownRight,
  Download,
  Eye,
  FileText,
  GitCompareArrows,
  HelpCircle,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  AIConfig,
  AnalyzedMove,
  ChatMessage,
  EngineLine,
  GameData,
  MoveQuality,
  Score,
} from '../../types/chess';
import type { AnalysisPreferences, CoachModeOption } from '../../config/preferences';
import {
  computeSideAccuracy,
  countQualities,
  formatScore,
  MOVE_QUALITY_META,
} from '../../engine/classification';
import { extractBoardFacts } from '../../engine/boardFacts';
import { computeGameSummary } from '../../engine/gameSummary';
import { exportAnnotatedPgn } from '../../engine/lichess';
import { formatMoveSequence, formatSan, type NotationStyle } from '../../engine/notation';
import { formatSyzygyBadge, type SyzygyResult } from '../../engine/syzygy';
import type { Maia3Status } from '../../engine/maia3';
import type { HumanLensAssessment } from '../../engine/maia3Codec';
import { validateAIConfig } from '../../ai/aiCoach';
import {
  buildVerifiedLineBundle,
  formatStepMovesLabel,
  parsePartialCoachOutput,
  type BoardAnnotationArrow,
  type BoardAnnotationSquare,
  type CoachStep,
  type PartialStructuredCoach,
  type StructuredCoachResponse,
  type VerifiedLineBundle,
} from '../../ai/coachSchema';
import { tokenizeChessProse } from '../../ai/notationHover';
import { TRANSLATIONS, type Language } from '../../config/i18n';
import { EvalGraph } from '../board/EvalGraph';
import { MoveQualityBadge } from '../board/MoveQualityBadge';
import { CaissaAvatar } from './CaissaAvatar';
import { QuickModelPicker } from './QuickModelPicker';

type PanelTab = 'review' | 'moves' | 'engine';

interface ReviewPanelProps {
  lang: Language;
  isDarkTheme: boolean;
  game: GameData;
  currentPly: number;
  currentMove: AnalyzedMove | null;
  displayFen: string;
  displayScore: Score | null;
  liveEngineLines: EngineLine[];
  isEngineThinking: boolean;
  prefs: AnalysisPreferences;
  onToggleEngine: (enabled: boolean) => void;
  onOpenPopoverSettings: () => void;
  onHoverPvMove: (uci: string | null) => void;
  onHoverNotation?: (token: { kind: 'move' | 'square'; text: string } | null) => void;
  aiConfig: AIConfig;
  messages: ChatMessage[];
  coachStatus: 'idle' | 'stockfish' | 'streaming' | 'tool';
  coachToolLabel: string | null;
  streamingMessageId?: string | null;
  coachError: string | null;
  activeStepKey: string | null;
  isCurrentMoveSaved: boolean;
  isSavingMistake: boolean;
  onSaveCurrentMove: () => void;
  onSelectPly: (ply: number) => void;
  onPreviewPvStep: (
    fenStart: string,
    pvUci: string[],
    stepIndex: number,
    score: EngineLine['score']
  ) => void;
  onActivateCoachStep: (
    stepKey: string,
    steps: CoachStep[],
    index: number,
    bundle: VerifiedLineBundle
  ) => void;
  onShowAnnotations: (arrows: BoardAnnotationArrow[], squares: BoardAnnotationSquare[]) => void;
  onExplainMove: () => void;
  onRetryMove?: () => void;
  isPreparingRetry?: boolean;
  onCopyPrompt: () => Promise<boolean>;
  onSendQuestion: (question: string) => void;
  onRetryLastMessage?: () => void;
  onStopStreaming: () => void;
  onClearChat: () => void;
  onQuickChangeModel: (nextModel: string) => void;
  onToggleCoachMode?: (nextMode: CoachModeOption) => void;
  onCompareCandidates?: (
    candidateA: { san: string; uci: string },
    candidateB: { san: string; uci: string }
  ) => void;
  onOpenAiSettings: () => void;
  gameReportText?: string;
  gameReportLoading?: boolean;
  onGenerateGameReport?: () => void;
  humanLens?: HumanLensAssessment | null;
  maia3Status?: Maia3Status;
  syzygy?: SyzygyResult | null;
}

const SUMMARY_QUALITIES: MoveQuality[] = [
  'brilliant',
  'great',
  'best',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

type HoverNotationHandler = (token: { kind: 'move' | 'square'; text: string } | null) => void;

/**
 * Highlight chess move notation (`8.Bxb4`, `9.Bxf7+`, `O-O`) and square coordinates (`f7`, `b4`)
 * cleanly inline. Hovering any token spotlights that square (and draws a preview arrow if the move
 * is legal on the visible board) without changing the board position.
 */
function renderChessProse(
  text: string,
  onHoverNotation?: HoverNotationHandler,
  notationStyle: NotationStyle = 'san-en'
) {
  const tokens = tokenizeChessProse(text);
  return tokens.map((tok, idx) => {
    if (tok.type === 'move') {
      const displayMove = formatSan(tok.text, notationStyle);
      return (
        <code
          key={idx}
          onMouseEnter={() => onHoverNotation?.({ kind: 'move', text: tok.text })}
          onMouseLeave={() => onHoverNotation?.(null)}
          className="caissa-notation-move font-mono-num mx-[1px] px-1 py-[1px] text-[0.88em] font-semibold"
          style={{
            backgroundColor: 'var(--surface-2)',
            color: 'var(--text)',
            borderRadius: 'var(--radius)',
          }}
        >
          {displayMove}
        </code>
      );
    }
    if (tok.type === 'square') {
      return (
        <span
          key={idx}
          onMouseEnter={() => onHoverNotation?.({ kind: 'square', text: tok.text })}
          onMouseLeave={() => onHoverNotation?.(null)}
          className="caissa-notation-square font-mono-num rounded-[3px] px-0.5 text-[0.9em] font-semibold"
          style={{ color: 'var(--text)' }}
        >
          {tok.text}
        </span>
      );
    }
    return <span key={idx}>{tok.text}</span>;
  });
}

function FormattedCoachText({
  content,
  onHoverNotation,
  notationStyle = 'san-en',
}: {
  content: string;
  onHoverNotation?: HoverNotationHandler;
  notationStyle?: NotationStyle;
}) {
  const lines = content.split('\n');

  const renderInline = (text: string) => {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return (
          <strong key={i} className="font-semibold" style={{ color: 'var(--text)' }}>
            {renderChessProse(tok.slice(2, -2), onHoverNotation, notationStyle)}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        return (
          <code
            key={i}
            className="font-mono-num px-1 py-0.5 text-[0.88em]"
            style={{
              backgroundColor: 'var(--surface-2)',
              borderRadius: 'var(--radius)',
              color: 'var(--text)',
            }}
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <span key={i}>{renderChessProse(tok, onHoverNotation, notationStyle)}</span>;
    });
  };

  return (
    <div
      className="font-coach caissa-coach-text space-y-2.5"
      style={{ color: 'var(--text-secondary)' }}
    >
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('• ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span
                className="mt-2.5 h-1 w-1 shrink-0 rounded-full"
                style={{ backgroundColor: 'var(--text-muted)' }}
              />
              <span>{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(trimmed)}</p>;
      })}
    </div>
  );
}

/**
 * Progressive streaming view rendered live while structured JSON tokens arrive
 * (and while the 60fps smooth reveal catches up on burst responses).
 */
function StreamingCoachCard({
  partial,
  bundle,
  lang,
  notationStyle,
  showBetterPlan,
  onSkipReveal,
}: {
  partial: PartialStructuredCoach;
  bundle: VerifiedLineBundle;
  lang: Language;
  notationStyle: NotationStyle;
  showBetterPlan: boolean;
  onSkipReveal?: () => void;
}) {
  const t = TRANSLATIONS[lang];
  return (
    <div className="space-y-3.5">
      {partial.headline && (
        <h3 className="font-display caissa-coach-headline font-semibold tracking-tight">
          {renderChessProse(partial.headline, undefined, notationStyle)}
          {partial.activeField === 'headline' && <span className="caissa-stream-caret" />}
        </h3>
      )}

      {partial.reply && (
        <p
          className="font-coach caissa-coach-text"
          style={{ color: 'var(--text-secondary)' }}
        >
          {renderChessProse(partial.reply, undefined, notationStyle)}
          {partial.activeField === 'reply' && <span className="caissa-stream-caret" />}
        </p>
      )}

      {partial.tags.length > 0 && (
        <div className="caissa-fade-up flex flex-wrap gap-1.5">
          {partial.tags.map((tag) => (
            <span
              key={tag}
              className="font-mono-num px-2 py-0.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {partial.steps.length > 0 && (
        <ol className="space-y-2.5">
          {partial.steps.map((step, idx) => {
            const movesLabel = formatMoveSequence(formatStepMovesLabel(step, bundle), notationStyle);
            const isTypingThisStep =
              partial.activeField === 'step' && partial.streamingStepIndex === idx;
            return (
              <li
                key={`stream-step-${idx}`}
                className="caissa-fade-up flex items-start gap-2.5 pl-3"
                style={{ borderLeft: '2px solid var(--border)' }}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-num text-xs font-semibold uppercase"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t.review.stepLabel(idx)}
                    </span>
                    <span
                      className="font-mono-num inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold shadow-xs"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        color: 'var(--text)',
                        border: '1px solid var(--border-strong)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <Play className="h-3 w-3 fill-current" />
                      {movesLabel}
                    </span>
                  </div>
                  <p
                    className="font-coach caissa-coach-step"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {renderChessProse(step.caption, undefined, notationStyle)}
                    {isTypingThisStep && <span className="caissa-stream-caret" />}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {(showBetterPlan || partial.betterPlan?.lineId.startsWith('L_TOOL_')) &&
        partial.betterPlan &&
        bundle[partial.betterPlan.lineId] && (
        <div
          className="caissa-fade-up flex flex-col items-start justify-between gap-2.5 p-3 sm:flex-row sm:gap-3"
          style={{
            backgroundColor: 'var(--surface-2)',
            borderLeft: '3px solid var(--highlight)',
            borderRadius: 'var(--radius)',
          }}
        >
          <div className="min-w-0 space-y-1">
            <div
              className="text-xs font-semibold"
              style={{ color: 'var(--highlight)' }}
            >
              {t.review.betterPlanHeading}
            </div>
            <p className="font-coach caissa-coach-step" style={{ color: 'var(--text-secondary)' }}>
              {renderChessProse(partial.betterPlan.caption, undefined, notationStyle)}
              {partial.activeField === 'betterPlan' && <span className="caissa-stream-caret" />}
            </p>
          </div>
          <span
            className="font-mono-num inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold shadow-xs"
            style={{
              backgroundColor: 'var(--surface)',
              color: 'var(--text)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius)',
            }}
          >
            <Play className="h-3 w-3 fill-current" />
            {formatSan(bundle[partial.betterPlan.lineId]!.pvSan[0], notationStyle)}
          </span>
        </div>
      )}

      {onSkipReveal && (
        <button
          type="button"
          onClick={onSkipReveal}
          className="font-mono-num text-[11px] underline decoration-dotted underline-offset-2 transition hover:opacity-80"
          style={{ color: 'var(--text-muted)' }}
        >
          {lang === 'es' ? 'Mostrar todo' : 'Show full response'}
        </button>
      )}
    </div>
  );
}

/**
 * Smooth 60fps progressive drainer for assistant messages:
 * - Cached messages (createdAt === 0) or reduceMotion render instantly.
 * - Live streaming tokens & burst CLI responses reveal smoothly character-by-character
 *   just like the README demo, snapping to 100% instantly if the user clicks.
 */
function AssistantMessageBlock({
  msg,
  msgIdx,
  totalMessages,
  isBusy,
  isStreamingThisMessage,
  coachStatus,
  coachToolLabel,
  bundle,
  lang,
  notationStyle,
  reduceMotion,
  activeStepKey,
  showBetterPlan,
  canSaveToNotebook,
  isSavedToNotebook,
  isSavingMistake,
  onSaveToNotebook,
  onActivateStep,
  onPreviewBetterPlan,
  onShowAnnotations,
  onSelectPly,
  onRetryLastMessage,
  onClearChat,
  onHoverNotation,
}: {
  msg: ChatMessage;
  msgIdx: number;
  totalMessages: number;
  isBusy: boolean;
  isStreamingThisMessage: boolean;
  coachStatus: 'idle' | 'stockfish' | 'streaming' | 'tool';
  coachToolLabel: string | null;
  bundle: VerifiedLineBundle;
  lang: Language;
  notationStyle: NotationStyle;
  reduceMotion: boolean;
  activeStepKey: string | null;
  showBetterPlan: boolean;
  canSaveToNotebook: boolean;
  isSavedToNotebook: boolean;
  isSavingMistake: boolean;
  onSaveToNotebook: () => void;
  onActivateStep: (
    stepKey: string,
    steps: CoachStep[],
    index: number,
    bundle: VerifiedLineBundle
  ) => void;
  onPreviewBetterPlan: (
    lineId: NonNullable<StructuredCoachResponse['betterPlan']>['lineId'],
    bundle: VerifiedLineBundle
  ) => void;
  onShowAnnotations: (arrows: BoardAnnotationArrow[], squares: BoardAnnotationSquare[]) => void;
  onSelectPly: (ply: number) => void;
  onRetryLastMessage?: () => void;
  onClearChat: () => void;
  onHoverNotation?: HoverNotationHandler;
}) {
  const t = TRANSLATIONS[lang];
  const isActiveNetworkStream = isBusy && isStreamingThisMessage;
  const trimmedContent = msg.content.trim();
  const shouldAnimate =
    !reduceMotion &&
    msg.createdAt > 0 &&
    (trimmedContent === '' || trimmedContent.startsWith('{') || trimmedContent.startsWith('```'));

  const [revealedLen, setRevealedLen] = useState<number>(() =>
    shouldAnimate ? 0 : msg.content.length
  );
  const [skipped, setSkipped] = useState(false);
  const carryRef = useRef<number>(0);

  // Reset if message content gets cleared (e.g. after tool call or in-place Retry)
  useEffect(() => {
    if (msg.content.length < revealedLen) {
      carryRef.current = 0;
      setRevealedLen(0);
      setSkipped(false);
    }
  }, [msg.content.length, revealedLen]);

  const needsDrain = shouldAnimate && !skipped && revealedLen < msg.content.length;
  const contentRef = useRef(msg.content);
  contentRef.current = msg.content;
  const typingVisibleRef = useRef<boolean>(false);

  const isRevealing =
    shouldAnimate && !skipped && revealedLen < msg.content.length;
  const isAnimating = isActiveNetworkStream || isRevealing;

  // Single parse per render (avoids redundant 120fps double-parsing inside rAF)
  const partialStream = useMemo(() => {
    if (!isAnimating) return null;
    const slice = shouldAnimate && !skipped ? msg.content.slice(0, revealedLen) : msg.content;
    return parsePartialCoachOutput(slice, bundle);
  }, [isAnimating, shouldAnimate, skipped, msg.content, revealedLen, bundle]);

  typingVisibleRef.current =
    partialStream?.kind === 'partial' &&
    (partialStream.data.activeField === 'headline' ||
      partialStream.data.activeField === 'reply' ||
      partialStream.data.activeField === 'step' ||
      partialStream.data.activeField === 'betterPlan');

  // Smooth 60fps character drainer with fractional accumulator:
  // - Calm, silky ~110 chars/sec while typing visible prose (headline, reply, captions)
  // - Fast ~650 chars/sec across invisible JSON metadata (arrows, squares, keys) so there are no dead pauses
  useEffect(() => {
    if (!shouldAnimate || skipped) {
      setRevealedLen(contentRef.current.length);
      return;
    }
    if (!needsDrain) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(4, now - lastTs));
      lastTs = now;
      const fullContent = contentRef.current;

      setRevealedLen((cur) => {
        if (cur >= fullContent.length) return fullContent.length;
        const charsPerSec = typingVisibleRef.current ? 110 : 650;
        carryRef.current += (charsPerSec * dt) / 1000;
        const step = Math.floor(carryRef.current);
        if (step <= 0) return cur;
        carryRef.current -= step;
        return Math.min(fullContent.length, cur + step);
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [needsDrain, shouldAnimate, skipped]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CaissaAvatar thinking={isAnimating} />
          <span className="text-xs font-semibold tracking-tight">cAIssa</span>
          {isAnimating && (
            <span className="font-mono-num text-xs" style={{ color: 'var(--highlight)' }}>
              {coachStatus === 'stockfish'
                ? t.review.statusStockfish
                : coachStatus === 'tool' && coachToolLabel
                  ? t.review.statusToolRunning(coachToolLabel)
                  : t.review.statusStreaming}
            </span>
          )}
        </div>
        {msgIdx === totalMessages - 1 && !isBusy && !isAnimating && (
          <div className="flex items-center gap-1">
            {onRetryLastMessage && (
              <button
                type="button"
                onClick={onRetryLastMessage}
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition hover:opacity-80"
                style={{ color: 'var(--text-muted)' }}
                title={t.review.retryReplyTitle}
                aria-label={t.review.retryReplyTitle}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClearChat}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition hover:opacity-80"
              style={{ color: 'var(--text-muted)' }}
              title={t.review.clearChatTitle}
              aria-label={t.review.clearChatTitle}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="pl-0 sm:pl-8">
        {!isAnimating && msg.structured ? (
          <StructuredCoachCard
            msgId={msg.id}
            data={msg.structured}
            bundle={bundle}
            toolsUsed={msg.toolsUsed}
            lang={lang}
            notationStyle={notationStyle}
            activeStepKey={activeStepKey}
            showBetterPlan={showBetterPlan}
            canSaveToNotebook={canSaveToNotebook}
            isSavedToNotebook={isSavedToNotebook}
            isSavingMistake={isSavingMistake}
            onSaveToNotebook={onSaveToNotebook}
            onActivateStep={onActivateStep}
            onPreviewBetterPlan={onPreviewBetterPlan}
            onShowAnnotations={onShowAnnotations}
            onSelectPly={onSelectPly}
            onHoverNotation={onHoverNotation}
          />
        ) : isAnimating && partialStream?.kind === 'partial' ? (
          <StreamingCoachCard
            partial={partialStream.data}
            bundle={bundle}
            lang={lang}
            notationStyle={notationStyle}
            showBetterPlan={showBetterPlan}
            onSkipReveal={() => setSkipped(true)}
          />
        ) : isAnimating &&
          (partialStream?.kind === 'tool_pending' ||
            partialStream?.kind === 'empty' ||
            msg.content.trim() === '' ||
            msg.content.trim().startsWith('{') ||
            msg.content.trim().startsWith('```')) ? (
          <div
            className="flex items-center gap-2 py-1 text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="caissa-stream-caret" />
            <span>
              {coachStatus === 'stockfish'
                ? t.review.thinkingStockfish
                : coachStatus === 'tool' && coachToolLabel
                  ? t.review.statusToolRunning(coachToolLabel)
                  : t.review.thinkingWriting}
            </span>
          </div>
        ) : (
          <FormattedCoachText
            content={msg.content || '…'}
            onHoverNotation={onHoverNotation}
            notationStyle={notationStyle}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Lichess-style compact PV move strip: every move is clickable to preview that exact line.
 */
function ClickablePvLine({
  fenStart,
  line,
  notationStyle,
  maxPlies = 8,
  hintTitle,
  onClickMove,
}: {
  fenStart: string;
  line: EngineLine;
  notationStyle: NotationStyle;
  maxPlies?: number;
  hintTitle: string;
  onClickMove: (
    fenStart: string,
    pvUci: string[],
    stepIndex: number,
    score: EngineLine['score']
  ) => void;
}) {
  const parts = fenStart.split(' ');
  let side: 'w' | 'b' = parts[1] === 'b' ? 'b' : 'w';
  let moveNum = parseInt(parts[5] || '1', 10) || 1;

  const tokens = line.pvSan.slice(0, maxPlies).map((san, idx) => {
    let prefix = '';
    if (side === 'w') {
      prefix = `${moveNum}.`;
      side = 'b';
    } else {
      if (idx === 0) prefix = `${moveNum}...`;
      side = 'w';
      moveNum++;
    }
    return { idx, label: `${prefix}${formatSan(san, notationStyle)}` };
  });

  return (
    <div className="caissa-no-scrollbar flex items-center gap-1 overflow-x-auto pr-4 whitespace-nowrap">
      {tokens.map((t) => (
        <button
          key={t.idx}
          onClick={() => onClickMove(fenStart, line.pvUci, t.idx, line.score)}
          className="font-mono-num shrink-0 px-1.5 py-0.5 text-xs transition hover:underline"
          style={{
            color: t.idx === 0 ? 'var(--text)' : 'var(--text-secondary)',
            fontWeight: t.idx === 0 ? 600 : 400,
            borderRadius: 'var(--radius)',
          }}
          title={hintTitle}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function StructuredCoachCard({
  msgId,
  data,
  bundle,
  toolsUsed,
  lang,
  notationStyle,
  activeStepKey,
  showBetterPlan,
  canSaveToNotebook,
  isSavedToNotebook,
  isSavingMistake,
  onSaveToNotebook,
  onActivateStep,
  onPreviewBetterPlan,
  onShowAnnotations,
  onSelectPly,
  onHoverNotation,
}: {
  msgId: string;
  data: StructuredCoachResponse;
  bundle: VerifiedLineBundle;
  toolsUsed?: string[];
  lang: Language;
  notationStyle: NotationStyle;
  activeStepKey: string | null;
  showBetterPlan: boolean;
  canSaveToNotebook: boolean;
  isSavedToNotebook: boolean;
  isSavingMistake: boolean;
  onSaveToNotebook: () => void;
  onActivateStep: (
    stepKey: string,
    steps: CoachStep[],
    index: number,
    bundle: VerifiedLineBundle
  ) => void;
  onPreviewBetterPlan: (
    lineId: NonNullable<StructuredCoachResponse['betterPlan']>['lineId'],
    bundle: VerifiedLineBundle
  ) => void;
  onShowAnnotations: (arrows: BoardAnnotationArrow[], squares: BoardAnnotationSquare[]) => void;
  onSelectPly: (ply: number) => void;
  onHoverNotation?: HoverNotationHandler;
}) {
  const t = TRANSLATIONS[lang];
  const hasBoardHighlights = data.arrows.length > 0 || data.squares.length > 0;
  const allowBetterPlan =
    Boolean(data.betterPlan) &&
    Boolean(bundle[data.betterPlan!.lineId]) &&
    (showBetterPlan || data.betterPlan!.lineId.startsWith('L_TOOL_'));

  return (
    <div className="space-y-3.5">
      {/* Subtle verification pill when local Coach tools ran */}
      {toolsUsed && toolsUsed.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {toolsUsed.map((toolBadge, idx) => (
            <span
              key={`${toolBadge}-${idx}`}
              className="font-mono-num inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--highlight)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
              }}
            >
              <Wrench className="h-2.5 w-2.5 shrink-0" />
              <span>{toolBadge}</span>
            </span>
          ))}
        </div>
      )}

      {/* Direct punchy headline or follow-up reply */}
      {data.headline && (
        <h3 className="font-display caissa-coach-headline font-semibold tracking-tight">
          {renderChessProse(data.headline, onHoverNotation, notationStyle)}
        </h3>
      )}

      {data.reply && (
        <p
          className="font-coach caissa-coach-text"
          style={{ color: 'var(--text-secondary)' }}
        >
          {renderChessProse(data.reply, onHoverNotation, notationStyle)}
        </p>
      )}

      {/* Pattern tags */}
      {data.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {data.tags.map((tag) => (
            <span
              key={tag}
              className="font-mono-num px-2 py-0.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Interactive walkthrough timeline with crisp real playback buttons */}
      {data.steps.length > 0 && (
        <ol className="space-y-2.5">
          {data.steps.map((step, idx) => {
            const stepKey = `${msgId}:step:${idx}`;
            const isActive = activeStepKey === stepKey;
            const movesLabel = formatMoveSequence(formatStepMovesLabel(step, bundle), notationStyle);
            return (
              <li
                key={stepKey}
                className="flex items-start gap-2.5 pl-3"
                style={{
                  borderLeft: isActive
                    ? '2px solid var(--highlight)'
                    : '2px solid var(--border)',
                }}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-num text-xs font-semibold uppercase"
                      style={{ color: isActive ? 'var(--highlight)' : 'var(--text-muted)' }}
                    >
                      {t.review.stepLabel(idx)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onActivateStep(stepKey, data.steps, idx, bundle)}
                      aria-pressed={isActive}
                      className="font-mono-num inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-xs font-semibold shadow-xs transition hover:opacity-90 active:scale-[0.98]"
                      style={{
                        backgroundColor: isActive ? 'var(--accent)' : 'var(--surface-2)',
                        color: isActive ? 'var(--accent-fg)' : 'var(--text)',
                        border: isActive
                          ? '1px solid transparent'
                          : '1px solid var(--border-strong)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <Play className="h-3 w-3 shrink-0 fill-current" />
                      <span>{movesLabel || t.review.previewLineBtn}</span>
                    </button>
                  </div>
                  <p
                    className="font-coach caissa-coach-step"
                    style={{ color: isActive ? 'var(--text)' : 'var(--text-secondary)' }}
                  >
                    {renderChessProse(step.caption, onHoverNotation, notationStyle)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* Better Plan card with a real solid button (suppressed on sound book/best moves, except tool lines) */}
      {allowBetterPlan && data.betterPlan && bundle[data.betterPlan.lineId] && (
        <div
          className="flex flex-col items-start justify-between gap-2.5 p-3 sm:flex-row sm:gap-3"
          style={{
            backgroundColor: 'var(--surface-2)',
            borderLeft: '3px solid var(--highlight)',
            borderRadius: 'var(--radius)',
          }}
        >
          <div className="min-w-0 space-y-1">
            <div
              className="text-xs font-semibold"
              style={{ color: 'var(--highlight)' }}
            >
              {t.review.betterPlanHeading}
            </div>
            <p className="font-coach caissa-coach-step" style={{ color: 'var(--text-secondary)' }}>
              {renderChessProse(data.betterPlan.caption, onHoverNotation, notationStyle)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onPreviewBetterPlan(data.betterPlan!.lineId, bundle)}
            className="font-mono-num inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold shadow-xs transition hover:opacity-90 active:scale-[0.98]"
            style={{
              backgroundColor: 'var(--surface)',
              color: 'var(--text)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius)',
            }}
          >
            <Play className="h-3 w-3 fill-current" />
            {formatSan(bundle[data.betterPlan.lineId]!.pvSan[0], notationStyle)}
          </button>
        </div>
      )}

      {/* Clickable game-moment jump links (e.g. from inspect_game) */}
      {data.jumpPlies && data.jumpPlies.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {data.jumpPlies.map((jp) => (
            <button
              key={`jump-${jp.ply}-${jp.label}`}
              type="button"
              onClick={() => onSelectPly(jp.ply)}
              title={t.review.jumpToMoveBtn(jp.label)}
              className="font-mono-num inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-xs font-medium transition hover:opacity-85 active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius)',
              }}
            >
              <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: 'var(--highlight)' }} />
              <span>{formatMoveSequence(jp.label, notationStyle)}</span>
            </button>
          ))}
        </div>
      )}

      {/* Card footer actions: clearly labeled Save to Notebook + optional Show on board */}
      {(canSaveToNotebook || (hasBoardHighlights && data.steps.length === 0)) && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {canSaveToNotebook && (
            <button
              type="button"
              onClick={onSaveToNotebook}
              disabled={isSavingMistake}
              className="inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: isSavedToNotebook ? 'var(--accent-soft)' : 'var(--surface-2)',
                color: isSavedToNotebook ? 'var(--highlight)' : 'var(--text)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius)',
              }}
            >
              {isSavedToNotebook ? (
                <BookmarkCheck className="h-3.5 w-3.5" />
              ) : (
                <Bookmark className="h-3.5 w-3.5" />
              )}
              {isSavedToNotebook ? t.review.savedToNotebookBtn : t.review.saveToNotebookBtn}
            </button>
          )}
          {hasBoardHighlights && data.steps.length === 0 && (
            <button
              type="button"
              onClick={() => onShowAnnotations(data.arrows, data.squares)}
              className="inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--highlight)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius)',
              }}
            >
              <Eye className="h-3.5 w-3.5" />
              {t.review.showAnnotationsBtn}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function ReviewPanel({
  lang,
  isDarkTheme,
  game,
  currentPly,
  currentMove,
  displayFen,
  displayScore,
  liveEngineLines,
  isEngineThinking,
  prefs,
  onToggleEngine,
  onOpenPopoverSettings,
  onHoverPvMove,
  onHoverNotation,
  aiConfig,
  messages,
  coachStatus,
  coachToolLabel,
  streamingMessageId = null,
  coachError,
  activeStepKey,
  isCurrentMoveSaved,
  isSavingMistake,
  onSaveCurrentMove,
  onSelectPly,
  onPreviewPvStep,
  onActivateCoachStep,
  onShowAnnotations,
  onExplainMove,
  onRetryMove,
  isPreparingRetry = false,
  onCopyPrompt,
  onSendQuestion,
  onRetryLastMessage,
  onStopStreaming,
  onClearChat,
  onQuickChangeModel,
  onToggleCoachMode,
  onCompareCandidates,
  onOpenAiSettings,
  gameReportText = '',
  gameReportLoading = false,
  onGenerateGameReport,
  humanLens = null,
  maia3Status,
  syzygy = null,
}: ReviewPanelProps) {
  const t = TRANSLATIONS[lang];
  const [tab, setTab] = useState<PanelTab>('review');
  const [linesExpanded, setLinesExpanded] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? false : prefs.multiPv > 1
  );
  const [question, setQuestion] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedFen, setCopiedFen] = useState(false);
  const [exportedPgn, setExportedPgn] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const activeMoveRef = useRef<HTMLButtonElement | null>(null);
  const prevMultiPvRef = useRef(prefs.multiPv);

  // When the user adjusts MultiPV in Settings, reflect their chosen line count immediately
  useEffect(() => {
    if (prefs.multiPv !== prevMultiPvRef.current) {
      prevMultiPvRef.current = prefs.multiPv;
      setLinesExpanded(prefs.multiPv > 1);
    }
  }, [prefs.multiPv]);

  useEffect(() => {
    if (messages.length <= 1) {
      // Keep the headline & cAIssa avatar cleanly visible at the top on initial explanations
      if (chatScrollRef.current && coachStatus === 'idle') {
        chatScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, coachStatus]);

  useEffect(() => {
    if (tab === 'moves') {
      activeMoveRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [currentPly, tab]);

  const handleCopyPromptClick = async () => {
    const ok = await onCopyPrompt();
    if (ok) {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    }
  };

  const configIssue = validateAIConfig(aiConfig);
  const qualityMeta = currentMove?.quality ? MOVE_QUALITY_META[currentMove.quality] : null;
  const isBusy = coachStatus !== 'idle';
  const hasExplainMessage = messages.some(
    (m) => m.kind === 'explain' || m.id.startsWith('explain-') || m.id.startsWith('cached-')
  );
  const saveBtnMsgIdx = useMemo(() => {
    const explainIdx = messages.findIndex(
      (m) => m.kind === 'explain' || m.id.startsWith('explain-') || m.id.startsWith('cached-')
    );
    return explainIdx >= 0 ? explainIdx : messages.findIndex((m) => m.role === 'assistant');
  }, [messages]);
  const showBetterPlanForMove = Boolean(
    !currentMove?.quality ||
      !['book', 'best', 'brilliant', 'great'].includes(currentMove.quality) ||
      (currentMove.winProbLoss ?? 0) >= 1
  );

  const topLine = liveEngineLines[0] ?? null;
  const topScore = topLine?.score ?? displayScore;
  const topDepth = topLine?.depth ?? 0;

  const boardFacts = useMemo(
    () => (currentMove ? extractBoardFacts(currentMove) : null),
    [currentMove]
  );

  // Build deduplicated list of candidate moves available for "Compare A vs B"
  const candidateMoveOptions = useMemo<Array<{ san: string; uci: string; tag: string }>>(() => {
    const list: Array<{ san: string; uci: string; tag: string }> = [];
    const seen = new Set<string>();
    const pushOpt = (san: string | null | undefined, uci: string | null | undefined, tag: string) => {
      if (!san || !uci || seen.has(uci)) return;
      seen.add(uci);
      list.push({ san, uci, tag });
    };

    if (currentMove) {
      // Compare moves from fenBefore (best move vs played move vs 2nd best)
      const bestLine = currentMove.topLinesBefore[0];
      const secondLine = currentMove.topLinesBefore[1];
      pushOpt(
        currentMove.bestMoveSan ?? bestLine?.pvSan[0],
        currentMove.bestMoveUci ?? bestLine?.pvUci[0],
        lang === 'es' ? 'Mejor' : 'Best'
      );
      pushOpt(currentMove.san, currentMove.uci, lang === 'es' ? 'Jugada' : 'Played');
      pushOpt(secondLine?.pvSan[0], secondLine?.pvUci[0], '#2');
    }

    // Fallback: if we don't have >= 2 moves from fenBefore, compare live MultiPV lines on displayFen
    if (list.length < 2 && liveEngineLines.length >= 2) {
      list.length = 0;
      seen.clear();
      liveEngineLines.slice(0, 3).forEach((line, idx) => {
        pushOpt(line.pvSan[0], line.pvUci[0], `#${idx + 1}`);
      });
    }

    return list;
  }, [currentMove, liveEngineLines, lang]);

  // Close Compare bar only when the user navigates to a different ply (never while Stockfish deepens!)
  useEffect(() => {
    setCompareOpen(false);
  }, [currentPly]);

  // Keep compare dropdown defaults valid when candidates populate
  useEffect(() => {
    const validUcis = new Set(candidateMoveOptions.map((o) => o.uci));
    if (!compareA || !validUcis.has(compareA)) {
      setCompareA(candidateMoveOptions[0]?.uci ?? '');
    }
    if (!compareB || !validUcis.has(compareB) || compareB === compareA) {
      const alt = candidateMoveOptions.find((o) => o.uci !== (compareA || candidateMoveOptions[0]?.uci));
      setCompareB(alt?.uci ?? candidateMoveOptions[1]?.uci ?? '');
    }
  }, [candidateMoveOptions, compareA, compareB]);
  const lineBundle = useMemo<VerifiedLineBundle>(
    () => (currentMove ? buildVerifiedLineBundle(currentMove) : {}),
    [currentMove]
  );

  // Use contextual follow-ups from the latest structured Coach message when available
  const contextualFollowUps = useMemo<string[]>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const fu = messages[i].structured?.followUps;
      if (fu && fu.length > 0) return fu;
    }
    return t.review.quickQuestions;
  }, [messages, t.review.quickQuestions]);

  const whiteAcc = useMemo(() => computeSideAccuracy(game.moves, 'w'), [game.moves]);
  const blackAcc = useMemo(() => computeSideAccuracy(game.moves, 'b'), [game.moves]);
  const whiteCounts = useMemo(() => countQualities(game.moves, 'w'), [game.moves]);
  const blackCounts = useMemo(() => countQualities(game.moves, 'b'), [game.moves]);
  const gameSummary = useMemo(() => computeGameSummary(game), [game]);

  const handleCopyFen = async () => {
    try {
      await navigator.clipboard.writeText(displayFen);
      setCopiedFen(true);
      setTimeout(() => setCopiedFen(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleExportPgn = () => {
    try {
      const pgn = exportAnnotatedPgn(game);
      const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${game.white.name.replace(/\W+/g, '_')}-vs-${game.black.name.replace(/\W+/g, '_')}.pgn`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportedPgn(true);
      setTimeout(() => setExportedPgn(false), 1800);
    } catch {
      // ignore
    }
  };

  const moveRows = useMemo(() => {
    const rows: Array<{ moveNumber: number; white?: AnalyzedMove; black?: AnalyzedMove }> = [];
    for (const m of game.moves) {
      const last = rows[rows.length - 1];
      if (last && last.moveNumber === m.moveNumber && m.color === 'b' && !last.black) {
        last.black = m;
      } else {
        rows.push({
          moveNumber: m.moveNumber,
          white: m.color === 'w' ? m : undefined,
          black: m.color === 'b' ? m : undefined,
        });
      }
    }
    return rows;
  }, [game.moves]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || isBusy) return;
    setQuestion('');
    onSendQuestion(q);
  };

  return (
    <div
      className="flex h-full flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)',
      }}
    >
      {/* LICHESS-STYLE LIVE ENGINE HEADER (always synced to current board FEN) */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--surface-2)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-2.5">
          {/* Lichess pill ON/OFF toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={prefs.engineEnabled}
            aria-label={t.popover.localEngineToggle}
            onClick={() => onToggleEngine(!prefs.engineEnabled)}
            className="relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors"
            style={{
              backgroundColor: prefs.engineEnabled ? 'var(--status-ok)' : 'var(--surface)',
              border: '1px solid var(--border-strong)',
            }}
            title={t.popover.localEngineToggle}
          >
            <span
              className="inline-block h-3.5 w-3.5 rounded-full transition-transform"
              style={{
                backgroundColor: prefs.engineEnabled
                  ? isDarkTheme
                    ? '#0c0d0f'
                    : '#ffffff'
                  : 'var(--text-muted)',
                transform: prefs.engineEnabled ? 'translateX(20px)' : 'translateX(2px)',
              }}
            />
          </button>

          <span className="font-mono-num min-w-[3.25rem] text-lg font-bold tracking-tight tabular-nums">
            {formatScore(topScore)}
          </span>

          <div className="flex flex-col leading-tight">
            <span className="text-xs font-semibold">Stockfish 19 NNUE</span>
            <span
              className="font-mono-num text-[11px] tabular-nums"
              style={{ color: isEngineThinking ? 'var(--highlight)' : 'var(--text-muted)' }}
            >
              {prefs.engineEnabled
                ? topDepth > 0
                  ? `${t.review.engineDepthLabel(topDepth)} · ${prefs.multiPv} PV`
                  : t.board.calculating
                : 'OFF'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {prefs.engineEnabled && prefs.multiPv > 1 && (
            <button
              type="button"
              onClick={() => setLinesExpanded((e) => !e)}
              className="font-mono-num inline-flex h-7 items-center gap-1 px-2 text-[11px] font-medium transition hover:opacity-80"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--text-muted)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
              }}
              title={linesExpanded ? t.review.collapseLinesTitle : t.review.expandLinesTitle}
              aria-expanded={linesExpanded}
            >
              <span>{linesExpanded ? `${prefs.multiPv}/${prefs.multiPv}` : `1/${prefs.multiPv}`}</span>
              {linesExpanded ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPopoverSettings}
            className="inline-flex h-8 w-8 items-center justify-center rounded transition hover:opacity-75"
            style={{ color: 'var(--text-muted)' }}
            title={t.header.menuTitle}
            aria-label={t.header.menuTitle}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* LICHESS-STYLE LIVE MULTIPV LINES — strictly fixed-height slots so recalculating never bounces the layout */}
      <div
        data-testid="engine-pv-strip"
        className="shrink-0 divide-y"
        style={{
          borderBottom: '1px solid var(--border)',
          borderColor: 'var(--border)',
        }}
        onMouseLeave={() => onHoverPvMove(null)}
      >
        {!prefs.engineEnabled ? (
          <div
            className="flex h-8 items-center px-3.5 text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="truncate">{t.review.engineOffHint}</span>
          </div>
        ) : (
          Array.from({ length: linesExpanded ? prefs.multiPv : 1 }, (_, slotIdx) => {
            const line = liveEngineLines[slotIdx];
            if (!line) {
              return (
                <div
                  key={`slot-${slotIdx}`}
                  className="flex h-8 items-center gap-2 px-3.5"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <span
                    className="font-mono-num w-12 shrink-0 py-0.5 text-center text-xs font-bold opacity-55"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {slotIdx === 0 ? '…' : '–'}
                  </span>
                  <span
                    className="font-mono-num truncate text-[11px] opacity-65"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {slotIdx === 0 ? t.board.calculating : '–'}
                  </span>
                </div>
              );
            }
            return (
              <div
                key={`slot-${slotIdx}`}
                onMouseEnter={() => onHoverPvMove(line.pvUci[0] ?? null)}
                className="flex h-8 items-center gap-2 px-3.5 transition"
                style={{ borderColor: 'var(--border)' }}
              >
                <span
                  className="font-mono-num w-12 shrink-0 py-0.5 text-center text-xs font-bold tabular-nums"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  {formatScore(line.score)}
                </span>
                <div className="caissa-pv-fade min-w-0 flex-1 overflow-hidden">
                  <ClickablePvLine
                    fenStart={displayFen}
                    line={line}
                    notationStyle={prefs.notationStyle}
                    maxPlies={8}
                    hintTitle={t.review.clickMoveHint}
                    onClickMove={onPreviewPvStep}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Hairline advantage graph */}
      <EvalGraph
        moves={game.moves}
        currentPly={currentPly}
        lang={lang}
        notationStyle={prefs.notationStyle}
        onSelectPly={onSelectPly}
      />

      {/* Clean 3-tab bar: Coach | Moves | Facts */}
      <div
        role="tablist"
        className="grid shrink-0 grid-cols-3 text-sm font-medium"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        {(
          [
            { id: 'review', label: t.review.tabReview },
            { id: 'moves', label: `${t.review.tabMoves} (${game.moves.length})` },
            { id: 'engine', label: t.review.tabEngine },
          ] as const
        ).map((tabItem) => {
          const active = tab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              role="tab"
              aria-selected={active}
              onClick={() => setTab(tabItem.id)}
              className="relative py-2.5 transition"
              style={{
                color: active ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              {tabItem.label}
              {active && (
                <span
                  className="absolute inset-x-4 bottom-0 h-[2px]"
                  style={{ backgroundColor: 'var(--highlight)' }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: AI COACH REVIEW */}
      {tab === 'review' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Move verdict header */}
          <div
            className="shrink-0 px-4 py-3"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            {!currentMove ? (
              <p className="font-display text-base" style={{ color: 'var(--text-muted)' }}>
                {t.review.startPositionPrompt}
              </p>
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {qualityMeta && (
                    <MoveQualityBadge
                      quality={qualityMeta.id}
                      size="lg"
                      label={t.qualities[qualityMeta.id].label}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h2 className="font-display truncate text-xl leading-none font-semibold tracking-tight sm:text-2xl">
                        {currentMove.moveNumber}
                        {currentMove.color === 'w' ? '.' : '...'}{' '}
                        {formatSan(currentMove.san, prefs.notationStyle)}
                      </h2>
                      {qualityMeta && (
                        <span
                          className="shrink-0 text-xs font-bold"
                          style={{
                            color: isDarkTheme
                              ? qualityMeta.textOnDark
                              : qualityMeta.textOnLight,
                          }}
                        >
                          {t.qualities[qualityMeta.id].label}
                        </span>
                      )}
                    </div>
                    <div
                      className="font-mono-num mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>
                        {formatScore(currentMove.evalBefore)} → {formatScore(currentMove.evalAfter)}
                      </span>
                      {currentMove.winProbLoss !== null && currentMove.winProbLoss >= 1 && (
                        <span>{t.review.winLoss(currentMove.winProbLoss.toFixed(1))}</span>
                      )}
                      {currentMove.bestMoveSan &&
                        currentMove.bestMoveUci &&
                        currentMove.bestMoveSan !== currentMove.san &&
                        (!currentMove.quality ||
                          !['book', 'best', 'brilliant', 'great'].includes(currentMove.quality) ||
                          (currentMove.winProbLoss ?? 0) >= 1) && (
                          <button
                            onClick={() =>
                              onPreviewPvStep(
                                currentMove.fenBefore,
                                currentMove.topLinesBefore[0]?.pvUci.length
                                  ? currentMove.topLinesBefore[0].pvUci
                                  : [currentMove.bestMoveUci!],
                                0,
                                currentMove.evalBefore ?? { type: 'cp', value: 0 }
                              )
                            }
                            className="underline decoration-dotted underline-offset-2 transition hover:opacity-80"
                            style={{ color: 'var(--highlight)' }}
                            title={t.review.previewBetterTitle}
                          >
                            {t.review.bestBeforeLabel}{' '}
                            <strong>{formatSan(currentMove.bestMoveSan, prefs.notationStyle)}</strong>
                          </button>
                        )}
                    </div>
                    {prefs.maia3Enabled &&
                      (maia3Status?.status === 'downloading' ||
                        maia3Status?.status === 'initializing') && (
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span
                            className="font-mono-num inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px]"
                            style={{
                              backgroundColor: 'var(--surface-2)',
                              color: 'var(--text-muted)',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius)',
                            }}
                          >
                            <Loader2 className="h-3 w-3 animate-spin" />
                            {maia3Status.status === 'downloading'
                              ? lang === 'es'
                                ? `Cargando Maia-3 (${maia3Status.progress}%)…`
                                : `Loading Maia-3 (${maia3Status.progress}%)…`
                              : lang === 'es'
                                ? 'Inicializando Maia-3…'
                                : 'Initializing Maia-3…'}
                          </span>
                        </div>
                      )}
                    {syzygy && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className="font-mono-num inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--highlight)',
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius)',
                          }}
                        >
                          {formatSyzygyBadge(syzygy, lang)}
                        </span>
                      </div>
                    )}
                    {humanLens &&
                      currentMove.quality &&
                      ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(currentMove.quality) &&
                      (humanLens.source === 'maia3' || humanLens.practicalAlternative) && (() => {
                        const rawBestSan =
                          currentMove.bestMoveSan ??
                          currentMove.topLinesBefore[0]?.pvSan[0] ??
                          null;
                        const resolvedBestSan = rawBestSan
                          ? formatSan(rawBestSan, prefs.notationStyle)
                          : lang === 'es'
                            ? 'la mejor'
                            : 'best';
                        const verdictLabel =
                          humanLens.verdict === 'findable'
                            ? lang === 'es'
                              ? 'a tu alcance'
                              : 'findable'
                            : humanLens.verdict === 'stretch'
                              ? lang === 'es'
                                ? 'exigente'
                                : 'stretch'
                              : lang === 'es'
                                ? 'sutileza motor'
                                : 'engine subtlety';
                        return (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className="font-mono-num inline-flex max-w-full items-center gap-1 px-2 py-0.5 text-[11px] leading-snug font-medium whitespace-normal"
                              style={{
                                backgroundColor: 'var(--surface-2)',
                                color:
                                  humanLens.verdict === 'findable'
                                    ? 'var(--highlight)'
                                    : 'var(--text-secondary)',
                                border: '1px solid var(--border)',
                                borderRadius: 'var(--radius)',
                              }}
                              title={lang === 'es' ? humanLens.summaryEs : humanLens.summaryEn}
                            >
                              {humanLens.source === 'maia3' && humanLens.bestMoveHumanProb !== null
                                ? `Maia-3 (${humanLens.targetElo}): ${Math.round(humanLens.bestMoveHumanProb * 100)}% ${resolvedBestSan} · ${verdictLabel}`
                                : lang === 'es'
                                  ? `Alternativa práctica: ${formatSan(humanLens.practicalAlternative?.san ?? '', prefs.notationStyle)}`
                                  : `Practical choice: ${formatSan(humanLens.practicalAlternative?.san ?? '', prefs.notationStyle)}`}
                            </span>
                            {humanLens.source === 'maia3' && humanLens.practicalAlternative && (
                              <span
                                className="font-mono-num text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {lang === 'es' ? 'Práctica:' : 'Practical:'}{' '}
                                <strong style={{ color: 'var(--text)' }}>
                                  {formatSan(humanLens.practicalAlternative.san, prefs.notationStyle)}
                                </strong>
                                {humanLens.practicalAlternative.humanProb !== null
                                  ? ` (${Math.round(humanLens.practicalAlternative.humanProb * 100)}%)`
                                  : ''}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                  </div>
                </div>

                {/* Action CTAs */}
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {onRetryMove &&
                    currentMove.quality &&
                    ['mistake', 'miss', 'blunder'].includes(currentMove.quality) && (
                      <button
                        type="button"
                        onClick={onRetryMove}
                        disabled={isBusy || isPreparingRetry}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          color: 'var(--text)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: 'var(--radius)',
                        }}
                        title={t.review.retryMistakeTitle}
                      >
                        {isPreparingRetry ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" />
                        )}
                        <span>{t.review.retryMistakeBtn}</span>
                      </button>
                    )}
                  <button
                    onClick={() => void handleCopyPromptClick()}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium transition hover:opacity-80 disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text)',
                      borderRadius: 'var(--radius)',
                    }}
                    title={t.review.copyPromptTitle}
                  >
                    {copiedPrompt ? (
                      <Check className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden xl:inline">
                      {copiedPrompt ? t.review.copiedPromptBtn : t.review.copyPromptBtn}
                    </span>
                  </button>
                  <button
                    onClick={onExplainMove}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
                    style={{
                      backgroundColor: configIssue ? 'var(--surface-2)' : 'var(--accent)',
                      color: configIssue ? 'var(--text)' : 'var(--accent-fg)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {coachStatus === 'stockfish'
                      ? t.review.statusStockfish
                      : coachStatus === 'tool'
                        ? t.review.statusToolRunning(coachToolLabel || '')
                        : coachStatus === 'streaming'
                          ? t.review.statusStreaming
                          : hasExplainMessage
                            ? t.review.reExplain
                            : prefs.coachMode === 'socratic'
                              ? lang === 'es'
                                ? `${t.review.explain} (Socrático)`
                                : `${t.review.explain} (Socratic)`
                              : t.review.explain}
                  </button>
                  {isBusy && (
                    <button
                      onClick={onStopStreaming}
                      className="p-1.5"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        borderRadius: 'var(--radius)',
                      }}
                      title={t.review.stop}
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Coach explanation & conversation stream */}
          <div ref={chatScrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
            {configIssue && messages.length === 0 && (
              <div
                className="flex items-start justify-between gap-3 p-3 text-xs"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <div className="space-y-1">
                  <p className="font-semibold">{t.review.connectKeyTitle}</p>
                  <p style={{ color: 'var(--text-muted)' }}>{t.review.connectKeyDesc}</p>
                </div>
                <button
                  onClick={onOpenAiSettings}
                  className="inline-flex shrink-0 items-center gap-1 px-2.5 py-1.5 font-semibold"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {t.review.configureBtn}
                </button>
              </div>
            )}

            {coachError && (
              <div
                role="alert"
                aria-live="polite"
                className="flex items-start gap-2 p-3 text-sm"
                style={{
                  backgroundColor: 'var(--status-error-bg)',
                  color: 'var(--status-error-fg)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{coachError}</span>
              </div>
            )}

            {messages.length === 0 && !configIssue && currentMove && (
              <div className="flex items-start gap-3 py-3">
                <CaissaAvatar size="md" />
                <p
                  className="font-coach caissa-coach-text italic"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.review.emptyCoachHint(aiConfig.playerElo)}
                </p>
              </div>
            )}

            {messages.map((msg, msgIdx) => {
              if (msg.role === 'assistant') {
                const isStreamingThis = streamingMessageId
                  ? msg.id === streamingMessageId
                  : msgIdx === messages.length - 1;
                return (
                  <AssistantMessageBlock
                    key={msg.id}
                    msg={msg}
                    msgIdx={msgIdx}
                    totalMessages={messages.length}
                    isBusy={isBusy}
                    isStreamingThisMessage={isStreamingThis}
                    coachStatus={coachStatus}
                    coachToolLabel={coachToolLabel}
                    bundle={msg.lineBundle ?? lineBundle}
                    lang={lang}
                    notationStyle={prefs.notationStyle}
                    reduceMotion={prefs.reduceMotion}
                    activeStepKey={activeStepKey}
                    showBetterPlan={showBetterPlanForMove}
                    canSaveToNotebook={Boolean(
                      msgIdx === saveBtnMsgIdx &&
                        currentMove?.quality &&
                        ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(currentMove.quality)
                    )}
                    isSavedToNotebook={isCurrentMoveSaved}
                    isSavingMistake={isSavingMistake}
                    onSaveToNotebook={onSaveCurrentMove}
                    onActivateStep={onActivateCoachStep}
                    onPreviewBetterPlan={(lineId, msgBundle) => {
                      const line = msgBundle[lineId];
                      if (line) {
                        onPreviewPvStep(line.startFen, line.pvUci, 0, line.score);
                      }
                    }}
                    onShowAnnotations={onShowAnnotations}
                    onSelectPly={onSelectPly}
                    onRetryLastMessage={onRetryLastMessage}
                    onClearChat={onClearChat}
                    onHoverNotation={onHoverNotation}
                  />
                );
              }

              return (
                <div key={msg.id} className="flex justify-end">
                  <div
                    className="caissa-coach-step max-w-[86%] px-3.5 py-2"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-lg)',
                    }}
                  >
                    {msg.content}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Modern unified chat composer with inline QuickModelPicker */}
          {currentMove && (
            <div
              className="shrink-0 space-y-2 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4"
              style={{ borderTop: '1px solid var(--border)' }}
            >
              {question.trim() === '' && !isBusy && contextualFollowUps.length > 0 && (
                <div className="space-y-1">
                  {contextualFollowUps.slice(0, 2).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onSendQuestion(q)}
                      className="flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-left text-xs transition hover:opacity-80"
                      style={{
                        color: 'var(--text-muted)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <CornerDownRight
                        className="h-3 w-3 shrink-0"
                        style={{ color: 'var(--highlight)' }}
                      />
                      <span className="truncate">{q}</span>
                    </button>
                  ))}
                </div>
              )}

              {compareOpen && candidateMoveOptions.length >= 2 && onCompareCandidates && (
                <div
                  className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 p-2 text-xs sm:flex sm:flex-wrap"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <select
                    aria-label={lang === 'es' ? 'Candidata A' : 'Candidate A'}
                    value={compareA}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (next === compareB) setCompareB(compareA);
                      setCompareA(next);
                    }}
                    className="font-mono-num min-w-0 flex-1 px-2 py-1.5 text-base sm:py-1 sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {candidateMoveOptions.map((opt) => (
                      <option key={opt.uci} value={opt.uci}>
                        {formatSan(opt.san, prefs.notationStyle)} ({opt.tag})
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    vs
                  </span>
                  <select
                    aria-label={lang === 'es' ? 'Candidata B' : 'Candidate B'}
                    value={compareB}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (next === compareA) setCompareA(compareB);
                      setCompareB(next);
                    }}
                    className="font-mono-num min-w-0 flex-1 px-2 py-1.5 text-base sm:py-1 sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {candidateMoveOptions.map((opt) => (
                      <option key={opt.uci} value={opt.uci}>
                        {formatSan(opt.san, prefs.notationStyle)} ({opt.tag})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isBusy || !compareA || !compareB || compareA === compareB}
                    onClick={() => {
                      const a = candidateMoveOptions.find((o) => o.uci === compareA);
                      const b = candidateMoveOptions.find((o) => o.uci === compareB);
                      if (a && b) {
                        setCompareOpen(false);
                        onCompareCandidates({ san: a.san, uci: a.uci }, { san: b.san, uci: b.uci });
                      }
                    }}
                    className="col-span-3 px-2.5 py-1.5 text-xs font-semibold transition-opacity duration-150 hover:opacity-90 disabled:opacity-45 sm:col-span-1 sm:py-1"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {lang === 'es' ? 'Comparar' : 'Compare'}
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="overflow-visible transition"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  disabled={isBusy}
                  placeholder={t.review.askPlaceholder}
                  aria-label={t.review.askPlaceholder}
                  className="w-full bg-transparent px-3.5 pt-2.5 pb-1.5 text-base sm:text-sm"
                  style={{ color: 'var(--text)' }}
                />
                <div className="flex items-center justify-between gap-2 px-2 pb-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <QuickModelPicker
                      lang={lang}
                      config={aiConfig}
                      disabled={isBusy}
                      onChangeModel={onQuickChangeModel}
                      onOpenFullSettings={onOpenAiSettings}
                    />
                    {onToggleCoachMode && (
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-pressed={prefs.coachMode === 'socratic'}
                        onClick={() =>
                          onToggleCoachMode(prefs.coachMode === 'socratic' ? 'direct' : 'socratic')
                        }
                        className="inline-flex h-8 cursor-pointer items-center gap-1 px-2 text-[11px] font-medium transition-colors duration-150 hover:opacity-85 disabled:opacity-50 sm:h-6"
                        style={{
                          backgroundColor:
                            prefs.coachMode === 'socratic' ? 'var(--accent-soft)' : 'transparent',
                          color:
                            prefs.coachMode === 'socratic'
                              ? 'var(--highlight)'
                              : 'var(--text-muted)',
                          borderRadius: 'var(--radius)',
                        }}
                        title={
                          lang === 'es'
                            ? 'Modo Socrático: cAIssa te da pistas y preguntas antes de revelar la respuesta'
                            : 'Socratic mode: cAIssa guides you with questions before revealing the answer'
                        }
                      >
                        <HelpCircle className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                        <span>{lang === 'es' ? 'Socrático' : 'Socratic'}</span>
                      </button>
                    )}
                    {onCompareCandidates && candidateMoveOptions.length >= 2 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-expanded={compareOpen}
                        onClick={() => setCompareOpen((o) => !o)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 px-2 text-[11px] font-medium transition-colors duration-150 hover:opacity-85 disabled:opacity-50 sm:h-6"
                        style={{
                          backgroundColor: compareOpen ? 'var(--accent-soft)' : 'transparent',
                          color: compareOpen ? 'var(--highlight)' : 'var(--text-muted)',
                          borderRadius: 'var(--radius)',
                        }}
                        title={
                          lang === 'es'
                            ? 'Comparar dos jugadas candidatas con Stockfish + IA'
                            : 'Compare two candidate moves with Stockfish + AI'
                        }
                      >
                        <GitCompareArrows className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                        <span className="hidden sm:inline">
                          {lang === 'es' ? 'Comparar' : 'Compare'}
                        </span>
                      </button>
                    )}
                  </div>
                  {isBusy ? (
                    <button
                      type="button"
                      onClick={onStopStreaming}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center transition hover:opacity-85 sm:h-7 sm:w-7"
                      style={{
                        backgroundColor: 'var(--surface)',
                        color: 'var(--text)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                      }}
                      title={t.review.stop}
                      aria-label={t.review.stop}
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!question.trim()}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center transition hover:opacity-85 disabled:cursor-default disabled:opacity-35 sm:h-7 sm:w-7"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-fg)',
                        borderRadius: 'var(--radius)',
                      }}
                      title={t.review.send}
                      aria-label={t.review.send}
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LICHESS-STYLE MOVE SHEET, GAME SUMMARY & EXPORT */}
      {tab === 'moves' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {whiteAcc === null && blackAcc === null && (
            <div
              className="flex shrink-0 items-center justify-end gap-1.5 px-4 py-2"
              style={{ borderBottom: '1px solid var(--border)' }}
            >
              <button
                type="button"
                onClick={() => void handleCopyFen()}
                className="font-mono-num inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] font-medium transition hover:opacity-80"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text-secondary)',
                  borderRadius: 'var(--radius)',
                }}
                title={lang === 'es' ? 'Copiar FEN actual' : 'Copy current FEN'}
              >
                {copiedFen ? (
                  <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                FEN
              </button>
              <button
                type="button"
                onClick={handleExportPgn}
                className="font-mono-num inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] font-medium transition hover:opacity-80"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text-secondary)',
                  borderRadius: 'var(--radius)',
                }}
                title={lang === 'es' ? 'Descargar PGN anotado' : 'Export annotated PGN'}
              >
                {exportedPgn ? (
                  <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                ) : (
                  <Download className="h-3 w-3" />
                )}
                PGN
              </button>
            </div>
          )}
          {(whiteAcc !== null || blackAcc !== null) && (
            <div
              className="shrink-0 space-y-2.5 px-4 py-3"
              style={{ borderBottom: '1px solid var(--border)' }}
            >
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="flex min-w-0 flex-col sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2">
                  <span className="truncate font-semibold">{game.white.name}</span>
                  <div className="flex items-baseline gap-1.5">
                    {whiteAcc !== null && (
                      <span className="font-mono-num text-sm font-bold">
                        {whiteAcc.toFixed(1)}%
                      </span>
                    )}
                    {gameSummary.whiteAcpl !== null && (
                      <span
                        className="font-mono-num text-[10px] whitespace-nowrap"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {gameSummary.whiteAcpl} ACPL
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex min-w-0 flex-col items-end text-right sm:flex-row-reverse sm:flex-wrap sm:items-baseline sm:justify-start sm:gap-x-2">
                  <span className="max-w-full truncate font-semibold">{game.black.name}</span>
                  <div className="flex items-baseline gap-1.5">
                    {blackAcc !== null && (
                      <span className="font-mono-num text-sm font-bold">
                        {blackAcc.toFixed(1)}%
                      </span>
                    )}
                    {gameSummary.blackAcpl !== null && (
                      <span
                        className="font-mono-num text-[10px] whitespace-nowrap"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {gameSummary.blackAcpl} ACPL
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Phase accuracy breakdown (Opening / Middlegame / Endgame) */}
              <div className="grid grid-cols-3 gap-1.5 text-center">
                {(
                  [
                    {
                      key: 'opening' as const,
                      label: lang === 'es' ? 'Apertura' : 'Opening',
                    },
                    {
                      key: 'middlegame' as const,
                      label: lang === 'es' ? 'Medio juego' : 'Middlegame',
                    },
                    {
                      key: 'endgame' as const,
                      label: lang === 'es' ? 'Final' : 'Endgame',
                    },
                  ] as const
                ).map((ph) => {
                  const p = gameSummary.phaseAccuracy[ph.key];
                  return (
                    <div
                      key={ph.key}
                      className="px-2 py-1"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <div
                        className="text-[11px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {ph.label}
                      </div>
                      <div className="font-mono-num mt-0.5 text-[11px] font-semibold">
                        {p.w !== null ? `${p.w.toFixed(0)}%` : '–'}
                        <span className="mx-1 opacity-40">/</span>
                        {p.b !== null ? `${p.b.toFixed(0)}%` : '–'}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Clickable top critical moments */}
              {gameSummary.criticalMoments.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="text-[11px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {lang === 'es' ? 'Claves:' : 'Key:'}
                  </span>
                  {gameSummary.criticalMoments.map((cm) => (
                    <button
                      key={cm.ply}
                      type="button"
                      onClick={() => {
                        onSelectPly(cm.ply);
                        setTab('review');
                      }}
                      className="font-mono-num inline-flex cursor-pointer items-center gap-1 px-2 py-0.5 text-[11px] font-semibold transition hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        color: 'var(--text)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <MoveQualityBadge
                        quality={cm.quality}
                        size="xs"
                        label={t.qualities[cm.quality].label}
                      />
                      <span>
                        {cm.moveNumber}
                        {cm.color === 'w' ? '.' : '...'}
                        {formatSan(cm.san, prefs.notationStyle)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Compact AI Game Report trigger + streamed report */}
              {onGenerateGameReport && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={gameReportLoading}
                      onClick={onGenerateGameReport}
                      className="inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-fg)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      {gameReportLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      {gameReportLoading
                        ? lang === 'es'
                          ? 'Generando informe…'
                          : 'Generating report…'
                        : lang === 'es'
                          ? 'Informe de partida (IA)'
                          : 'Game Report (AI)'}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyFen()}
                        className="font-mono-num inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] font-medium transition hover:opacity-80"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          color: 'var(--text-secondary)',
                          borderRadius: 'var(--radius)',
                        }}
                        title={lang === 'es' ? 'Copiar FEN actual' : 'Copy current FEN'}
                      >
                        {copiedFen ? (
                          <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        FEN
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPgn}
                        className="font-mono-num inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] font-medium transition hover:opacity-80"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          color: 'var(--text-secondary)',
                          borderRadius: 'var(--radius)',
                        }}
                        title={lang === 'es' ? 'Descargar PGN anotado' : 'Export annotated PGN'}
                      >
                        {exportedPgn ? (
                          <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        PGN
                      </button>
                    </div>
                  </div>

                  {gameReportText && (
                    <div
                      className="max-h-40 overflow-y-auto p-2.5 text-xs"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        borderLeft: '3px solid var(--highlight)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <FormattedCoachText
                        content={gameReportText}
                        onHoverNotation={onHoverNotation}
                        notationStyle={prefs.notationStyle}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                {SUMMARY_QUALITIES.map((q) => {
                  const w = whiteCounts[q];
                  const b = blackCounts[q];
                  if (w === 0 && b === 0 && q === 'miss') return null;
                  const meta = MOVE_QUALITY_META[q];
                  return (
                    <div
                      key={q}
                      className="grid grid-cols-[36px_1fr_36px] items-center text-xs"
                    >
                      <span
                        className="font-mono-num font-semibold"
                        style={{
                          color:
                            w > 0
                              ? isDarkTheme
                                ? meta.textOnDark
                                : meta.textOnLight
                              : 'var(--text-muted)',
                        }}
                      >
                        {w}
                      </span>
                      <div
                        className="flex items-center justify-center gap-2 text-xs"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <MoveQualityBadge
                          quality={q}
                          size="xs"
                          label={t.qualities[q].label}
                        />
                        <span>{t.qualities[q].shortLabel}</span>
                      </div>
                      <span
                        className="font-mono-num text-right font-semibold"
                        style={{
                          color:
                            b > 0
                              ? isDarkTheme
                                ? meta.textOnDark
                                : meta.textOnLight
                              : 'var(--text-muted)',
                        }}
                      >
                        {b}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-2.5 py-2">
            <div className="space-y-0.5">
              {moveRows.map((row) => (
                <div
                  key={row.moveNumber}
                  className="grid grid-cols-[26px_1fr_1fr] items-center gap-1"
                >
                  <span
                    className="font-mono-num text-right text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {row.moveNumber}.
                  </span>
                  {[row.white, row.black].map((m, idx) => {
                    if (!m) return <div key={idx} className="h-7" />;
                    const active = m.ply === currentPly;
                    const meta = m.quality ? MOVE_QUALITY_META[m.quality] : null;
                    return (
                      <button
                        key={m.ply}
                        ref={active ? activeMoveRef : undefined}
                        onClick={() => onSelectPly(m.ply)}
                        className="flex h-8 items-center justify-between px-2.5 text-sm transition"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                          color: 'var(--text)',
                          borderRadius: 'var(--radius)',
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        <span className="font-mono-num flex items-center gap-1.5">
                          {meta && (
                            <MoveQualityBadge
                              quality={meta.id}
                              size="xs"
                              label={t.qualities[meta.id].label}
                            />
                          )}
                          {formatSan(m.san, prefs.notationStyle)}
                        </span>
                        {m.evalAfter && (
                          <span
                            className="font-mono-num text-[10px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {formatScore(m.evalAfter)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: VERIFIED BOARD FACTS */}
      {tab === 'engine' && (
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {!boardFacts || !currentMove ? (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.review.noLinesYet}
            </p>
          ) : (
            <div className="space-y-2.5">
              <div
                className="text-xs font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                {t.review.verifiedFactsTitle}
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt style={{ color: 'var(--text-muted)' }}>{t.review.phaseLabel}</dt>
                <dd className="text-right">{t.phases[boardFacts.phase]}</dd>
                <dt style={{ color: 'var(--text-muted)' }}>{t.review.materialLabel}</dt>
                <dd className="font-mono-num text-right">
                  {boardFacts.materialAfter.diffWhite >= 0 ? '+' : ''}
                  {boardFacts.materialAfter.diffWhite} (
                  {t.review.materialShort(
                    boardFacts.materialAfter.white,
                    boardFacts.materialAfter.black
                  )}
                  )
                </dd>
                <dt style={{ color: 'var(--text-muted)' }}>{t.review.hangingLabel}</dt>
                <dd className="font-mono-num text-right">
                  {boardFacts.hangingPiecesAfter.length > 0
                    ? boardFacts.hangingPiecesAfter.map((h) => h.square).join(', ')
                    : t.review.none}
                </dd>
                {boardFacts.refutationFormatted && (
                  <>
                    <dt style={{ color: 'var(--text-muted)' }}>{t.review.refutationLabel}</dt>
                    <dd className="font-mono-num text-right">
                      {formatMoveSequence(boardFacts.refutationFormatted, prefs.notationStyle)}
                    </dd>
                  </>
                )}
              </dl>

              {/* Deterministic tactical motifs & positional structure */}
              {(boardFacts.tacticalMotifs.forks.length > 0 ||
                boardFacts.tacticalMotifs.pins.length > 0 ||
                boardFacts.tacticalMotifs.discoveredAttacks.length > 0 ||
                boardFacts.tacticalMotifs.backRankRisks.length > 0) && (
                <div
                  className="mt-3 space-y-1.5 p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div className="font-medium" style={{ color: 'var(--text-muted)' }}>
                    {lang === 'es' ? 'Motivos tácticos' : 'Tactical motifs'}
                  </div>
                  <ul className="space-y-1" style={{ color: 'var(--text-secondary)' }}>
                    {boardFacts.tacticalMotifs.forks.slice(0, 2).map((f, i) => (
                      <li key={`fork-${i}`} className="font-mono-num">
                        {lang === 'es' ? 'Ataque doble' : 'Fork'}:{' '}
                        {renderChessProse(
                          `${f.attackerSquare} → ${f.targets.map((tg) => tg.square).join(', ')}`,
                          onHoverNotation,
                          prefs.notationStyle
                        )}
                      </li>
                    ))}
                    {boardFacts.tacticalMotifs.pins.slice(0, 2).map((p, i) => (
                      <li key={`pin-${i}`} className="font-mono-num">
                        {p.absolute
                          ? lang === 'es'
                            ? 'Clavada absoluta'
                            : 'Absolute pin'
                          : lang === 'es'
                            ? 'Clavada relativa'
                            : 'Relative pin'}
                        :{' '}
                        {renderChessProse(
                          `${p.pinnerSquare} → ${p.pinnedSquare} (${p.shieldedSquare})`,
                          onHoverNotation,
                          prefs.notationStyle
                        )}
                      </li>
                    ))}
                    {boardFacts.tacticalMotifs.discoveredAttacks.slice(0, 2).map((d, i) => (
                      <li key={`disc-${i}`} className="font-mono-num">
                        {d.isCheck
                          ? lang === 'es'
                            ? 'Jaque a la descubierta'
                            : 'Discovered check'
                          : lang === 'es'
                            ? 'Ataque a la descubierta'
                            : 'Discovered attack'}
                        :{' '}
                        {renderChessProse(
                          `${d.sliderSquare} → ${d.targetSquare}`,
                          onHoverNotation,
                          prefs.notationStyle
                        )}
                      </li>
                    ))}
                    {boardFacts.tacticalMotifs.backRankRisks.map((br, i) => (
                      <li key={`br-${i}`} className="font-mono-num">
                        {lang === 'es' ? 'Riesgo en octava fila' : 'Back-rank weakness'}:{' '}
                        {renderChessProse(br.kingSquare, onHoverNotation, prefs.notationStyle)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(boardFacts.positionalStructure.pawns.w.passed.length > 0 ||
                boardFacts.positionalStructure.pawns.b.passed.length > 0 ||
                boardFacts.positionalStructure.pawns.w.isolated.length > 0 ||
                boardFacts.positionalStructure.pawns.b.isolated.length > 0 ||
                boardFacts.positionalStructure.kingSafety.w.exposedInCenter ||
                boardFacts.positionalStructure.kingSafety.b.exposedInCenter) && (
                <div
                  className="mt-3 space-y-1.5 p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div className="font-medium" style={{ color: 'var(--text-muted)' }}>
                    {lang === 'es' ? 'Estructura y seguridad del rey' : 'Pawn structure & king safety'}
                  </div>
                  <dl className="grid grid-cols-2 gap-y-1 text-[11px]">
                    {(boardFacts.positionalStructure.pawns.w.passed.length > 0 ||
                      boardFacts.positionalStructure.pawns.b.passed.length > 0) && (
                      <>
                        <dt style={{ color: 'var(--text-muted)' }}>
                          {lang === 'es' ? 'Peones pasados' : 'Passed pawns'}
                        </dt>
                        <dd className="font-mono-num text-right">
                          {renderChessProse(
                            [
                              ...boardFacts.positionalStructure.pawns.w.passed,
                              ...boardFacts.positionalStructure.pawns.b.passed,
                            ].join(', '),
                            onHoverNotation,
                            prefs.notationStyle
                          )}
                        </dd>
                      </>
                    )}
                    {(boardFacts.positionalStructure.pawns.w.isolated.length > 0 ||
                      boardFacts.positionalStructure.pawns.b.isolated.length > 0) && (
                      <>
                        <dt style={{ color: 'var(--text-muted)' }}>
                          {lang === 'es' ? 'Peones aislados' : 'Isolated pawns'}
                        </dt>
                        <dd className="font-mono-num text-right">
                          {renderChessProse(
                            [
                              ...boardFacts.positionalStructure.pawns.w.isolated,
                              ...boardFacts.positionalStructure.pawns.b.isolated,
                            ].join(', '),
                            onHoverNotation,
                            prefs.notationStyle
                          )}
                        </dd>
                      </>
                    )}
                    {(boardFacts.positionalStructure.kingSafety.w.exposedInCenter ||
                      boardFacts.positionalStructure.kingSafety.b.exposedInCenter) && (
                      <>
                        <dt style={{ color: 'var(--text-muted)' }}>
                          {lang === 'es' ? 'Rey sin enrocar' : 'Uncastled king'}
                        </dt>
                        <dd className="font-mono-num text-right">
                          {[
                            boardFacts.positionalStructure.kingSafety.w.exposedInCenter
                              ? boardFacts.positionalStructure.kingSafety.w.kingSquare
                              : null,
                            boardFacts.positionalStructure.kingSafety.b.exposedInCenter
                              ? boardFacts.positionalStructure.kingSafety.b.kingSquare
                              : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </dd>
                      </>
                    )}
                  </dl>
                </div>
              )}

              {syzygy && (
                <div
                  className="mt-3 space-y-1.5 p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
                      {lang === 'es'
                        ? `Tabla exacta Syzygy (${syzygy.pieceCount} piezas)`
                        : `Syzygy tablebase (${syzygy.pieceCount} pieces)`}
                    </span>
                    <span className="font-mono-num font-semibold" style={{ color: 'var(--highlight)' }}>
                      {formatSyzygyBadge(syzygy, lang).replace('Syzygy: ', '')}
                    </span>
                  </div>
                  {syzygy.topMoves.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {syzygy.topMoves.map((m) => {
                        const catLabel =
                          m.category === 'win' || m.category === 'maybe-win'
                            ? lang === 'es'
                              ? 'gana'
                              : 'win'
                            : m.category === 'cursed-win' || m.category === 'blessed-loss'
                              ? lang === 'es'
                                ? 'tablas 50j'
                                : 'draw (50m)'
                              : m.category === 'loss' || m.category === 'maybe-loss'
                                ? lang === 'es'
                                  ? 'pierde'
                                  : 'loss'
                                : lang === 'es'
                                  ? 'tablas'
                                  : 'draw';
                        return (
                          <button
                            key={m.uci}
                            type="button"
                            onClick={() =>
                              onPreviewPvStep(
                                displayFen,
                                [m.uci],
                                0,
                                displayScore ?? { type: 'cp', value: 0 }
                              )
                            }
                            className="font-mono-num px-2 py-0.5 text-[11px] transition-opacity duration-150 hover:opacity-80"
                            style={{
                              backgroundColor: 'var(--surface)',
                              color: 'var(--text)',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius)',
                            }}
                            title={t.review.clickMoveHint}
                          >
                            {formatSan(m.san, prefs.notationStyle)} ({catLabel})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {humanLens && (
                <div
                  className="mt-4 space-y-2 p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {humanLens.source === 'maia3'
                        ? `Maia-3 · ${humanLens.targetElo} ELO`
                        : lang === 'es'
                          ? 'Lente humana (heurística)'
                          : 'Human lens (heuristic)'}
                    </span>
                    {maia3Status?.status === 'downloading' && (
                      <span className="font-mono-num text-[11px]" style={{ color: 'var(--highlight)' }}>
                        {maia3Status.progress}%
                      </span>
                    )}
                  </div>
                  <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {lang === 'es' ? humanLens.summaryEs : humanLens.summaryEn}
                  </p>
                  {humanLens.source === 'maia3' && (
                    <dl className="grid grid-cols-2 gap-y-1.5 pt-1 text-[11px]">
                      {humanLens.bestMoveHumanProb !== null && (
                        <>
                          <dt style={{ color: 'var(--text-muted)' }}>
                            {lang === 'es' ? 'Prob. mejor jugada' : 'Best move probability'}
                          </dt>
                          <dd className="font-mono-num text-right font-semibold">
                            {Math.round(humanLens.bestMoveHumanProb * 100)}%
                          </dd>
                        </>
                      )}
                      {humanLens.playedMoveHumanProb !== null && (
                        <>
                          <dt style={{ color: 'var(--text-muted)' }}>
                            {lang === 'es' ? 'Prob. jugada realizada' : 'Played move probability'}
                          </dt>
                          <dd className="font-mono-num text-right">
                            {Math.round(humanLens.playedMoveHumanProb * 100)}%
                          </dd>
                        </>
                      )}
                      {humanLens.topHumanMove && (
                        <>
                          <dt style={{ color: 'var(--text-muted)' }}>
                            {lang === 'es' ? 'Jugada humana #1' : 'Top human move'}
                          </dt>
                          <dd className="font-mono-num text-right font-semibold">
                            {formatSan(humanLens.topHumanMove.san, prefs.notationStyle)} ({Math.round(humanLens.topHumanMove.prob * 100)}%)
                          </dd>
                        </>
                      )}
                    </dl>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
