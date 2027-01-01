import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Clock,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Target,
} from 'lucide-react';
import type { AnalyzedMove, EngineLine, GameData, Score } from '../../types/chess';
import type { Language } from '../../config/i18n';
import { TRANSLATIONS } from '../../config/i18n';
import { formatScore } from '../../engine/classification';
import { formatMoveSequence, type NotationStyle } from '../../engine/notation';
import { getClocksAtPly } from '../../engine/gameSummary';
import type { HighlightStyleOption } from '../../config/preferences';
import type { HoverBoardAnnotation } from '../../ai/notationHover';
import { EvalBar } from './EvalBar';
import { MoveQualityBadge } from './MoveQualityBadge';
import { BoardAnnotationsOverlay } from './BoardAnnotationsOverlay';

export interface PendingPromotion {
  from: string;
  to: string;
  color: 'w' | 'b';
}

export interface BoardOverlayPreview {
  mode: 'whatif' | 'pv' | 'coach';
  label: string;
  from: string;
  to: string;
  evalScore: Score | null;
  loading: boolean;
  caption?: string;
  stepIndex?: number;
  stepTotal?: number;
  stepFrames?: Array<{ label: string; active: boolean; onClick: () => void }>;
  onReplayStep?: () => void;
  onPrevStep?: () => void;
  onNextStep?: () => void;
}

export interface BoardDrillView {
  index: number;
  total: number;
  side: 'w' | 'b';
  opening?: string;
  status: 'solving' | 'solved' | 'revealed';
  resetNonce?: number;
  onExit: () => void;
}

interface ChessBoardPanelProps {
  lang: Language;
  game: GameData;
  currentPly: number;
  currentMove: AnalyzedMove | null;
  displayFen: string;
  displayScore: Score | null;
  /** Stockfish lines computed specifically for `displayFen` */
  liveEngineLines: EngineLine[];
  /** Whether Stockfish is still deepening its search for `displayFen` */
  isEngineThinking: boolean;
  /** Number of best-move arrows to draw for `displayFen` (0..5) */
  arrowCount: number;
  /** Optional UCI move hovered in the PV list (for `displayFen`) */
  hoveredPvUci: string | null;
  /** Pedagogical arrows & highlighted squares from the active Coach step/reply */
  coachShapes: DrawShape[];
  /** Ephemeral hover spotlight / arrow when hovering chess notation in Coach text */
  hoverAnnotation?: HoverBoardAnnotation | null;
  /** Active blunder drill session (hides spoilers while solving) */
  drillView?: BoardDrillView | null;
  highlightStyle?: HighlightStyleOption;
  notationStyle?: NotationStyle;
  showCoordinates: boolean;
  showQualityBadges: boolean;
  orientation: 'white' | 'black';
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  overlayPreview: BoardOverlayPreview | null;
  pendingPromotion?: PendingPromotion | null;
  onChoosePromotion?: (piece: 'q' | 'r' | 'b' | 'n') => void;
  onCancelPromotion?: () => void;
  onUserMove: (from: string, to: string) => void;
  onExitOverlay: () => void;
  onAskAboutWhatIf: () => void;
  onGoToPly: (ply: number) => void;
  onNextKeyMoment: () => void;
  onFlipBoard: () => void;
}

function inspectBoardFen(fen: string): { legalDests: Map<Key, Key[]>; inCheck: boolean } {
  const legalDests = new Map<Key, Key[]>();
  let inCheck = false;
  try {
    const chess = new Chess(fen);
    inCheck = chess.inCheck();
    for (const m of chess.moves({ verbose: true })) {
      const from = m.from as Key;
      const to = m.to as Key;
      const list = legalDests.get(from);
      if (list) list.push(to);
      else legalDests.set(from, [to]);
    }
  } catch {
    // ignore
  }
  return { legalDests, inCheck };
}

function squareToPercentCoords(square: string, orientation: 'white' | 'black') {
  const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = parseInt(square[1], 10) - 1;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  return {
    leftPct: ((col + 1) / 8) * 100,
    topPct: (row / 8) * 100,
    isRightEdge: col === 7,
    isTopEdge: row === 0,
  };
}

/**
 * Build Lichess-style engine arrows guaranteed to be legal on `displayFen`.
 * Never draws stale arrows from a previous ply or empty square.
 */
export function buildSyncedArrows(
  displayFen: string,
  liveLines: EngineLine[],
  arrowCount: number,
  hoveredPvUci: string | null
): DrawShape[] {
  if (arrowCount <= 0 && !hoveredPvUci) return [];

  let chess: Chess;
  try {
    chess = new Chess(displayFen);
  } catch {
    return [];
  }

  const turn = chess.turn();
  const isLegalArrow = (uci: string): boolean => {
    if (!uci || uci.length < 4) return false;
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const piece = chess.get(from);
    if (!piece || piece.color !== turn) return false;
    const legal = chess.moves({ square: from, verbose: true });
    return legal.some((m) => m.to === to);
  };

  const shapes: DrawShape[] = [];
  const seen = new Set<string>();

  // Draw secondary lines first so the #1 best move arrow sits cleanly on top
  const candidateLines = liveLines.slice(0, Math.max(0, arrowCount));
  for (let i = candidateLines.length - 1; i >= 0; i--) {
    const uci = candidateLines[i].pvUci[0];
    if (!uci || !isLegalArrow(uci)) continue;
    const key = uci.slice(0, 4);
    if (seen.has(key)) continue;
    seen.add(key);

    const orig = uci.slice(0, 2) as Key;
    const dest = uci.slice(2, 4) as Key;
    const isPrimary = i === 0;

    shapes.push({
      orig,
      dest,
      brush: isPrimary ? 'paleBlue' : 'paleGrey',
      modifiers: {
        lineWidth: isPrimary ? 11 : i === 1 ? 8 : 6,
      },
    });
  }

  // Hovering a specific PV line highlights its move in crisp green
  if (hoveredPvUci && isLegalArrow(hoveredPvUci)) {
    shapes.push({
      orig: hoveredPvUci.slice(0, 2) as Key,
      dest: hoveredPvUci.slice(2, 4) as Key,
      brush: 'paleGreen',
      modifiers: { lineWidth: 12 },
    });
  }

  return shapes;
}

export const ChessBoardPanel = memo(function ChessBoardPanel({
  lang,
  game,
  currentPly,
  currentMove,
  displayFen,
  displayScore,
  liveEngineLines,
  isEngineThinking,
  arrowCount,
  hoveredPvUci,
  coachShapes,
  hoverAnnotation = null,
  drillView,
  highlightStyle = 'tint',
  notationStyle = 'san-en',
  showCoordinates,
  showQualityBadges,
  orientation,
  whiteAccuracy,
  blackAccuracy,
  overlayPreview,
  pendingPromotion = null,
  onChoosePromotion,
  onCancelPromotion,
  onUserMove,
  onExitOverlay,
  onAskAboutWhatIf,
  onGoToPly,
  onNextKeyMoment,
  onFlipBoard,
}: ChessBoardPanelProps) {
  const t = TRANSLATIONS[lang];
  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const activeStepBtnRef = useRef<HTMLButtonElement | null>(null);
  const cgApiRef = useRef<Api | null>(null);
  const onUserMoveRef = useRef(onUserMove);
  onUserMoveRef.current = onUserMove;

  const { legalDests, inCheck } = useMemo(() => inspectBoardFen(displayFen), [displayFen]);
  const turnColor = useMemo<'white' | 'black'>(
    () => (displayFen.split(' ')[1] === 'b' ? 'black' : 'white'),
    [displayFen]
  );

  // Settle engine arrows briefly (min depth 8 + ~320ms) so shallow-depth moves don't flicker
  const [settledArrowLines, setSettledArrowLines] = useState<EngineLine[]>([]);
  const fenChangedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    fenChangedAtRef.current = Date.now();
    setSettledArrowLines([]);
  }, [displayFen]);

  useEffect(() => {
    if (liveEngineLines.length === 0) {
      setSettledArrowLines([]);
      return;
    }

    // Search finished -> final best moves are ready immediately
    if (!isEngineThinking) {
      setSettledArrowLines(liveEngineLines);
      return;
    }

    // Wait until Stockfish passes noisy shallow plies (depth >= 8)
    const topDepth = liveEngineLines[0]?.depth ?? 0;
    if (topDepth < 8) {
      return;
    }

    const elapsed = Date.now() - fenChangedAtRef.current;
    const delayMs = Math.max(180, 320 - elapsed);
    const timer = window.setTimeout(() => {
      setSettledArrowLines(liveEngineLines);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [displayFen, liveEngineLines, isEngineThinking]);

  const autoShapes = useMemo<DrawShape[]>(() => {
    // During an active blunder drill, never leak Stockfish arrows as spoilers
    if (drillView) {
      return drillView.status === 'solving' ? [] : coachShapes;
    }
    // When inspecting Coach pedagogical annotations/steps, keep the board clean by showing those shapes
    if (coachShapes.length > 0 && !hoveredPvUci) {
      return coachShapes;
    }
    const engineShapes = buildSyncedArrows(displayFen, settledArrowLines, arrowCount, hoveredPvUci);
    return coachShapes.length > 0 ? [...engineShapes, ...coachShapes] : engineShapes;
  }, [displayFen, settledArrowLines, arrowCount, hoveredPvUci, coachShapes, drillView]);

  useEffect(() => {
    activeStepBtnRef.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [overlayPreview?.stepIndex, overlayPreview?.label]);

  useEffect(() => {
    if (!pendingPromotion || !onCancelPromotion) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelPromotion();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingPromotion, onCancelPromotion]);

  useEffect(() => {
    if (!boardContainerRef.current) return;
    const api = Chessground(boardContainerRef.current, {
      fen: displayFen,
      orientation,
      coordinates: showCoordinates,
      animation: { enabled: true, duration: 160 },
      movable: {
        free: false,
        color: 'both',
        dests: legalDests,
        showDests: true,
        events: {
          after: (orig, dest) => onUserMoveRef.current(orig, dest),
        },
      },
      drawable: { enabled: true, visible: true, autoShapes: [] },
    });
    cgApiRef.current = api;
    return () => {
      api.destroy();
      cgApiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Position / board settings update ONLY (never runs on arrow/hover changes so animations stay silky)
  const lastMoveFrom = overlayPreview ? overlayPreview.from : currentMove?.from ?? null;
  const lastMoveTo = overlayPreview ? overlayPreview.to : currentMove?.to ?? null;

  const drillResetNonce = drillView?.resetNonce ?? 0;

  useEffect(() => {
    const api = cgApiRef.current;
    if (!api) return;
    const lastMove: Key[] | undefined =
      lastMoveFrom && lastMoveTo ? [lastMoveFrom as Key, lastMoveTo as Key] : undefined;
    api.set({
      fen: displayFen,
      orientation,
      coordinates: showCoordinates,
      turnColor,
      check: inCheck ? turnColor : false,
      lastMove,
      movable: {
        free: false,
        color: turnColor,
        dests: legalDests,
        showDests: true,
      },
    });
  }, [
    displayFen,
    orientation,
    showCoordinates,
    turnColor,
    inCheck,
    legalDests,
    lastMoveFrom,
    lastMoveTo,
    drillResetNonce,
  ]);

  // Arrows & highlights are rendered by our custom crisp SVG BoardAnnotationsOverlay
  // (keeping Chessground's manual right-click drawing enabled without double-rendering autoShapes).

  const topPlayer = orientation === 'white' ? game.black : game.white;
  const bottomPlayer = orientation === 'white' ? game.white : game.black;
  const topAcc = orientation === 'white' ? blackAccuracy : whiteAccuracy;
  const bottomAcc = orientation === 'white' ? whiteAccuracy : blackAccuracy;

  const clocks = useMemo(
    () => getClocksAtPly(game.moves, currentPly),
    [game.moves, currentPly]
  );
  const topClock = orientation === 'white' ? clocks.black : clocks.white;
  const topClockLow = orientation === 'white' ? clocks.blackLow : clocks.whiteLow;
  const bottomClock = orientation === 'white' ? clocks.white : clocks.black;
  const bottomClockLow = orientation === 'white' ? clocks.whiteLow : clocks.blackLow;

  const qualityId =
    showQualityBadges && !overlayPreview && !drillView && currentMove?.quality
      ? currentMove.quality
      : null;
  const badgeCoords =
    qualityId && currentMove ? squareToPercentCoords(currentMove.to, orientation) : null;

  return (
    <div className="caissa-board-column mx-auto flex flex-col gap-2.5 lg:mx-0">
      {/* Fixed-height top bar on desktop (sm:h-9) so the board never shifts vertically; wraps gracefully on narrow mobile */}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-0.5 text-sm sm:h-9 sm:flex-nowrap">
        {drillView ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="shrink-0 px-1.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                  borderRadius: 'var(--radius)',
                }}
              >
                {t.notebook.drillTag(drillView.index, drillView.total)}
              </span>
              <span className="truncate font-semibold tracking-tight">
                {t.notebook.drillPlayingAs(drillView.side === 'w' ? 'white' : 'black')}
              </span>
            </div>
            {drillView.opening && (
              <span className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                {drillView.opening}
              </span>
            )}
          </>
        ) : overlayPreview ? (
          <div
            className="flex min-h-9 w-full flex-wrap items-center justify-between gap-2 px-2.5 py-1 text-xs sm:h-9 sm:flex-nowrap sm:py-0"
            style={{
              backgroundColor: 'var(--surface)',
              border:
                overlayPreview.mode === 'coach'
                  ? '1px solid var(--highlight)'
                  : '1px solid var(--border-strong)',
              borderRadius: 'var(--radius)',
            }}
          >
            <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto whitespace-nowrap">
              <span
                className="shrink-0 text-[11px] font-semibold"
                style={{ color: 'var(--highlight)' }}
              >
                {overlayPreview.mode === 'whatif'
                  ? t.board.whatIfTag
                  : overlayPreview.mode === 'coach'
                    ? overlayPreview.stepTotal
                      ? `${t.review.stepLabel(overlayPreview.stepIndex ?? 0)}/${overlayPreview.stepTotal}`
                      : t.review.walkthroughBanner
                    : t.board.pvTag}
              </span>
              {(overlayPreview.mode === 'coach' || overlayPreview.mode === 'whatif') &&
              overlayPreview.stepFrames &&
              overlayPreview.stepFrames.length > 0 ? (
                <div className="flex items-center gap-0.5">
                  {overlayPreview.stepFrames.map((frame, i) => (
                    <button
                      key={`${frame.label}-${i}`}
                      ref={frame.active ? activeStepBtnRef : undefined}
                      type="button"
                      onClick={frame.onClick}
                      className="font-mono-num cursor-pointer px-1.5 py-0.5 text-xs transition hover:opacity-90"
                      style={{
                        backgroundColor: frame.active ? 'var(--accent-soft)' : 'transparent',
                        color: frame.active ? 'var(--highlight)' : 'var(--text-secondary)',
                        fontWeight: frame.active ? 700 : 500,
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      {formatMoveSequence(frame.label, notationStyle)}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="font-mono-num truncate font-semibold">
                  {formatMoveSequence(overlayPreview.label, notationStyle)}
                </span>
              )}
              {overlayPreview.mode !== 'coach' && (
                <span
                  className="font-mono-num shrink-0 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {overlayPreview.loading ? t.board.calculating : formatScore(overlayPreview.evalScore)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {overlayPreview.mode === 'coach' &&
                overlayPreview.stepFrames &&
                overlayPreview.stepFrames.length > 1 &&
                overlayPreview.onReplayStep && (
                  <button
                    type="button"
                    onClick={overlayPreview.onReplayStep}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded transition hover:opacity-80 sm:h-6 sm:w-6"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text)',
                    }}
                    title={t.review.replayStepTitle}
                    aria-label={t.review.replayStepTitle}
                  >
                    <RotateCw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                  </button>
                )}
              {(overlayPreview.mode === 'coach' || overlayPreview.mode === 'whatif') &&
                overlayPreview.stepTotal &&
                overlayPreview.stepTotal > 1 && (
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={overlayPreview.onPrevStep}
                      disabled={(overlayPreview.stepIndex ?? 0) <= 0}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded transition hover:opacity-80 disabled:cursor-default disabled:opacity-35 sm:h-6 sm:w-6"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        color: 'var(--text)',
                      }}
                      title={t.review.stepPrevTitle}
                      aria-label={t.review.stepPrevTitle}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={overlayPreview.onNextStep}
                      disabled={(overlayPreview.stepIndex ?? 0) >= overlayPreview.stepTotal - 1}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded transition hover:opacity-80 disabled:cursor-default disabled:opacity-35 sm:h-6 sm:w-6"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        color: 'var(--text)',
                      }}
                      title={t.review.stepNextTitle}
                      aria-label={t.review.stepNextTitle}
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              {overlayPreview.mode === 'whatif' && (
                <button
                  type="button"
                  onClick={onAskAboutWhatIf}
                  disabled={overlayPreview.loading}
                  className="inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  <span className="hidden sm:inline">{t.board.askCaissa}</span>
                  <span className="sm:hidden">{lang === 'es' ? 'Preguntar' : 'Ask'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onExitOverlay}
                className="inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-xs font-semibold transition hover:opacity-80"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <RotateCcw className="h-3 w-3" />
                {t.board.backToGame}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-[2px]"
                style={{
                  backgroundColor: orientation === 'white' ? '#1c1917' : '#ffffff',
                  border: '1px solid var(--border-strong)',
                }}
              />
              <span className="truncate font-semibold tracking-tight">{topPlayer.name}</span>
              {topPlayer.rating && (
                <span className="font-mono-num text-xs" style={{ color: 'var(--text-muted)' }}>
                  {topPlayer.rating}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {topClock && (
                <span
                  className="font-mono-num inline-flex items-center gap-1 px-1.5 py-0.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: topClockLow ? 'var(--status-warn)' : 'var(--text)',
                    border: topClockLow ? '1px solid var(--status-warn)' : '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Clock className="h-3 w-3" />
                  {topClock}
                </span>
              )}
              {topAcc !== null && (
                <span
                  className="font-mono-num shrink-0 text-xs font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {topAcc.toFixed(1)}%
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Docked EvalBar + Chessboard */}
      <div
        className="flex overflow-hidden shadow-lg shadow-black/10"
        style={{
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        <EvalBar
          score={drillView?.status === 'solving' ? null : displayScore}
          orientation={orientation}
          lang={lang}
        />

        <div className="relative aspect-square w-full">
          <div ref={boardContainerRef} className="h-full w-full" />
          <BoardAnnotationsOverlay
            shapes={autoShapes}
            orientation={orientation}
            highlightStyle={highlightStyle}
            hoverAnnotation={drillView?.status === 'solving' ? null : hoverAnnotation}
          />

          {qualityId && badgeCoords && (
            <div
              className="pointer-events-none absolute z-20 will-change-transform transition-[left,top,transform] duration-150"
              style={{
                left: badgeCoords.isRightEdge
                  ? 'calc(100% - 3px)'
                  : `calc(${badgeCoords.leftPct}% - 2px)`,
                top: badgeCoords.isTopEdge ? '3px' : `calc(${badgeCoords.topPct}% + 2px)`,
                transform: `translate3d(${badgeCoords.isRightEdge ? '-100%' : '-50%'}, ${badgeCoords.isTopEdge ? '0%' : '-25%'}, 0)`,
              }}
            >
              <MoveQualityBadge
                quality={qualityId}
                size="board"
                label={t.qualities[qualityId].label}
                ringColor="var(--bg)"
              />
            </div>
          )}

          {pendingPromotion && onChoosePromotion && (
            <div
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
              onClick={onCancelPromotion}
            >
              <div
                role="dialog"
                aria-label={lang === 'es' ? 'Elegir coronación' : 'Choose promotion piece'}
                className="flex items-center gap-2 p-2.5 shadow-2xl"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-lg)',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {(
                  [
                    { id: 'q' as const, glyph: pendingPromotion.color === 'w' ? '♕' : '♛', name: lang === 'es' ? 'Dama' : 'Queen' },
                    { id: 'r' as const, glyph: pendingPromotion.color === 'w' ? '♖' : '♜', name: lang === 'es' ? 'Torre' : 'Rook' },
                    { id: 'b' as const, glyph: pendingPromotion.color === 'w' ? '♗' : '♝', name: lang === 'es' ? 'Alfil' : 'Bishop' },
                    { id: 'n' as const, glyph: pendingPromotion.color === 'w' ? '♘' : '♞', name: lang === 'es' ? 'Caballo' : 'Knight' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    autoFocus={p.id === 'q'}
                    onClick={() => onChoosePromotion(p.id)}
                    aria-label={p.name}
                    title={p.name}
                    className="flex h-12 w-12 cursor-pointer flex-col items-center justify-center text-2xl transition hover:scale-105"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <span>{p.glyph}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile-only active Coach step caption strip directly beneath the board so users can step 1→2→3 without bouncing up and down */}
      {overlayPreview?.mode === 'coach' && overlayPreview.caption && (
        <div
          className="px-3 py-2 text-xs leading-relaxed lg:hidden"
          style={{
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            borderLeft: '3px solid var(--highlight)',
            borderRadius: 'var(--radius)',
            color: 'var(--text)',
          }}
        >
          {overlayPreview.caption}
        </div>
      )}

      {/* Bottom strip & transport bar (hidden during Drill so you can't accidentally abort) */}
      {drillView ? (
        <div
          className="flex items-center justify-between gap-2 pt-2"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          <button
            type="button"
            onClick={drillView.onExit}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition hover:opacity-80"
            style={{
              backgroundColor: 'var(--surface-2)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.notebook.drillExitBtn}
          </button>
          <button
            onClick={onFlipBoard}
            className="inline-flex h-9 w-9 items-center justify-center transition hover:opacity-75"
            style={{
              backgroundColor: 'var(--surface-2)',
              color: 'var(--text)',
              borderRadius: 'var(--radius)',
            }}
            title={t.board.flipBoard}
            aria-label={t.board.flipBoard}
          >
            <FlipVertical2 className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 px-0.5 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{
                  backgroundColor: orientation === 'white' ? '#ffffff' : '#1c1917',
                  border: '1px solid var(--border-strong)',
                }}
              />
              <span className="truncate font-semibold tracking-tight">{bottomPlayer.name}</span>
              {bottomPlayer.rating && (
                <span className="font-mono-num shrink-0 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {bottomPlayer.rating}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {bottomClock && (
                <span
                  className="font-mono-num inline-flex items-center gap-1 px-1.5 py-0.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: bottomClockLow ? 'var(--status-warn)' : 'var(--text)',
                    border: bottomClockLow
                      ? '1px solid var(--status-warn)'
                      : '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Clock className="h-3 w-3" />
                  {bottomClock}
                </span>
              )}
              {bottomAcc !== null && (
                <span className="font-mono-num text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  {bottomAcc.toFixed(1)}%
                </span>
              )}
            </div>
          </div>

          <div
            className="flex items-center justify-between gap-1.5 pt-2 sm:gap-2"
            style={{ borderTop: '1px solid var(--border)' }}
          >
            <div className="flex items-center gap-0.5 sm:gap-1">
              <button
                onClick={() => onGoToPly(0)}
                disabled={currentPly === 0 && !overlayPreview}
                className="inline-flex h-9 w-8 items-center justify-center rounded transition hover:opacity-75 disabled:opacity-35 sm:w-9"
                title={t.board.firstMove}
                aria-label={t.board.firstMove}
              >
                <ChevronFirst className="h-4 w-4" />
              </button>
              <button
                onClick={() => onGoToPly(Math.max(0, currentPly - 1))}
                disabled={currentPly === 0 && !overlayPreview}
                className="inline-flex h-9 w-8 items-center justify-center rounded transition hover:opacity-75 disabled:opacity-35 sm:w-9"
                title={t.board.prevMove}
                aria-label={t.board.prevMove}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span
                className="font-mono-num min-w-[42px] text-center text-xs font-medium sm:min-w-[56px] sm:text-sm"
                style={{ color: 'var(--text-muted)' }}
              >
                {currentPly}/{game.moves.length}
              </span>
              <button
                onClick={() => onGoToPly(Math.min(game.moves.length, currentPly + 1))}
                disabled={currentPly >= game.moves.length && !overlayPreview}
                className="inline-flex h-9 w-8 items-center justify-center rounded transition hover:opacity-75 disabled:opacity-35 sm:w-9"
                title={t.board.nextMove}
                aria-label={t.board.nextMove}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => onGoToPly(game.moves.length)}
                disabled={currentPly >= game.moves.length && !overlayPreview}
                className="inline-flex h-9 w-8 items-center justify-center rounded transition hover:opacity-75 disabled:opacity-35 sm:w-9"
                title={t.board.lastMove}
                aria-label={t.board.lastMove}
              >
                <ChevronLast className="h-4 w-4" />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                onClick={onNextKeyMoment}
                className="inline-flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition hover:opacity-80 sm:px-3"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius)',
                }}
                title={t.board.keyMomentTitle}
              >
                <Target className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">{lang === 'es' ? 'Clave' : 'Key'}</span>
                <span className="hidden sm:inline">{t.board.keyMoment}</span>
              </button>
              <button
                onClick={onFlipBoard}
                className="inline-flex h-9 w-9 items-center justify-center transition hover:opacity-75"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius)',
                }}
                title={t.board.flipBoard}
                aria-label={t.board.flipBoard}
              >
                <FlipVertical2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
});
