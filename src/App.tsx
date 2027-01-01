import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import {
  BookMarked,
  ChevronDown,
  Cpu,
  ExternalLink,
  FolderOpen,
  KeyRound,
  LayoutGrid,
  Loader2,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import type {
  AIConfig,
  AnalyzedMove,
  ChatMessage,
  EngineLine,
  GameData,
  Score,
} from './types/chess';
import { computeSideAccuracy, formatScore, scoreToSideWinProb } from './engine/classification';
import { formatSan } from './engine/notation';
import { fetchLatestGameForUser, type LatestGameResult } from './engine/latestGame';
import { parseFenToGameData, parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from './engine/lichess';
import {
  analyzeFullGameWithStockfish,
  enrichMoveForCoach,
  type FullAnalysisProgress,
} from './engine/gameAnalyzer';
import { getCachedEngineLines, setCachedEngineLines } from './engine/evalCache';
import {
  clearMaia3Cache,
  getMaia3Status,
  isMaia3CachedLocally,
  predictMaia3Position,
  subscribeMaia3Status,
  type Maia3Status,
} from './engine/maia3';
import {
  adjustEloForMaia3,
  evaluateHumanFindability,
  type HumanLensAssessment,
  type MaiaPrediction,
} from './engine/maia3Codec';
import {
  countPiecesOnBoard,
  fetchSyzygyTablebase,
  type SyzygyResult,
} from './engine/syzygy';
import { formatPvWithNumbers, getStockfishEngine } from './engine/stockfish';
import {
  buildExplanationCacheKey,
  buildStandaloneCoachPrompt,
  coachFollowUpStructured,
  compareCandidateMovesStructured,
  explainMoveStructured,
  generateGameReport,
  validateAIConfig,
  type WhatIfContext,
} from './ai/aiCoach';
import { computeGameSummary } from './engine/gameSummary';
import {
  annotationsToDrawShapes,
  resolveStepSequence,
  type BoardAnnotationArrow,
  type BoardAnnotationSquare,
  type CoachStep,
  type ResolvedStepFrame,
  type StructuredCoachResponse,
  type VerifiedLineBundle,
} from './ai/coachSchema';
import { resolveHoveredNotation, type HoverBoardAnnotation } from './ai/notationHover';
import {
  applyLanguageToDocument,
  loadSavedLanguage,
  saveLanguage,
  TRANSLATIONS,
  type Language,
} from './config/i18n';
import {
  getCachedExplanation,
  loadAIConfig,
  loadLastGameState,
  saveAIConfig,
  saveLastGameState,
  setCachedExplanation,
} from './config/storage';
import {
  applyThemeToDocument,
  loadSavedTheme,
  saveTheme,
  THEMES,
  type ThemeId,
} from './config/themes';
import {
  applyReadingPrefsToDocument,
  loadAnalysisPrefs,
  saveAnalysisPrefs,
  type AnalysisPreferences,
} from './config/preferences';
import {
  evaluateAutoWatchPoll,
  isSameWatchedAccount,
  loadWatchBaseline,
  loadWatchProfile,
  saveWatchBaseline,
  saveWatchProfile,
  type WatchBaseline,
  type WatchProfile,
} from './config/watchProfile';
import { playChessSound, setChessSoundPack, setChessSoundVolume } from './config/sounds';
import { LatestGamePopover } from './components/header/LatestGamePopover';
import {
  ChessBoardPanel,
  type BoardDrillView,
  type BoardOverlayPreview,
  type PendingPromotion,
} from './components/board/ChessBoardPanel';
import { ReviewPanel } from './components/review/ReviewPanel';
import { DrillPanel } from './components/review/DrillPanel';
import { SettingsPopover } from './components/modals/SettingsPopover';
import { ImportModal } from './components/modals/ImportModal';
import { AISettingsModal } from './components/modals/AISettingsModal';
import { NotebookView, type NotebookSubTab } from './components/notebook/NotebookView';
import type { MistakeEntry, NotebookSnapshot } from './notebook/types';
import {
  buildMistakeEntryFromMove,
  buildPlayerPatternMemory,
  deleteMistakeEntry,
  isMistakeDueForReview,
  loadNotebook,
  makeMistakeId,
  recordMistakePractice,
  saveMistakeEntries,
} from './notebook/notebookStore';
import { buildNoHintDrillQueue, getDrillPlayerMoveTarget } from './notebook/noHintDrills';

interface WhatIfStep {
  san: string;
  uci: string;
  from: string;
  to: string;
  fenAfter: string;
}

interface ExplorationState {
  mode: 'whatif' | 'pv' | 'coach';
  baseFen: string;
  fenAfter: string;
  label: string;
  from: string;
  to: string;
  initialScore: Score | null;
  /** Multi-move variation history when mode === 'whatif' */
  whatIfMoves?: WhatIfStep[];
  whatIfCursor?: number;
}

interface DrillSessionState {
  queue: MistakeEntry[];
  index: number;
  noHintMode: boolean;
  /** Current ply offset inside entry.bestLineUci (0, 2, 4...) for 2-3 move tactical puzzles */
  pvPlyIndex: number;
  /** Total player moves expected for this entry (1..3) */
  playerMoveTarget: number;
  status: 'solving' | 'solved' | 'revealed';
  checking: boolean;
  feedback: string | null;
  hintVisible: boolean;
  displayFen: string;
  lastFrom: string | null;
  lastTo: string | null;
  resetNonce: number;
}

interface ActiveWalkthroughState {
  keyPrefix: string;
  steps: CoachStep[];
  index: number;
  bundle: VerifiedLineBundle;
  frames: ResolvedStepFrame[];
  frameIndex: number;
  finalShapes: DrawShape[];
  score: Score;
  baseFen: string;
}

const EMPTY_ENGINE_LINES: EngineLine[] = [];

function moveAnalysisFingerprint(move: AnalyzedMove | null, maia3Enabled = false): string {
  if (!move) return '';
  const evalTag = move.evalAfter
    ? `${move.evalAfter.type}${move.evalAfter.value}`
    : 'none';
  return `${evalTag}:${move.bestMoveUci ?? ''}:m${maia3Enabled ? '1' : '0'}`;
}

function readInitialUrlViewState(): {
  workspace: 'review' | 'notebook';
  subTab: NotebookSubTab;
  tag: string | null;
} {
  if (typeof window === 'undefined') {
    return { workspace: 'review', subTab: 'saved', tag: null };
  }
  const params = new URLSearchParams(window.location.search);
  const workspace = params.get('view') === 'notebook' ? 'notebook' : 'review';
  const subTab: NotebookSubTab = params.get('tab') === 'scanner' ? 'scanner' : 'saved';
  const rawTag = params.get('tag')?.trim() || null;
  return { workspace, subTab, tag: rawTag };
}

export function App() {
  const [lang, setLang] = useState<Language>(() => {
    const initial = loadSavedLanguage();
    applyLanguageToDocument(initial);
    return initial;
  });
  const t = TRANSLATIONS[lang];

  const [theme, setTheme] = useState<ThemeId>(() => {
    const initialTheme = loadSavedTheme();
    applyThemeToDocument(initialTheme);
    return initialTheme;
  });

  const [prefs, setPrefs] = useState<AnalysisPreferences>(() => {
    const initialPrefs = loadAnalysisPrefs();
    applyReadingPrefsToDocument(initialPrefs);
    setChessSoundPack(initialPrefs.soundPack);
    setChessSoundVolume(initialPrefs.soundVolume);
    return initialPrefs;
  });

  const initialSavedGame = useMemo(() => loadLastGameState(), []);
  const [game, setGame] = useState<GameData>(
    () => initialSavedGame?.game ?? parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample')
  );
  const [currentPly, setCurrentPly] = useState<number>(
    () => initialSavedGame?.currentPly ?? 14
  );
  const [orientation, setOrientation] = useState<'white' | 'black'>(
    () => initialSavedGame?.orientation ?? 'white'
  );
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [gameReportById, setGameReportById] = useState<Record<string, string>>({});
  const [gameReportLoading, setGameReportLoading] = useState(false);
  const gameReportAbortRef = useRef<AbortController | null>(null);

  const [aiConfig, setAiConfig] = useState<AIConfig>(() => {
    const loaded = loadAIConfig();
    return { ...loaded, language: loadSavedLanguage() };
  });
  const initialUrlState = useMemo(() => readInitialUrlViewState(), []);
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState<'review' | 'notebook'>(
    initialUrlState.workspace
  );
  const [notebookSubTab, setNotebookSubTab] = useState<NotebookSubTab>(initialUrlState.subTab);
  const [notebookSelectedTag, setNotebookSelectedTag] = useState<string | null>(
    initialUrlState.tag
  );
  const [popoverOpen, setPopoverOpen] = useState(false);
  const drillReturnWorkspaceRef = useRef<'review' | 'notebook'>('review');

  const [notebook, setNotebook] = useState<NotebookSnapshot>({
    storageMode: 'browser',
    entries: [],
  });
  const [maia3Status, setMaia3Status] = useState<Maia3Status>(() => getMaia3Status());
  const [maiaPredByFen, setMaiaPredByFen] = useState<{
    fen: string;
    elo: number;
    prediction: MaiaPrediction;
  } | null>(null);
  const maiaPredRef = useRef(maiaPredByFen);
  maiaPredRef.current = maiaPredByFen;
  const maiaAbortRef = useRef<AbortController | null>(null);
  const [syzygyByFen, setSyzygyByFen] = useState<{ fen: string; result: SyzygyResult } | null>(null);
  const syzygyAbortRef = useRef<AbortController | null>(null);
  const drillReplyTimerRef = useRef<number | null>(null);
  const shortcutHandlersRef = useRef<{
    explain: () => void;
    nextKey: () => void;
    prevKey: () => void;
    drillNext: () => void;
  }>({
    explain: () => {},
    nextKey: () => {},
    prevKey: () => {},
    drillNext: () => {},
  });
  const [isSavingMistake, setIsSavingMistake] = useState(false);
  const [isPreparingRetry, setIsPreparingRetry] = useState(false);
  const [isImportingMistakes, setIsImportingMistakes] = useState(false);
  const [importMistakeNotice, setImportMistakeNotice] = useState<string | null>(null);
  const [drillSession, setDrillSession] = useState<DrillSessionState | null>(null);
  const drillReturnOrientationRef = useRef<'white' | 'black' | null>(null);

  const [fullAnalysisProgress, setFullAnalysisProgress] =
    useState<FullAnalysisProgress | null>(null);
  const fullAnalysisAbortRef = useRef<AbortController | null>(null);

  const [watchProfile, setWatchProfile] = useState<WatchProfile>(() => loadWatchProfile());
  const [latestLoading, setLatestLoading] = useState(false);
  const [latestError, setLatestError] = useState<string | null>(null);
  const [latestNotice, setLatestNotice] = useState<string | null>(null);
  const [pendingAutoGame, setPendingAutoGame] = useState<LatestGameResult | null>(null);
  const latestFetchAbortRef = useRef<AbortController | null>(null);
  const watchBaselineRef = useRef<WatchBaseline | null>(loadWatchBaseline());
  const currentGameMetaRef = useRef<{ id: string; source: GameData['source'] }>({
    id: game.id,
    source: game.source,
  });
  const isIdleForAutoLoadRef = useRef<boolean>(true);

  // Live Stockfish lines tagged with the EXACT FEN they belong to (prevents stale arrows)
  const [liveAnalysis, setLiveAnalysis] = useState<{
    fen: string;
    lines: EngineLine[];
  }>({ fen: '', lines: [] });
  const [isEngineThinking, setIsEngineThinking] = useState(false);
  const [hoveredPvUci, setHoveredPvUci] = useState<string | null>(null);
  const [hoveredNotation, setHoveredNotation] = useState<{
    kind: 'move' | 'square';
    text: string;
  } | null>(null);
  const liveEngineAbortRef = useRef<AbortController | null>(null);

  const [exploration, setExploration] = useState<ExplorationState | null>(null);

  const [chatsByKey, setChatsByKey] = useState<Record<string, ChatMessage[]>>({});
  const [coachStatus, setCoachStatus] = useState<'idle' | 'stockfish' | 'streaming' | 'tool'>('idle');
  const [coachToolLabel, setCoachToolLabel] = useState<string | null>(null);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [coachShapes, setCoachShapes] = useState<DrawShape[]>([]);
  const [activeStepKey, setActiveStepKey] = useState<string | null>(null);
  const [activeWalkthrough, setActiveWalkthrough] = useState<ActiveWalkthroughState | null>(null);
  const walkthroughTimersRef = useRef<number[]>([]);
  const displayFenRef = useRef<string>('');
  const coachAbortRef = useRef<AbortController | null>(null);
  const drillAbortRef = useRef<AbortController | null>(null);
  const notebookRef = useRef<NotebookSnapshot>(notebook);
  notebookRef.current = notebook;
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);
  const boardSectionRef = useRef<HTMLElement | null>(null);

  const scrollBoardIntoViewOnMobile = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return;
    const el = boardSectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Only scroll if the board is meaningfully scrolled off the top or bottom of the viewport
    if (rect.top < 96 || rect.bottom < 180) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const clearWalkthroughTimers = useCallback(() => {
    for (const id of walkthroughTimersRef.current) {
      window.clearTimeout(id);
    }
    walkthroughTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearWalkthroughTimers();
      drillAbortRef.current?.abort();
      latestFetchAbortRef.current?.abort();
      syzygyAbortRef.current?.abort();
      if (drillReplyTimerRef.current !== null) {
        window.clearTimeout(drillReplyTimerRef.current);
      }
    };
  }, [clearWalkthroughTimers]);

  useEffect(() => {
    applyThemeToDocument(theme);
    saveTheme(theme);
  }, [theme]);

  // Persist active workspace tab, notebook sub-tab, and tag filter in URL query params (U36)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (activeWorkspace === 'notebook') {
      url.searchParams.set('view', 'notebook');
      if (notebookSubTab === 'scanner') url.searchParams.set('tab', 'scanner');
      else url.searchParams.delete('tab');
      if (notebookSubTab === 'saved' && notebookSelectedTag) {
        url.searchParams.set('tag', notebookSelectedTag);
      } else {
        url.searchParams.delete('tag');
      }
    } else {
      url.searchParams.delete('view');
      url.searchParams.delete('tab');
      url.searchParams.delete('tag');
    }
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [activeWorkspace, notebookSubTab, notebookSelectedTag]);

  useEffect(() => {
    void loadNotebook().then(setNotebook);
    const unsub = subscribeMaia3Status(setMaia3Status);
    void isMaia3CachedLocally();
    return unsub;
  }, []);

  // Persist current game, ply & orientation cleanly so reloads never lose analysis
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveLastGameState({ game, currentPly, orientation });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [game, currentPly, orientation]);

  const handlePrefsChange = useCallback((next: AnalysisPreferences) => {
    setPrefs(next);
    applyReadingPrefsToDocument(next);
    setChessSoundPack(next.soundPack);
    setChessSoundVolume(next.soundVolume);
    saveAnalysisPrefs(next);
  }, []);

  const handleLanguageChange = useCallback((nextLang: Language) => {
    setLang(nextLang);
    applyLanguageToDocument(nextLang);
    saveLanguage(nextLang);
    setAiConfig((prev) => {
      const updated = { ...prev, language: nextLang };
      saveAIConfig(updated);
      return updated;
    });
  }, []);

  const currentMove: AnalyzedMove | null =
    currentPly > 0 ? game.moves[currentPly - 1] ?? null : null;

  const gamePlatform: 'lichess' | 'chesscom' | 'other' =
    game.source === 'lichess'
      ? 'lichess'
      : game.url?.includes('chess.com') || game.id.startsWith('cc-')
        ? 'chesscom'
        : 'other';

  const effectiveMaiaElo = useMemo(
    () => adjustEloForMaia3(aiConfig.playerElo, gamePlatform),
    [aiConfig.playerElo, gamePlatform]
  );

  // Lazy Maia-3 inference on `currentMove.fenBefore` ONLY when user enabled Maia-3
  useEffect(() => {
    maiaAbortRef.current?.abort();
    if (!prefs.maia3Enabled || !currentMove || drillSession) {
      return;
    }
    if (maiaPredByFen?.fen === currentMove.fenBefore && maiaPredByFen.elo === effectiveMaiaElo) {
      return;
    }
    const controller = new AbortController();
    maiaAbortRef.current = controller;
    const targetFen = currentMove.fenBefore;
    const targetElo = effectiveMaiaElo;

    void predictMaia3Position(targetFen, targetElo, targetElo, controller.signal)
      .then((prediction) => {
        if (!controller.signal.aborted) {
          setMaiaPredByFen({ fen: targetFen, elo: targetElo, prediction });
        }
      })
      .catch(() => {
        // Error state already surfaced cleanly via subscribeMaia3Status
      });

    return () => {
      controller.abort();
    };
  }, [prefs.maia3Enabled, currentMove?.fenBefore, effectiveMaiaElo, drillSession]);

  const buildHumanLensForMove = useCallback(
    (
      move: AnalyzedMove | null,
      latestMaia: typeof maiaPredByFen = maiaPredRef.current
    ): HumanLensAssessment | null => {
      if (!move) return null;
      const maiaPrediction =
        prefs.maia3Enabled &&
        latestMaia &&
        latestMaia.fen === move.fenBefore &&
        latestMaia.elo === effectiveMaiaElo
          ? latestMaia.prediction
          : null;

      if (!move.bestMoveUci && move.topLinesBefore.length === 0 && !maiaPrediction) {
        return null;
      }
      return evaluateHumanFindability({
        fenBefore: move.fenBefore,
        moverSide: move.color,
        playedUci: move.uci,
        bestMoveUci: move.bestMoveUci,
        bestMoveSan: move.bestMoveSan,
        topLinesBefore: move.topLinesBefore,
        targetElo: aiConfig.playerElo,
        platform: gamePlatform,
        maiaPrediction,
      });
    },
    [prefs.maia3Enabled, effectiveMaiaElo, aiConfig.playerElo, gamePlatform]
  );

  const currentHumanLens = useMemo<HumanLensAssessment | null>(
    () => buildHumanLensForMove(currentMove, maiaPredByFen),
    [buildHumanLensForMove, currentMove, maiaPredByFen]
  );

  const displayFen = drillSession
    ? drillSession.displayFen
    : exploration
      ? exploration.fenAfter
      : currentMove
        ? currentMove.fenAfter
        : game.initialFen;
  displayFenRef.current = displayFen;

  const hoverAnnotation = useMemo<HoverBoardAnnotation | null>(() => {
    if (!hoveredNotation || drillSession?.status === 'solving') return null;
    return resolveHoveredNotation(hoveredNotation.kind, hoveredNotation.text, displayFen);
  }, [hoveredNotation, displayFen, drillSession?.status]);

  // Clear ephemeral notation hover whenever the visible board position changes
  useEffect(() => {
    setHoveredNotation(null);
  }, [displayFen]);

  // Lazy 7-piece Syzygy tablebase query (fires ONLY when <= 7 pieces remain on board)
  useEffect(() => {
    syzygyAbortRef.current?.abort();
    if (drillSession?.status === 'solving' || countPiecesOnBoard(displayFen) > 7) {
      return;
    }
    if (syzygyByFen?.fen === displayFen) return;
    const controller = new AbortController();
    syzygyAbortRef.current = controller;
    const targetFen = displayFen;
    void fetchSyzygyTablebase(targetFen, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted && result) {
          setSyzygyByFen({ fen: targetFen, result });
        }
      })
      .catch(() => {
        // Silent fallback when offline or rate-limited
      });
    return () => controller.abort();
  }, [displayFen, drillSession?.status, syzygyByFen?.fen]);

  const currentSyzygy = syzygyByFen?.fen === displayFen ? syzygyByFen.result : null;

  // Only expose live lines that strictly match `displayFen`
  const syncedLiveLines = useMemo<EngineLine[]>(
    () => (liveAnalysis.fen === displayFen ? liveAnalysis.lines : []),
    [liveAnalysis, displayFen]
  );

  const displayScore: Score | null =
    syncedLiveLines[0]?.score ??
    (exploration
      ? exploration.initialScore
      : currentMove
        ? currentMove.evalAfter
        : { type: 'cp', value: 20 });

  const chatKey = `${game.id}:${currentPly}:${prefs.coachMode}`;

  const currentMessages = useMemo<ChatMessage[]>(() => {
    if (chatsByKey[chatKey]) return chatsByKey[chatKey];
    if (!currentMove) return [];
    const cacheKey = buildExplanationCacheKey(
      game.id,
      currentMove.ply,
      aiConfig,
      moveAnalysisFingerprint(currentMove, prefs.maia3Enabled),
      prefs.coachMode
    );
    const cached = getCachedExplanation(cacheKey);
    if (cached) {
      let structured: StructuredCoachResponse | undefined;
      let lineBundle: VerifiedLineBundle | undefined;
      let content = cached;
      try {
        const parsed = JSON.parse(cached) as {
          __caissa_v2?: boolean;
          rawText?: string;
          structured?: StructuredCoachResponse;
          lineBundle?: VerifiedLineBundle;
        };
        if (parsed && parsed.__caissa_v2) {
          content = parsed.rawText ?? '';
          structured = parsed.structured;
          lineBundle = parsed.lineBundle;
        }
      } catch {
        // Legacy plain-text cached entry
      }
      return [
        {
          id: `cached-${cacheKey}`,
          role: 'assistant',
          kind: 'explain',
          content,
          structured,
          lineBundle,
          createdAt: 0,
        },
      ];
    }
    return [];
  }, [chatsByKey, chatKey, currentMove, game.id, aiConfig, prefs.maia3Enabled, prefs.coachMode]);

  const whiteAccuracy = useMemo(() => computeSideAccuracy(game.moves, 'w'), [game.moves]);
  const blackAccuracy = useMemo(() => computeSideAccuracy(game.moves, 'b'), [game.moves]);
  const hasUnanalyzedMoves = useMemo(
    () => game.moves.some((m) => m.evalAfter === null),
    [game.moves]
  );

  const dueMistakeCount = useMemo(
    () => notebook.entries.filter((e) => isMistakeDueForReview(e)).length,
    [notebook.entries]
  );

  const isCurrentMoveSaved = useMemo(() => {
    if (!currentMove) return false;
    const id = makeMistakeId(game.id, currentMove.ply);
    return notebook.entries.some((e) => e.id === id);
  }, [currentMove, game.id, notebook.entries]);

  const stopCoachStream = useCallback(() => {
    coachAbortRef.current?.abort();
    coachAbortRef.current = null;
    setCoachStatus('idle');
    setCoachToolLabel(null);
    setStreamingMessageId(null);
  }, []);

  const clearCoachOverlay = useCallback(() => {
    clearWalkthroughTimers();
    setCoachShapes([]);
    setActiveStepKey(null);
    setActiveWalkthrough(null);
    setExploration((prev) => (prev?.mode === 'coach' ? null : prev));
  }, [clearWalkthroughTimers]);

  const handleGoToPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(game.moves.length, ply));
      if (prefs.soundEnabled && clamped !== currentPly && clamped > 0) {
        const targetMove = game.moves[clamped - 1];
        if (targetMove) {
          if (targetMove.san.includes('+') || targetMove.san.includes('#')) {
            playChessSound('check');
          } else if (targetMove.san.startsWith('O-O')) {
            playChessSound('castle');
          } else if (targetMove.san.includes('x')) {
            playChessSound('capture');
          } else {
            playChessSound('move');
          }
        }
      }
      clearWalkthroughTimers();
      setExploration(null);
      setDrillSession(null);
      setHoveredPvUci(null);
      setCoachShapes([]);
      setActiveStepKey(null);
      setActiveWalkthrough(null);
      stopCoachStream();
      setCoachError(null);
      setCurrentPly(clamped);
    },
    [game.moves, currentPly, prefs.soundEnabled, stopCoachStream, clearWalkthroughTimers]
  );

  const jumpToWalkthroughFrame = useCallback(
    (wt: ActiveWalkthroughState, targetFrameIdx: number) => {
      clearWalkthroughTimers();
      const frame = wt.frames[targetFrameIdx];
      if (!frame) return;
      if (prefs.soundEnabled) playChessSound(frame.sound);
      const isFinal = targetFrameIdx === wt.frames.length - 1;
      setActiveWalkthrough({ ...wt, frameIndex: targetFrameIdx });
      setCoachShapes(isFinal ? wt.finalShapes : []);
      setExploration({
        mode: 'coach',
        baseFen: wt.baseFen,
        fenAfter: frame.fen,
        label: wt.frames.map((f) => f.label).join(' '),
        from: frame.from,
        to: frame.to,
        initialScore: wt.score,
      });
    },
    [clearWalkthroughTimers, prefs.soundEnabled]
  );

  const applyWalkthroughStep = useCallback(
    (
      keyPrefix: string,
      steps: CoachStep[],
      index: number,
      bundle: VerifiedLineBundle,
      forceFromPreStep = false
    ) => {
      const step = steps[index];
      if (!step) return;
      const seq = resolveStepSequence(step, bundle);
      if (!seq || seq.frames.length === 0) return;

      clearWalkthroughTimers();
      setHoveredPvUci(null);
      setActiveStepKey(`${keyPrefix}:${index}`);

      const baseFen = bundle[step.lineId]?.startFen ?? currentMove?.fenAfter ?? game.initialFen;
      const baseWt: ActiveWalkthroughState = {
        keyPrefix,
        steps,
        index,
        bundle,
        frames: seq.frames,
        frameIndex: 0,
        finalShapes: seq.shapes,
        score: seq.score,
        baseFen,
      };

      const renderFrame = (frameIdx: number) => {
        const frame = seq.frames[frameIdx];
        if (!frame) return;
        if (prefs.soundEnabled) playChessSound(frame.sound);
        const isFinal = frameIdx === seq.frames.length - 1;
        setActiveWalkthrough({ ...baseWt, frameIndex: frameIdx });
        setCoachShapes(isFinal ? seq.shapes : []);
        setExploration({
          mode: 'coach',
          baseFen,
          fenAfter: frame.fen,
          label: seq.movesLabel,
          from: frame.from,
          to: frame.to,
          initialScore: seq.score,
        });
      };

      // Single-ply step or reduceMotion: jump straight to final move + arrows
      if (seq.frames.length === 1 || prefs.reduceMotion) {
        renderFrame(seq.frames.length - 1);
        return;
      }

      // Multi-ply step: smoothly animate each move one-by-one (~480ms per ply)
      const STEP_INTERVAL_MS = 480;
      const alreadyAtPreStep = !forceFromPreStep && displayFenRef.current === seq.preStepFen;
      let startOffsetMs = 0;

      if (!alreadyAtPreStep) {
        // Place board cleanly at preStepFen for a brief beat before sliding move #1
        setActiveWalkthrough({ ...baseWt, frameIndex: -1 });
        setCoachShapes([]);
        setExploration({
          mode: 'coach',
          baseFen,
          fenAfter: seq.preStepFen,
          label: seq.movesLabel,
          from: '',
          to: '',
          initialScore: seq.score,
        });
        startOffsetMs = 200;
      } else {
        renderFrame(0);
      }

      const firstScheduledIdx = alreadyAtPreStep ? 1 : 0;
      for (let i = firstScheduledIdx; i < seq.frames.length; i++) {
        const delay =
          startOffsetMs +
          (i - firstScheduledIdx + (alreadyAtPreStep ? 1 : 0)) * STEP_INTERVAL_MS;
        const timerId = window.setTimeout(() => {
          renderFrame(i);
        }, delay);
        walkthroughTimersRef.current.push(timerId);
      }
    },
    [
      clearWalkthroughTimers,
      prefs.soundEnabled,
      prefs.reduceMotion,
      currentMove?.fenAfter,
      game.initialFen,
    ]
  );

  // Keyboard navigation (supports Coach walkthrough, multi-move What-If, Drill, and Promotion Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (pendingPromotion) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPendingPromotion(null);
        }
        return;
      }
      if (importOpen || settingsOpen || activeWorkspace === 'notebook' || popoverOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          (typeof target.closest === 'function' && target.closest('[role="dialog"], [role="menu"]')))
      ) {
        return;
      }
      if (drillSession) {
        if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          setOrientation((o) => (o === 'white' ? 'black' : 'white'));
          return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && drillSession.status !== 'solving') {
          e.preventDefault();
          shortcutHandlersRef.current.drillNext();
        }
        return;
      }
      if (activeWalkthrough) {
        if (e.key === 'Escape') {
          e.preventDefault();
          clearCoachOverlay();
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (activeWalkthrough.index > 0) {
            applyWalkthroughStep(
              activeWalkthrough.keyPrefix,
              activeWalkthrough.steps,
              activeWalkthrough.index - 1,
              activeWalkthrough.bundle
            );
          }
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (activeWalkthrough.index + 1 < activeWalkthrough.steps.length) {
            applyWalkthroughStep(
              activeWalkthrough.keyPrefix,
              activeWalkthrough.steps,
              activeWalkthrough.index + 1,
              activeWalkthrough.bundle
            );
          }
          return;
        }
      }
      if (exploration) {
        if (e.key === 'Escape') {
          e.preventDefault();
          clearWalkthroughTimers();
          setExploration(null);
          setHoveredPvUci(null);
          setCoachShapes([]);
          setActiveStepKey(null);
          setActiveWalkthrough(null);
          return;
        }
        if (exploration.mode === 'whatif' && exploration.whatIfMoves && exploration.whatIfMoves.length > 0) {
          const cur = exploration.whatIfCursor ?? exploration.whatIfMoves.length - 1;
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            if (cur > 0) {
              const step = exploration.whatIfMoves[cur - 1];
              setExploration({
                ...exploration,
                fenAfter: step.fenAfter,
                from: step.from,
                to: step.to,
                label: exploration.whatIfMoves
                  .slice(0, cur)
                  .map((s) => s.san)
                  .join(' '),
                whatIfCursor: cur - 1,
              });
            }
            return;
          }
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            if (cur + 1 < exploration.whatIfMoves.length) {
              const step = exploration.whatIfMoves[cur + 1];
              setExploration({
                ...exploration,
                fenAfter: step.fenAfter,
                from: step.from,
                to: step.to,
                label: exploration.whatIfMoves
                  .slice(0, cur + 2)
                  .map((s) => s.san)
                  .join(' '),
                whatIfCursor: cur + 1,
              });
            }
            return;
          }
        }
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoToPly(currentPly - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleGoToPly(currentPly + 1);
      } else if (e.key === 'Home' || e.key === 'ArrowUp') {
        e.preventDefault();
        handleGoToPly(0);
      } else if (e.key === 'End' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleGoToPly(game.moves.length);
      } else if (e.key === 'f' || e.key === 'F') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        shortcutHandlersRef.current.explain();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (e.shiftKey) shortcutHandlersRef.current.prevKey();
        else shortcutHandlersRef.current.nextKey();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentPly,
    game.moves.length,
    handleGoToPly,
    pendingPromotion,
    importOpen,
    settingsOpen,
    activeWorkspace,
    popoverOpen,
    drillSession,
    activeWalkthrough,
    exploration,
    clearCoachOverlay,
    clearWalkthroughTimers,
    applyWalkthroughStep,
  ]);

  // Lichess-style live Stockfish analysis on the EXACT `displayFen` currently on the board.
  // Debounced slightly (140ms) so fast move scrubbing stays silky-smooth at 60fps.
  useEffect(() => {
    liveEngineAbortRef.current?.abort();
    setHoveredPvUci(null);

    if (!prefs.engineEnabled || fullAnalysisProgress !== null || drillSession?.status === 'solving') {
      setIsEngineThinking(false);
      if (!prefs.engineEnabled || drillSession?.status === 'solving') {
        setLiveAnalysis({ fen: '', lines: [] });
      }
      return;
    }

    const controller = new AbortController();
    liveEngineAbortRef.current = controller;
    setIsEngineThinking(true);

    const requiredMultiPv = Math.max(prefs.multiPv, prefs.arrowCount, 1);
    let startTimer = 0;

    void getCachedEngineLines(displayFen, prefs.engineDepth, requiredMultiPv).then((cached) => {
      if (controller.signal.aborted) return;
      if (cached && cached.length > 0) {
        setLiveAnalysis({ fen: displayFen, lines: cached });
        setIsEngineThinking(false);
        return;
      }

      startTimer = window.setTimeout(() => {
        if (controller.signal.aborted) return;

        getStockfishEngine()
          .analyzePosition(displayFen, {
            depth: prefs.engineDepth,
            multipv: requiredMultiPv,
            signal: controller.signal,
            onUpdate: (lines) => {
              if (!controller.signal.aborted) {
                setLiveAnalysis({ fen: displayFen, lines });
              }
            },
          })
          .then((lines) => {
            if (controller.signal.aborted) return;
            setLiveAnalysis({ fen: displayFen, lines });
            setIsEngineThinking(false);
            if (lines.length > 0) {
              void setCachedEngineLines(displayFen, prefs.engineDepth, requiredMultiPv, lines);
            }

            // Cache computed refutation / next-move lines only when missing or strictly deeper
            if (!exploration && !drillSession && lines.length > 0) {
              setGame((prev) => {
                if (prev.id !== game.id) return prev;
                const nextMoves = prev.moves.map((m) => {
                  if (
                    m.fenAfter === displayFen &&
                    (!m.refutationLine || lines[0].depth > m.refutationLine.depth)
                  ) {
                    return { ...m, refutationLine: lines[0] };
                  }
                  if (
                    m.fenBefore === displayFen &&
                    (m.topLinesBefore.length === 0 ||
                      lines[0].depth > (m.topLinesBefore[0]?.depth ?? 0))
                  ) {
                    return {
                      ...m,
                      topLinesBefore: lines,
                      bestMoveUci: lines[0].pvUci[0] ?? m.bestMoveUci,
                      bestMoveSan: lines[0].pvSan[0] ?? m.bestMoveSan,
                    };
                  }
                  return m;
                });
                return { ...prev, moves: nextMoves };
              });
            }
          })
          .catch(() => {
            if (!controller.signal.aborted) setIsEngineThinking(false);
          });
      }, 140);
    });

    return () => {
      window.clearTimeout(startTimer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    displayFen,
    prefs.engineEnabled,
    prefs.multiPv,
    prefs.arrowCount,
    prefs.engineDepth,
    fullAnalysisProgress !== null,
    drillSession?.status === 'solving',
  ]);

  const startFullAnalysisForGame = useCallback(
    async (targetGame: GameData) => {
      liveEngineAbortRef.current?.abort();
      fullAnalysisAbortRef.current?.abort();
      const controller = new AbortController();
      fullAnalysisAbortRef.current = controller;
      setFullAnalysisProgress({ completed: 0, total: targetGame.moves.length + 1, currentPly: 0 });

      const mergeAnalyzedMoves = (prevMoves: AnalyzedMove[], incoming: AnalyzedMove[]) =>
        prevMoves.map((existing, idx) => {
          const next = incoming[idx];
          if (!next || next.ply !== existing.ply) return existing;
          const keepExistingTop =
            existing.topLinesBefore.length > 0 &&
            (existing.topLinesBefore[0]?.depth ?? 0) > (next.topLinesBefore[0]?.depth ?? 0);
          const keepExistingRef =
            existing.refutationLine &&
            (!next.refutationLine || existing.refutationLine.depth > next.refutationLine.depth);
          return {
            ...next,
            topLinesBefore: keepExistingTop ? existing.topLinesBefore : next.topLinesBefore,
            bestMoveUci: keepExistingTop ? existing.bestMoveUci : next.bestMoveUci,
            bestMoveSan: keepExistingTop ? existing.bestMoveSan : next.bestMoveSan,
            refutationLine: keepExistingRef ? existing.refutationLine : next.refutationLine,
          };
        });

      try {
        const updatedMoves = await analyzeFullGameWithStockfish(targetGame, {
          depth: Math.min(prefs.engineDepth, 13),
          signal: controller.signal,
          onProgress: (progress, partialMoves) => {
            setFullAnalysisProgress(progress);
            setGame((prev) =>
              prev.id === targetGame.id
                ? { ...prev, moves: mergeAnalyzedMoves(prev.moves, partialMoves) }
                : prev
            );
          },
        });
        if (!controller.signal.aborted) {
          setGame((prev) =>
            prev.id === targetGame.id
              ? { ...prev, moves: mergeAnalyzedMoves(prev.moves, updatedMoves) }
              : prev
          );
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setCoachError(err instanceof Error ? err.message : t.errors.stockfishAnalysisError);
        }
      } finally {
        if (fullAnalysisAbortRef.current === controller) fullAnalysisAbortRef.current = null;
        setFullAnalysisProgress(null);
      }
    },
    [prefs.engineDepth, t.errors.stockfishAnalysisError]
  );

  const handleRunFullAnalysis = async () => {
    if (fullAnalysisProgress) {
      fullAnalysisAbortRef.current?.abort();
      setFullAnalysisProgress(null);
      return;
    }
    await startFullAnalysisForGame(game);
  };

  const handleGameLoaded = (
    newGame: GameData,
    preferredOrientation: 'white' | 'black' = 'white',
    options?: { autoAnalyze?: boolean }
  ) => {
    fullAnalysisAbortRef.current?.abort();
    gameReportAbortRef.current?.abort();
    setGameReportLoading(false);
    setFullAnalysisProgress(null);
    setExploration(null);
    setPendingPromotion(null);
    clearWalkthroughTimers();
    setDrillSession(null);
    setHoveredPvUci(null);
    setCoachShapes([]);
    setActiveStepKey(null);
    setActiveWalkthrough(null);
    stopCoachStream();
    setCoachError(null);
    currentGameMetaRef.current = { id: newGame.id, source: newGame.source };
    setGame(newGame);
    setOrientation(preferredOrientation);
    setCurrentPly(newGame.moves.length > 0 ? 1 : 0);
    setActiveWorkspace('review');

    const shouldAutoAnalyze = options?.autoAnalyze ?? true;
    if (
      shouldAutoAnalyze &&
      newGame.moves.length > 0 &&
      newGame.moves.some((m) => m.evalAfter === null)
    ) {
      void startFullAnalysisForGame(newGame);
    }
  };

  const handleUpdateWatchProfile = useCallback((next: WatchProfile) => {
    setWatchProfile(next);
    saveWatchProfile(next);
    if (!isSameWatchedAccount(watchBaselineRef.current, next)) {
      watchBaselineRef.current = null;
      saveWatchBaseline(null);
      setPendingAutoGame(null);
    }
    setLatestError(null);
  }, []);

  const loadFetchedLatestGame = useCallback(
    (result: LatestGameResult, autoAnalyze: boolean) => {
      setPendingAutoGame(null);
      handleGameLoaded(result.game, result.userSide === 'b' ? 'black' : 'white', {
        autoAnalyze,
      });
      setLatestNotice(
        lang === 'es'
          ? `Cargada: ${result.game.white.name} vs ${result.game.black.name}`
          : `Loaded: ${result.game.white.name} vs ${result.game.black.name}`
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, startFullAnalysisForGame]
  );

  const handleFetchLatestGame = useCallback(
    async (profileOverride?: WatchProfile, options?: { silentAuto?: boolean }) => {
      const targetProfile = profileOverride ?? watchProfile;
      const cleanUser = targetProfile.username.trim();
      if (!cleanUser) return;

      const silentAuto = options?.silentAuto ?? false;
      latestFetchAbortRef.current?.abort();
      const controller = new AbortController();
      latestFetchAbortRef.current = controller;

      if (!silentAuto) {
        setLatestLoading(true);
        setLatestError(null);
      }

      try {
        const result = await fetchLatestGameForUser(
          targetProfile.platform,
          cleanUser,
          lang,
          controller.signal
        );
        if (controller.signal.aborted) return;

        if (silentAuto) {
          const decision = evaluateAutoWatchPoll({
            profile: targetProfile,
            baseline: watchBaselineRef.current,
            fetchedGameId: result.gameId,
            fetchedCreatedAt: result.game.createdAt,
            currentGameId: currentGameMetaRef.current.id,
            currentGameSource: currentGameMetaRef.current.source,
            isIdleInReview: isIdleForAutoLoadRef.current,
          });
          watchBaselineRef.current = decision.nextBaseline;
          saveWatchBaseline(decision.nextBaseline);

          if (decision.action === 'autoload') {
            loadFetchedLatestGame(result, true);
          } else if (decision.action === 'notify') {
            setPendingAutoGame(result);
          }
          return;
        }

        const manualBaseline: WatchBaseline = {
          platform: targetProfile.platform,
          username: cleanUser.toLowerCase(),
          lastSeenGameId: result.gameId,
          lastSeenCreatedAt: result.game.createdAt,
        };
        watchBaselineRef.current = manualBaseline;
        saveWatchBaseline(manualBaseline);
        loadFetchedLatestGame(result, true);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!silentAuto) {
          setLatestError(err instanceof Error ? err.message : t.errors.coachError);
        }
      } finally {
        if (latestFetchAbortRef.current === controller) latestFetchAbortRef.current = null;
        if (!silentAuto) setLatestLoading(false);
      }
    },
    [watchProfile, lang, loadFetchedLatestGame, t.errors.coachError]
  );

  // Keep current game metadata & idle status refs fresh for Auto-Watch polling
  currentGameMetaRef.current = { id: game.id, source: game.source };
  isIdleForAutoLoadRef.current =
    !drillSession &&
    coachStatus === 'idle' &&
    !fullAnalysisProgress &&
    !exploration &&
    activeWorkspace === 'review';

  // Gentle 25s post-game Auto-Watch polling (only while tab is visible)
  useEffect(() => {
    if (!watchProfile.autoWatch || !watchProfile.username.trim()) return;

    const pollIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void handleFetchLatestGame(watchProfile, { silentAuto: true });
    };

    // Seed baseline immediately if we don't have one for this watched account yet
    if (!isSameWatchedAccount(watchBaselineRef.current, watchProfile)) {
      pollIfVisible();
    }

    const intervalId = window.setInterval(pollIfVisible, 25_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        pollIfVisible();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [watchProfile, handleFetchLatestGame]);

  const handleOpenMistakeInReview = (entry: MistakeEntry) => {
    // If the mistake belongs to the currently loaded game, jump directly to its ply!
    if (entry.gameId === game.id && entry.ply >= 1 && entry.ply <= game.moves.length) {
      setOrientation(entry.side === 'w' ? 'white' : 'black');
      handleGoToPly(entry.ply);
      setActiveWorkspace('review');
      return;
    }
    // Otherwise load its exact fenBefore position cleanly into Review so Stockfish & Coach can analyze it
    try {
      const fenGame = parseFenToGameData(entry.fenBefore, lang);
      handleGameLoaded(
        {
          ...fenGame,
          opening: entry.opening ? { name: entry.opening } : fenGame.opening,
          white: { name: entry.gameTitle.split(' vs ')[0] || 'White' },
          black: { name: entry.gameTitle.split(' vs ')[1] || 'Black' },
        },
        entry.side === 'w' ? 'white' : 'black'
      );
    } catch {
      setActiveWorkspace('review');
    }
  };

  const handleGenerateGameReport = async () => {
    const validationErr = validateAIConfig(aiConfig);
    if (validationErr) {
      setCoachError(validationErr);
      setSettingsOpen(true);
      return;
    }
    gameReportAbortRef.current?.abort();
    const controller = new AbortController();
    gameReportAbortRef.current = controller;
    setGameReportLoading(true);
    const targetGameId = game.id;
    setGameReportById((prev) => ({ ...prev, [targetGameId]: '' }));
    try {
      const summary = computeGameSummary(game);
      await generateGameReport({
        config: aiConfig,
        game,
        summary,
        focusSide: orientation === 'white' ? 'w' : 'b',
        signal: controller.signal,
        onDelta: (chunk) => {
          setGameReportById((prev) => ({
            ...prev,
            [targetGameId]: (prev[targetGameId] ?? '') + chunk,
          }));
        },
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setCoachError(err instanceof Error ? err.message : t.errors.coachError);
      }
    } finally {
      if (gameReportAbortRef.current === controller) gameReportAbortRef.current = null;
      setGameReportLoading(false);
    }
  };

  const handleNextKeyMoment = () => {
    const interesting = new Set(['blunder', 'mistake', 'miss', 'inaccuracy', 'brilliant', 'great']);
    const after = game.moves.find(
      (m) => m.ply > currentPly && m.quality && interesting.has(m.quality)
    );
    if (after) {
      handleGoToPly(after.ply);
      return;
    }
    const wrapped = game.moves.find((m) => m.quality && interesting.has(m.quality));
    if (wrapped) handleGoToPly(wrapped.ply);
  };

  const handlePrevKeyMoment = () => {
    const interesting = new Set(['blunder', 'mistake', 'miss', 'inaccuracy', 'brilliant', 'great']);
    const before = [...game.moves]
      .reverse()
      .find((m) => m.ply < currentPly && m.quality && interesting.has(m.quality));
    if (before) {
      handleGoToPly(before.ply);
      return;
    }
    const wrapped = [...game.moves]
      .reverse()
      .find((m) => m.quality && interesting.has(m.quality));
    if (wrapped) handleGoToPly(wrapped.ply);
  };

  // Click any move inside a Stockfish PV line (or "Better was X") to preview it on the board
  const handlePreviewPvStep = (
    fenStart: string,
    pvUci: string[],
    stepIndex: number,
    score: Score
  ) => {
    try {
      const chess = new Chess(fenStart);
      let lastFrom = '';
      let lastTo = '';
      const playedSan: string[] = [];
      for (let i = 0; i <= stepIndex && i < pvUci.length; i++) {
        const uci = pvUci[i];
        const m = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : undefined,
        });
        if (!m) break;
        lastFrom = m.from;
        lastTo = m.to;
        playedSan.push(m.san);
      }
      if (!lastFrom) return;
      if (prefs.soundEnabled) playChessSound('move');
      clearWalkthroughTimers();
      setHoveredPvUci(null);
      setCoachShapes([]);
      setActiveStepKey(null);
      setActiveWalkthrough(null);
      setExploration({
        mode: 'pv',
        baseFen: fenStart,
        fenAfter: chess.fen(),
        label: playedSan.join(' '),
        from: lastFrom,
        to: lastTo,
        initialScore: score,
      });
    } catch {
      // ignore
    }
  };

  const handleStartDrill = (
    entries: MistakeEntry[],
    restoreOrientationOnExit = false,
    noHintMode = false
  ) => {
    if (entries.length === 0) return;
    drillAbortRef.current?.abort();
    if (drillReplyTimerRef.current !== null) {
      window.clearTimeout(drillReplyTimerRef.current);
      drillReplyTimerRef.current = null;
    }
    const first = entries[0];
    clearWalkthroughTimers();
    setExploration(null);
    setHoveredPvUci(null);
    setActiveStepKey(null);
    setActiveWalkthrough(null);
    setCoachShapes([]);
    stopCoachStream();
    drillReturnOrientationRef.current = restoreOrientationOnExit ? orientation : null;
    drillReturnWorkspaceRef.current = activeWorkspace;
    setActiveWorkspace('review');
    setOrientation(first.side === 'w' ? 'white' : 'black');
    setDrillSession({
      queue: entries,
      index: 0,
      noHintMode,
      pvPlyIndex: 0,
      playerMoveTarget: getDrillPlayerMoveTarget(first),
      status: 'solving',
      checking: false,
      feedback: null,
      hintVisible: false,
      displayFen: first.fenBefore,
      lastFrom: null,
      lastTo: null,
      resetNonce: 0,
    });
  };

  const handleStartNoHintDrill = (entries: MistakeEntry[]) => {
    const mixed = buildNoHintDrillQueue(entries, game, lang);
    handleStartDrill(mixed, false, true);
  };

  const handleRetryCurrentMove = async () => {
    if (!currentMove || isPreparingRetry) return;
    setIsPreparingRetry(true);
    setCoachError(null);
    try {
      const enriched =
        currentMove.bestMoveUci && currentMove.bestMoveSan
          ? currentMove
          : await enrichMoveForCoach(currentMove, { depth: 12 });
      const latestStructured = [...currentMessages]
        .reverse()
        .find((m) => m.role === 'assistant' && m.structured)?.structured;
      const entry = buildMistakeEntryFromMove(game, enriched, latestStructured);
      if (entry) {
        handleStartDrill([entry], true);
      }
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : t.errors.stockfishAnalysisError);
    } finally {
      setIsPreparingRetry(false);
    }
  };

  const handleDrillReveal = () => {
    if (!drillSession || drillSession.status !== 'solving') return;
    drillAbortRef.current?.abort();
    if (drillReplyTimerRef.current !== null) {
      window.clearTimeout(drillReplyTimerRef.current);
      drillReplyTimerRef.current = null;
    }
    const entry = drillSession.queue[drillSession.index];
    const targetUci = entry.bestLineUci?.[drillSession.pvPlyIndex] ?? entry.bestMoveUci;
    const targetSan = entry.bestLineSan?.[drillSession.pvPlyIndex] ?? entry.bestMoveSan;
    const from = targetUci.slice(0, 2);
    const to = targetUci.slice(2, 4);
    try {
      const chess = new Chess(drillSession.displayFen);
      chess.move({
        from,
        to,
        promotion: targetUci.length > 4 ? targetUci[4] : undefined,
      });
      setCoachShapes(
        annotationsToDrawShapes([{ from, to, color: 'green' }], [{ square: to, color: 'green' }])
      );
      setDrillSession({
        ...drillSession,
        status: 'revealed',
        feedback: t.notebook.drillRevealed(formatSan(targetSan, prefs.notationStyle)),
        displayFen: chess.fen(),
        lastFrom: from,
        lastTo: to,
      });
      if (notebookRef.current.entries.some((e) => e.id === entry.id)) {
        void recordMistakePractice(entry.id, false).then(setNotebook);
      }
    } catch {
      // ignore
    }
  };

  const handleDrillNext = () => {
    if (!drillSession) return;
    drillAbortRef.current?.abort();
    if (drillReplyTimerRef.current !== null) {
      window.clearTimeout(drillReplyTimerRef.current);
      drillReplyTimerRef.current = null;
    }
    const nextIdx = drillSession.index + 1;
    if (nextIdx >= drillSession.queue.length) {
      setDrillSession(null);
      setCoachShapes([]);
      if (drillReturnOrientationRef.current) {
        setOrientation(drillReturnOrientationRef.current);
        drillReturnOrientationRef.current = null;
      }
      if (drillReturnWorkspaceRef.current === 'notebook') {
        setActiveWorkspace('notebook');
        drillReturnWorkspaceRef.current = 'review';
      }
      return;
    }
    const nextEntry = drillSession.queue[nextIdx];
    setCoachShapes([]);
    setOrientation(nextEntry.side === 'w' ? 'white' : 'black');
    setDrillSession({
      queue: drillSession.queue,
      index: nextIdx,
      noHintMode: drillSession.noHintMode,
      pvPlyIndex: 0,
      playerMoveTarget: getDrillPlayerMoveTarget(nextEntry),
      status: 'solving',
      checking: false,
      feedback: null,
      hintVisible: false,
      displayFen: nextEntry.fenBefore,
      lastFrom: null,
      lastTo: null,
      resetNonce: 0,
    });
  };

  const handleSaveCurrentMoveToNotebook = async () => {
    if (!currentMove || isSavingMistake) return;
    setIsSavingMistake(true);
    try {
      const enriched =
        currentMove.bestMoveUci && currentMove.bestMoveSan
          ? currentMove
          : await enrichMoveForCoach(currentMove, { depth: 12 });
      const latestStructured = [...currentMessages]
        .reverse()
        .find((m) => m.role === 'assistant' && m.structured)?.structured;
      const entry = buildMistakeEntryFromMove(game, enriched, latestStructured);
      if (entry) {
        const updated = await saveMistakeEntries([entry]);
        setNotebook(updated);
      }
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : t.errors.stockfishAnalysisError);
    } finally {
      setIsSavingMistake(false);
    }
  };

  const handleImportGameMistakes = async () => {
    if (isImportingMistakes) return;
    if (hasUnanalyzedMoves) {
      setImportMistakeNotice(
        lang === 'es'
          ? 'Analiza primero la partida con Stockfish para detectar errores.'
          : 'Run Stockfish full analysis first to detect mistakes in this game.'
      );
      return;
    }
    const preferredSide: 'w' | 'b' = orientation === 'white' ? 'w' : 'b';
    const sideMistakes = game.moves.filter(
      (m) => m.color === preferredSide && m.quality && ['blunder', 'mistake', 'miss'].includes(m.quality)
    );
    const candidateMoves =
      sideMistakes.length > 0
        ? sideMistakes
        : game.moves.filter(
            (m) => m.quality && ['blunder', 'mistake', 'miss'].includes(m.quality)
          );
    if (candidateMoves.length === 0) {
      setImportMistakeNotice(t.notebook.noMistakesInGame);
      return;
    }
    setIsImportingMistakes(true);
    setImportMistakeNotice(null);
    try {
      const engine = getStockfishEngine();
      const entries: MistakeEntry[] = [];
      for (const m of candidateMoves.slice(0, 8)) {
        let enriched = m;
        if (!m.bestMoveUci || !m.bestMoveSan) {
          const lines = await engine.analyzePosition(m.fenBefore, { depth: 12, multipv: 1 });
          if (lines[0]?.pvUci[0] && lines[0]?.pvSan[0]) {
            enriched = {
              ...m,
              bestMoveUci: lines[0].pvUci[0],
              bestMoveSan: lines[0].pvSan[0],
              topLinesBefore: lines,
            };
          }
        }
        const built = buildMistakeEntryFromMove(game, enriched);
        if (built) entries.push(built);
      }
      if (entries.length > 0) {
        const updated = await saveMistakeEntries(entries);
        setNotebook(updated);
      } else {
        setImportMistakeNotice(t.notebook.noMistakesInGame);
      }
    } catch {
      setImportMistakeNotice(t.errors.stockfishAnalysisError);
    } finally {
      setIsImportingMistakes(false);
    }
  };

  const executeUserMove = (from: string, to: string, chosenPromotion?: 'q' | 'r' | 'b' | 'n') => {
    if (drillSession) {
      if (drillSession.status !== 'solving' || drillSession.checking) return;
      const entry = drillSession.queue[drillSession.index];
      const currentFen = drillSession.displayFen;
      const expectedUci = entry.bestLineUci?.[drillSession.pvPlyIndex] ?? entry.bestMoveUci;
      const expectedSan = entry.bestLineSan?.[drillSession.pvPlyIndex] ?? entry.bestMoveSan;
      try {
        const chess = new Chess(currentFen);
        const piece = chess.get(from as Parameters<Chess['get']>[0]);
        const isPromo =
          piece?.type === 'p' &&
          ((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'));
        if (isPromo && !chosenPromotion) {
          setPendingPromotion({ from, to, color: piece.color });
          return;
        }
        const promotion = isPromo ? chosenPromotion ?? 'q' : undefined;
        const move = chess.move({ from, to, promotion });
        if (!move) return;
        const playedUci = `${move.from}${move.to}${move.promotion ?? ''}`;
        const afterFen = chess.fen();

        // 1. Exact Stockfish #1 move for this ply
        if (playedUci === expectedUci || move.san === expectedSan) {
          const oppReplyUci = entry.bestLineUci?.[drillSession.pvPlyIndex + 1];
          const nextPlayerUci = entry.bestLineUci?.[drillSession.pvPlyIndex + 2];

          // Multi-move puzzle: play opponent's forced reply after 420ms and advance to next ply!
          if (oppReplyUci && nextPlayerUci && !chess.isGameOver()) {
            const replyChess = new Chess(afterFen);
            const oppMove = replyChess.move({
              from: oppReplyUci.slice(0, 2),
              to: oppReplyUci.slice(2, 4),
              promotion: oppReplyUci.length > 4 ? oppReplyUci[4] : undefined,
            });
            if (oppMove) {
              if (prefs.soundEnabled) playChessSound(move.captured ? 'capture' : 'move');
              const nextPlyIndex = drillSession.pvPlyIndex + 2;
              const afterOppFen = replyChess.fen();
              const expectedEntryId = entry.id;
              setDrillSession({
                ...drillSession,
                checking: true,
                feedback:
                  lang === 'es'
                    ? `Bien (${formatSan(move.san, prefs.notationStyle)}). Sigue con la secuencia…`
                    : `Nice (${formatSan(move.san, prefs.notationStyle)}). Keep going…`,
                displayFen: afterFen,
                lastFrom: move.from,
                lastTo: move.to,
              });
              drillReplyTimerRef.current = window.setTimeout(() => {
                drillReplyTimerRef.current = null;
                if (prefs.soundEnabled) playChessSound(oppMove.captured ? 'capture' : 'move');
                setDrillSession((prev) =>
                  prev && prev.queue[prev.index]?.id === expectedEntryId
                    ? {
                        ...prev,
                        pvPlyIndex: nextPlyIndex,
                        checking: false,
                        feedback:
                          lang === 'es'
                            ? `El rival respondió ${formatSan(oppMove.san, prefs.notationStyle)}. Encuentra la continuación.`
                            : `Opponent played ${formatSan(oppMove.san, prefs.notationStyle)}. Find the follow-up.`,
                        displayFen: afterOppFen,
                        lastFrom: oppMove.from,
                        lastTo: oppMove.to,
                      }
                    : prev
                );
              }, 420);
              return;
            }
          }

          if (prefs.soundEnabled) playChessSound('brilliant');
          setCoachShapes(
            annotationsToDrawShapes(
              [{ from: move.from, to: move.to, color: 'green' }],
              [{ square: move.to, color: 'green' }]
            )
          );
          setDrillSession({
            ...drillSession,
            status: 'solved',
            checking: false,
            feedback: t.notebook.drillSolved(formatSan(expectedSan, prefs.notationStyle)),
            displayFen: afterFen,
            lastFrom: move.from,
            lastTo: move.to,
          });
          if (notebookRef.current.entries.some((e) => e.id === entry.id)) {
            void recordMistakePractice(entry.id, true).then(setNotebook);
          }
          return;
        }

        // 2. Repeated the exact original blunder on ply 0 -> immediate specific nudge!
        if (
          drillSession.pvPlyIndex === 0 &&
          entry.drillKind !== 'quiet' &&
          (playedUci === entry.playedUci || move.san === entry.playedSan)
        ) {
          if (prefs.soundEnabled) playChessSound('blunder');
          setDrillSession({
            ...drillSession,
            checking: false,
            feedback: t.notebook.drillRepeatedBlunder(formatSan(move.san, prefs.notationStyle)),
            displayFen: currentFen,
            lastFrom: null,
            lastTo: null,
            resetNonce: drillSession.resetNonce + 1,
          });
          return;
        }

        // 3. Another legal move -> fast Stockfish check so equally sound moves are accepted!
        drillAbortRef.current?.abort();
        const drillController = new AbortController();
        drillAbortRef.current = drillController;

        setDrillSession((prev) =>
          prev ? { ...prev, checking: true, feedback: null, displayFen: afterFen } : null
        );
        const expectedEntryId = entry.id;
        void (async () => {
          try {
            const engine = getStockfishEngine();
            const beforeLines = await engine.analyzePosition(currentFen, {
              depth: 10,
              multipv: 1,
              signal: drillController.signal,
            });
            const attemptLines = await engine.analyzePosition(afterFen, {
              depth: 10,
              multipv: 1,
              signal: drillController.signal,
            });
            if (drillController.signal.aborted) return;

            const beforeScore = beforeLines[0]?.score ?? null;
            const attemptScore = attemptLines[0]?.score ?? null;
            const winBefore = beforeScore ? scoreToSideWinProb(beforeScore, entry.side) : 50;
            const winAfter = attemptScore ? scoreToSideWinProb(attemptScore, entry.side) : 0;
            const loss = Math.max(0, winBefore - winAfter);
            const isSound = loss <= 5.0;

            if (isSound) {
              if (prefs.soundEnabled) playChessSound('brilliant');
              const bestFrom = expectedUci.slice(0, 2);
              const bestTo = expectedUci.slice(2, 4);
              setCoachShapes(
                annotationsToDrawShapes(
                  [
                    { from: move.from, to: move.to, color: 'green' },
                    { from: bestFrom, to: bestTo, color: 'blue' },
                  ],
                  [{ square: move.to, color: 'green' }]
                )
              );
              if (notebookRef.current.entries.some((e) => e.id === entry.id)) {
                void recordMistakePractice(entry.id, true).then(setNotebook);
              }
            } else if (prefs.soundEnabled) {
              playChessSound('blunder');
            }

            setDrillSession((prev) => {
              if (!prev || prev.queue[prev.index]?.id !== expectedEntryId) return prev;
              if (isSound) {
                return {
                  ...prev,
                  status: 'solved',
                  checking: false,
                  feedback: t.notebook.drillGoodAlt(
                    formatSan(move.san, prefs.notationStyle),
                    formatSan(expectedSan, prefs.notationStyle)
                  ),
                  displayFen: afterFen,
                  lastFrom: move.from,
                  lastTo: move.to,
                };
              }
              return {
                ...prev,
                checking: false,
                feedback: t.notebook.drillWrong(
                  formatSan(move.san, prefs.notationStyle),
                  formatScore(attemptScore)
                ),
                displayFen: currentFen,
                lastFrom: null,
                lastTo: null,
                resetNonce: prev.resetNonce + 1,
              };
            });
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            setDrillSession((prev) =>
              prev && prev.queue[prev.index]?.id === expectedEntryId
                ? {
                    ...prev,
                    checking: false,
                    feedback: t.notebook.drillWrong(formatSan(move.san, prefs.notationStyle)),
                    displayFen: currentFen,
                    lastFrom: null,
                    lastTo: null,
                    resetNonce: prev.resetNonce + 1,
                  }
                : prev
            );
          } finally {
            if (drillAbortRef.current === drillController) drillAbortRef.current = null;
          }
        })();
      } catch {
        // ignore illegal drill move
      }
      return;
    }

    const baseFen = displayFen;
    try {
      const chess = new Chess(baseFen);
      const piece = chess.get(from as Parameters<Chess['get']>[0]);
      const isPromo =
        piece?.type === 'p' &&
        ((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'));
      if (isPromo && !chosenPromotion) {
        setPendingPromotion({ from, to, color: piece.color });
        return;
      }
      const move = chess.move({ from, to, promotion: isPromo ? chosenPromotion ?? 'q' : undefined });
      if (!move) return;

      if (prefs.soundEnabled) {
        if (chess.inCheck()) playChessSound('check');
        else if (move.isKingsideCastle() || move.isQueensideCastle()) playChessSound('castle');
        else if (move.captured) playChessSound('capture');
        else playChessSound('move');
      }

      clearWalkthroughTimers();
      setHoveredPvUci(null);
      setCoachShapes([]);
      setActiveStepKey(null);
      setActiveWalkthrough(null);

      const newStep: WhatIfStep = {
        san: move.san,
        uci: `${move.from}${move.to}${move.promotion ?? ''}`,
        from: move.from,
        to: move.to,
        fenAfter: chess.fen(),
      };

      // Multi-move What-If variation: append to existing What-If line (or branch from current cursor)
      if (exploration?.mode === 'whatif' && exploration.whatIfMoves) {
        const cursor = exploration.whatIfCursor ?? exploration.whatIfMoves.length - 1;
        const nextMoves = [...exploration.whatIfMoves.slice(0, cursor + 1), newStep];
        setExploration({
          mode: 'whatif',
          baseFen: exploration.baseFen,
          fenAfter: newStep.fenAfter,
          label: nextMoves.map((s) => s.san).join(' '),
          from: newStep.from,
          to: newStep.to,
          initialScore: null,
          whatIfMoves: nextMoves,
          whatIfCursor: nextMoves.length - 1,
        });
      } else {
        setExploration({
          mode: 'whatif',
          baseFen,
          fenAfter: newStep.fenAfter,
          label: newStep.san,
          from: newStep.from,
          to: newStep.to,
          initialScore: null,
          whatIfMoves: [newStep],
          whatIfCursor: 0,
        });
      }
    } catch {
      // ignore illegal moves
    }
  };

  const handleUserMove = (from: string, to: string) => {
    setPendingPromotion(null);
    executeUserMove(from, to);
  };

  const handleChoosePromotion = (piece: 'q' | 'r' | 'b' | 'n') => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    setPendingPromotion(null);
    executeUserMove(from, to, piece);
  };

  const handleExplainMove = async () => {
    if (!currentMove) return;
    const validationErr = validateAIConfig(aiConfig);
    if (validationErr) {
      setCoachError(validationErr);
      setSettingsOpen(true);
      return;
    }

    stopCoachStream();
    setCoachError(null);
    const controller = new AbortController();
    coachAbortRef.current = controller;

    // Preserve prior Q&A messages: regenerate the existing explain turn in place, or append a new one.
    const snapshotMessages = currentMessages;
    const existingExplain = snapshotMessages.find(
      (m) => m.kind === 'explain' || m.id.startsWith('explain-') || m.id.startsWith('cached-')
    );
    const assistantMsgId = existingExplain ? existingExplain.id : `explain-${Date.now()}`;

    try {
      setCoachStatus('stockfish');
      const enriched = await enrichMoveForCoach(currentMove, {
        depth: Math.max(13, Math.min(prefs.engineDepth, 16)),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      setGame((prev) => {
        if (prev.id !== game.id) return prev;
        return {
          ...prev,
          moves: prev.moves.map((m) => (m.ply === enriched.ply ? enriched : m)),
        };
      });

      setCoachStatus('streaming');
      setStreamingMessageId(assistantMsgId);
      const placeholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        kind: 'explain',
        content: '',
        createdAt: Date.now(),
      };
      setChatsByKey((prev) => {
        const base = prev[chatKey] ?? snapshotMessages;
        const nextList = existingExplain
          ? base.map((m) => (m.id === assistantMsgId ? placeholder : m))
          : [...base, placeholder];
        return { ...prev, [chatKey]: nextList };
      });

      const playerMemory = buildPlayerPatternMemory(
        notebookRef.current.entries,
        game,
        enriched,
        aiConfig.language
      );

      const enrichedHumanLens = buildHumanLensForMove(enriched);

      const result = await explainMoveStructured({
        config: aiConfig,
        game,
        move: enriched,
        playerMemory,
        humanLens: enrichedHumanLens,
        syzygy: currentSyzygy,
        coachMode: prefs.coachMode,
        signal: controller.signal,
        onDelta: (chunk) => {
          setChatsByKey((prev) => {
            const list = prev[chatKey] ?? [];
            return {
              ...prev,
              [chatKey]: list.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m
              ),
            };
          });
        },
      });

      if (!controller.signal.aborted && result.rawText.trim()) {
        setChatsByKey((prev) => {
          const list = prev[chatKey] ?? [];
          return {
            ...prev,
            [chatKey]: list.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    kind: 'explain',
                    content: result.rawText,
                    structured: result.structured,
                    lineBundle: result.lineBundle,
                  }
                : m
            ),
          };
        });

        // Use latest notebookRef so mid-stream saves are still enriched with Coach metadata
        if (result.structured) {
          const savedId = makeMistakeId(game.id, enriched.ply);
          if (notebookRef.current.entries.some((e) => e.id === savedId)) {
            const updatedEntry = buildMistakeEntryFromMove(game, enriched, result.structured);
            if (updatedEntry) {
              void saveMistakeEntries([updatedEntry]).then(setNotebook);
            }
          }
        }

        setCachedExplanation(
          buildExplanationCacheKey(
            game.id,
            enriched.ply,
            aiConfig,
            moveAnalysisFingerprint(enriched, prefs.maia3Enabled),
            prefs.coachMode
          ),
          JSON.stringify({
            __caissa_v2: true,
            rawText: result.rawText,
            structured: result.structured,
            lineBundle: result.lineBundle,
          })
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // Restore prior explain if re-explaining, otherwise remove incomplete placeholder
        setChatsByKey((prev) => {
          const base = prev[chatKey] ?? [];
          const nextList = existingExplain
            ? base.map((m) => (m.id === assistantMsgId ? existingExplain : m))
            : base.filter((m) => m.id !== assistantMsgId);
          return { ...prev, [chatKey]: nextList };
        });
      } else {
        setCoachError(err instanceof Error ? err.message : t.errors.coachError);
      }
    } finally {
      if (coachAbortRef.current === controller) {
        coachAbortRef.current = null;
        setStreamingMessageId(null);
      }
      setCoachStatus('idle');
    }
  };

  const handleSendQuestion = async (
    questionText: string,
    whatIf?: WhatIfContext | null,
    retryOpts?: {
      replaceAssistantId: string;
      previousAssistant: ChatMessage;
      priorHistory: ChatMessage[];
    }
  ) => {
    if (!currentMove) return;
    const validationErr = validateAIConfig(aiConfig);
    if (validationErr) {
      setCoachError(validationErr);
      setSettingsOpen(true);
      return;
    }

    stopCoachStream();
    setCoachError(null);
    const controller = new AbortController();
    coachAbortRef.current = controller;

    const priorHistory = retryOpts ? retryOpts.priorHistory : currentMessages;
    const assistantMsgId = retryOpts
      ? retryOpts.replaceAssistantId
      : `assistant-${Date.now() + 1}`;
    const placeholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      kind: 'question',
      content: '',
      createdAt: Date.now() + 1,
    };

    setStreamingMessageId(assistantMsgId);
    if (retryOpts) {
      setChatsByKey((prev) => {
        const base = prev[chatKey] ?? currentMessages;
        return {
          ...prev,
          [chatKey]: base.map((m) => (m.id === assistantMsgId ? placeholder : m)),
        };
      });
    } else {
      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: questionText,
        createdAt: Date.now(),
      };
      setChatsByKey((prev) => ({
        ...prev,
        [chatKey]: [...priorHistory, userMsg, placeholder],
      }));
    }

    try {
      setCoachStatus('stockfish');
      const enriched = await enrichMoveForCoach(currentMove, {
        depth: 13,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      setCoachStatus('streaming');
      const playerMemory = buildPlayerPatternMemory(
        notebookRef.current.entries,
        game,
        enriched,
        aiConfig.language
      );
      const result = await coachFollowUpStructured({
        config: aiConfig,
        game,
        move: enriched,
        history: priorHistory,
        question: questionText,
        whatIf,
        playerMemory,
        notebookEntries: notebookRef.current.entries,
        humanLens: buildHumanLensForMove(enriched),
        syzygy: currentSyzygy,
        coachMode: prefs.coachMode,
        signal: controller.signal,
        onToolRunning: (labels) => {
          setCoachStatus('tool');
          setCoachToolLabel(labels.join(' · '));
          // Clear initial tool-call JSON text before the grounded final answer streams
          setChatsByKey((prev) => {
            const list = prev[chatKey] ?? [];
            return {
              ...prev,
              [chatKey]: list.map((m) => (m.id === assistantMsgId ? { ...m, content: '' } : m)),
            };
          });
        },
        onBundleUpdate: (updatedBundle) => {
          setChatsByKey((prev) => {
            const list = prev[chatKey] ?? [];
            return {
              ...prev,
              [chatKey]: list.map((m) =>
                m.id === assistantMsgId ? { ...m, lineBundle: updatedBundle } : m
              ),
            };
          });
        },
        onDelta: (chunk) => {
          setCoachStatus('streaming');
          setChatsByKey((prev) => {
            const list = prev[chatKey] ?? [];
            return {
              ...prev,
              [chatKey]: list.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m
              ),
            };
          });
        },
      });

      if (!controller.signal.aborted) {
        setChatsByKey((prev) => {
          const list = prev[chatKey] ?? [];
          return {
            ...prev,
            [chatKey]: list.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    kind: 'question',
                    content: result.rawText,
                    structured: result.structured,
                    lineBundle: result.lineBundle,
                    toolsUsed: result.toolsUsed,
                  }
                : m
            ),
          };
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setChatsByKey((prev) => {
          const list = prev[chatKey] ?? [];
          return {
            ...prev,
            [chatKey]: retryOpts
              ? list.map((m) => (m.id === assistantMsgId ? retryOpts.previousAssistant : m))
              : list.filter((m) => m.id !== assistantMsgId),
          };
        });
      } else {
        setCoachError(err instanceof Error ? err.message : t.errors.followUpError);
      }
    } finally {
      if (coachAbortRef.current === controller) {
        coachAbortRef.current = null;
        setStreamingMessageId(null);
      }
      setCoachStatus('idle');
      setCoachToolLabel(null);
    }
  };

  const handleCopyPrompt = async (): Promise<boolean> => {
    if (!currentMove) return false;
    try {
      setCoachStatus('stockfish');
      const enriched = await enrichMoveForCoach(currentMove, { depth: 14 });
      setGame((prev) =>
        prev.id === game.id
          ? {
              ...prev,
              moves: prev.moves.map((m) => (m.ply === enriched.ply ? enriched : m)),
            }
          : prev
      );
      const prompt = buildStandaloneCoachPrompt(
        game,
        enriched,
        aiConfig.playerElo,
        lang,
        buildHumanLensForMove(enriched),
        currentSyzygy
      );
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(prompt);
      } else {
        const ta = document.createElement('textarea');
        ta.value = prompt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      return true;
    } catch {
      return false;
    } finally {
      setCoachStatus('idle');
    }
  };

  const handleActivateCoachStep = (
    stepKey: string,
    steps: CoachStep[],
    index: number,
    bundle: VerifiedLineBundle
  ) => {
    if (!currentMove) return;
    if (activeStepKey === stepKey) {
      clearCoachOverlay();
      return;
    }
    const keyPrefix = stepKey.replace(/:\d+$/, '');
    applyWalkthroughStep(keyPrefix, steps, index, bundle);
  };

  const handleShowAnnotations = (
    arrows: BoardAnnotationArrow[],
    squares: BoardAnnotationSquare[]
  ) => {
    clearWalkthroughTimers();
    setActiveStepKey(null);
    setActiveWalkthrough(null);
    setExploration((prev) => (prev?.mode === 'coach' ? null : prev));
    setCoachShapes(annotationsToDrawShapes(arrows, squares));
  };

  const handleCompareCandidates = async (
    candA: { san: string; uci: string },
    candB: { san: string; uci: string },
    retryOpts?: { replaceAssistantId: string; previousAssistant: ChatMessage }
  ) => {
    if (!currentMove) return;
    const validationErr = validateAIConfig(aiConfig);
    if (validationErr) {
      setCoachError(validationErr);
      setSettingsOpen(true);
      return;
    }

    stopCoachStream();
    setCoachError(null);
    const controller = new AbortController();
    coachAbortRef.current = controller;

    // Determine whether candidates belong to fenBefore (e.g. best vs played) or displayFen (live PV)
    const isLegalOnFen = (fen: string, uci: string) => {
      try {
        const c = new Chess(fen);
        return Boolean(
          c.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci.length > 4 ? uci[4] : undefined,
          })
        );
      } catch {
        return false;
      }
    };
    const fenBase =
      isLegalOnFen(currentMove.fenBefore, candA.uci) &&
      isLegalOnFen(currentMove.fenBefore, candB.uci)
        ? currentMove.fenBefore
        : displayFen;

    const priorHistory = currentMessages;
    const assistantMsgId = retryOpts
      ? retryOpts.replaceAssistantId
      : `compare-ai-${Date.now() + 1}`;
    const placeholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      kind: 'compare',
      compareMeta: { candidateA: candA, candidateB: candB },
      content: '',
      createdAt: Date.now() + 1,
    };

    setStreamingMessageId(assistantMsgId);
    if (retryOpts) {
      setChatsByKey((prev) => {
        const base = prev[chatKey] ?? currentMessages;
        return {
          ...prev,
          [chatKey]: base.map((m) => (m.id === assistantMsgId ? placeholder : m)),
        };
      });
    } else {
      const userMsg: ChatMessage = {
        id: `compare-user-${Date.now()}`,
        role: 'user',
        content:
          lang === 'es'
            ? `¿Por qué es mejor ${candA.san} que ${candB.san}?`
            : `Why is ${candA.san} better than ${candB.san}?`,
        createdAt: Date.now(),
      };
      setChatsByKey((prev) => ({
        ...prev,
        [chatKey]: [...priorHistory, userMsg, placeholder],
      }));
    }

    try {
      setCoachStatus('stockfish');
      const evalCandidate = async (cand: { san: string; uci: string }) => {
        const existingPool =
          fenBase === currentMove.fenBefore ? currentMove.topLinesBefore : syncedLiveLines;
        const found = existingPool.find((l) => l.pvUci[0] === cand.uci);
        if (found) {
          return {
            san: cand.san,
            uci: cand.uci,
            score: found.score,
            pvFormatted: formatPvWithNumbers(fenBase, found.pvSan, 6),
          };
        }
        const c = new Chess(fenBase);
        c.move({
          from: cand.uci.slice(0, 2),
          to: cand.uci.slice(2, 4),
          promotion: cand.uci.length > 4 ? cand.uci[4] : undefined,
        });
        const afterFen = c.fen();
        const lines = await getStockfishEngine().analyzePosition(afterFen, {
          depth: 12,
          multipv: 1,
          signal: controller.signal,
        });
        const top = lines[0] ?? null;
        return {
          san: cand.san,
          uci: cand.uci,
          score: top?.score ?? null,
          pvFormatted: top?.pvSan.length
            ? `${cand.san} ${formatPvWithNumbers(afterFen, top.pvSan, 5)}`
            : cand.san,
        };
      };

      const infoA = await evalCandidate(candA);
      const infoB = await evalCandidate(candB);
      if (controller.signal.aborted) return;

      setCoachStatus('streaming');
      const result = await compareCandidateMovesStructured({
        config: aiConfig,
        game,
        move: currentMove,
        fenBase,
        candidateA: infoA,
        candidateB: infoB,
        syzygy: currentSyzygy,
        signal: controller.signal,
        onDelta: (chunk) => {
          setChatsByKey((prev) => {
            const list = prev[chatKey] ?? [];
            return {
              ...prev,
              [chatKey]: list.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m
              ),
            };
          });
        },
      });

      if (!controller.signal.aborted) {
        setChatsByKey((prev) => {
          const list = prev[chatKey] ?? [];
          return {
            ...prev,
            [chatKey]: list.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    kind: 'compare',
                    compareMeta: { candidateA: candA, candidateB: candB },
                    content: result.rawText,
                    structured: result.structured,
                    lineBundle: result.lineBundle,
                  }
                : m
            ),
          };
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setChatsByKey((prev) => {
          const list = prev[chatKey] ?? [];
          return {
            ...prev,
            [chatKey]: retryOpts
              ? list.map((m) => (m.id === assistantMsgId ? retryOpts.previousAssistant : m))
              : list.filter((m) => m.id !== assistantMsgId),
          };
        });
      } else {
        setCoachError(err instanceof Error ? err.message : t.errors.coachError);
      }
    } finally {
      if (coachAbortRef.current === controller) {
        coachAbortRef.current = null;
        setStreamingMessageId(null);
      }
      setCoachStatus('idle');
    }
  };

  const handleRetryLastMessage = () => {
    if (currentMessages.length === 0) return;
    const lastIdx = currentMessages.length - 1;
    const lastMsg = currentMessages[lastIdx];
    if (!lastMsg || lastMsg.role !== 'assistant') return;

    if (
      lastMsg.kind === 'explain' ||
      lastMsg.id.startsWith('explain-') ||
      lastMsg.id.startsWith('cached-')
    ) {
      void handleExplainMove();
      return;
    }

    if (lastMsg.kind === 'compare' && lastMsg.compareMeta) {
      void handleCompareCandidates(
        lastMsg.compareMeta.candidateA,
        lastMsg.compareMeta.candidateB,
        { replaceAssistantId: lastMsg.id, previousAssistant: lastMsg }
      );
      return;
    }

    const prevUser = lastIdx > 0 ? currentMessages[lastIdx - 1] : null;
    if (prevUser && prevUser.role === 'user') {
      void handleSendQuestion(prevUser.content, null, {
        replaceAssistantId: lastMsg.id,
        previousAssistant: lastMsg,
        priorHistory: currentMessages.slice(0, lastIdx - 1),
      });
    } else {
      void handleExplainMove();
    }
  };

  const handleAskAboutWhatIf = () => {
    if (!exploration || !currentMove) return;
    const topLine = syncedLiveLines[0] ?? null;
    const whatIf: WhatIfContext = {
      playedSan: exploration.label,
      fenAfterAlternative: exploration.fenAfter,
      evalBefore: formatScore(currentMove.evalAfter),
      evalAfterAlternative: formatScore(topLine?.score ?? exploration.initialScore),
      refutationLine: topLine,
    };
    void handleSendQuestion(t.review.whatIfQuestion(exploration.label), whatIf);
  };

  const isAIConfigured = validateAIConfig(aiConfig) === null;

  // Keep global keyboard shortcut refs always fresh on every render
  shortcutHandlersRef.current = {
    explain: () => void handleExplainMove(),
    nextKey: handleNextKeyMoment,
    prevKey: handlePrevKeyMoment,
    drillNext: handleDrillNext,
  };

  const handleExitDrill = useCallback(() => {
    drillAbortRef.current?.abort();
    setDrillSession(null);
    setCoachShapes([]);
    if (drillReturnOrientationRef.current) {
      setOrientation(drillReturnOrientationRef.current);
      drillReturnOrientationRef.current = null;
    }
    if (drillReturnWorkspaceRef.current === 'notebook') {
      setActiveWorkspace('notebook');
      drillReturnWorkspaceRef.current = 'review';
    }
  }, []);

  const handleExitOverlay = useCallback(() => {
    clearWalkthroughTimers();
    setExploration(null);
    setHoveredPvUci(null);
    setCoachShapes([]);
    setActiveStepKey(null);
    setActiveWalkthrough(null);
  }, [clearWalkthroughTimers]);

  const handleFlipBoard = useCallback(() => {
    setOrientation((o) => (o === 'white' ? 'black' : 'white'));
  }, []);

  const boardLiveLines = prefs.engineEnabled ? syncedLiveLines : EMPTY_ENGINE_LINES;

  const drillView = useMemo<BoardDrillView | null>(() => {
    if (!drillSession) return null;
    const entry = drillSession.queue[drillSession.index];
    return {
      index: drillSession.index,
      total: drillSession.queue.length,
      side: entry.side,
      opening: entry.opening,
      status: drillSession.status,
      resetNonce: drillSession.resetNonce,
      onExit: handleExitDrill,
    };
  }, [drillSession, handleExitDrill]);

  const overlayPreview = useMemo<BoardOverlayPreview | null>(() => {
    if (drillSession) {
      if (!drillSession.lastFrom || !drillSession.lastTo) return null;
      return {
        mode: 'coach',
        label: drillSession.queue[drillSession.index].bestMoveSan,
        from: drillSession.lastFrom,
        to: drillSession.lastTo,
        evalScore: null,
        loading: false,
      };
    }
    if (!exploration) return null;
    const whatIfMoves = exploration.mode === 'whatif' ? exploration.whatIfMoves : undefined;
    const whatIfCursor = exploration.whatIfCursor ?? (whatIfMoves ? whatIfMoves.length - 1 : 0);
    const jumpToWhatIfIndex = (idx: number) => {
      if (!whatIfMoves || !whatIfMoves[idx]) return;
      const step = whatIfMoves[idx];
      setExploration({
        ...exploration,
        fenAfter: step.fenAfter,
        from: step.from,
        to: step.to,
        label: whatIfMoves
          .slice(0, idx + 1)
          .map((s) => s.san)
          .join(' '),
        whatIfCursor: idx,
      });
    };

    return {
      mode: exploration.mode,
      label: exploration.label,
      caption: activeWalkthrough ? activeWalkthrough.steps[activeWalkthrough.index]?.caption : undefined,
      from: exploration.from,
      to: exploration.to,
      evalScore: syncedLiveLines[0]?.score ?? exploration.initialScore,
      loading: prefs.engineEnabled && isEngineThinking && syncedLiveLines.length === 0,
      stepIndex: activeWalkthrough ? activeWalkthrough.index : whatIfMoves ? whatIfCursor : undefined,
      stepTotal: activeWalkthrough ? activeWalkthrough.steps.length : whatIfMoves?.length,
      stepFrames: activeWalkthrough
        ? activeWalkthrough.frames.map((frame, i) => ({
            label: frame.label,
            active: i === activeWalkthrough.frameIndex,
            onClick: () => jumpToWalkthroughFrame(activeWalkthrough, i),
          }))
        : whatIfMoves && whatIfMoves.length > 0
          ? whatIfMoves.map((step, i) => ({
              label: step.san,
              active: i === whatIfCursor,
              onClick: () => jumpToWhatIfIndex(i),
            }))
          : undefined,
      onReplayStep: activeWalkthrough
        ? () =>
            applyWalkthroughStep(
              activeWalkthrough.keyPrefix,
              activeWalkthrough.steps,
              activeWalkthrough.index,
              activeWalkthrough.bundle,
              true
            )
        : undefined,
      onPrevStep:
        activeWalkthrough && activeWalkthrough.index > 0
          ? () =>
              applyWalkthroughStep(
                activeWalkthrough.keyPrefix,
                activeWalkthrough.steps,
                activeWalkthrough.index - 1,
                activeWalkthrough.bundle
              )
          : whatIfMoves && whatIfCursor > 0
            ? () => jumpToWhatIfIndex(whatIfCursor - 1)
            : undefined,
      onNextStep:
        activeWalkthrough && activeWalkthrough.index + 1 < activeWalkthrough.steps.length
          ? () =>
              applyWalkthroughStep(
                activeWalkthrough.keyPrefix,
                activeWalkthrough.steps,
                activeWalkthrough.index + 1,
                activeWalkthrough.bundle
              )
          : whatIfMoves && whatIfCursor + 1 < whatIfMoves.length
            ? () => jumpToWhatIfIndex(whatIfCursor + 1)
            : undefined,
    };
  }, [
    drillSession,
    exploration,
    syncedLiveLines,
    prefs.engineEnabled,
    isEngineThinking,
    activeWalkthrough,
    jumpToWalkthroughFrame,
    applyWalkthroughStep,
  ]);

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      {/* Ultra-clean Lichess-inspired minimal header — 2 clean rows on mobile (< md) so nothing ever overlaps */}
      <header
        className="sticky top-0 z-30 shrink-0 lg:relative"
        style={{
          borderBottom: '1px solid var(--border)',
        }}
      >
        {/* Dedicated backdrop layer so backdrop-filter never traps position:fixed popovers on iOS Safari */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg) 92%, transparent)',
          }}
        />
        <div className="mx-auto flex max-w-[1720px] items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-2.5">
          {/* Left: Wordmark + desktop/tablet workspace nav + game selector */}
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
            <div className="flex shrink-0 items-center gap-2 select-none sm:gap-2.5">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6 sm:h-7 sm:w-7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 20h14" />
                <path d="M6 17h12l-1.2-3.5c2.2-1.8 2.8-5 1.3-7.4C17 4.4 15.2 3.5 13 3.5l-1 1.5c-2.5.4-4.6 2-5.5 4.2l3.1 1-2.4 2.8L6 17Z" />
              </svg>
              <span className="font-display text-xl leading-none font-semibold tracking-tight sm:text-2xl">
                c<span style={{ color: 'var(--highlight)' }}>AI</span>ssa
              </span>
            </div>

            <span className="hidden h-5 w-px shrink-0 md:inline-block" style={{ backgroundColor: 'var(--border)' }} />

            {/* Top-level workspace switcher on tablet/desktop (mobile uses Row 2 below so zero collision) */}
            <nav
              aria-label={lang === 'es' ? 'Vistas principales' : 'Primary workspaces'}
              className="hidden h-9 shrink-0 items-center p-0.5 md:inline-flex"
              style={{
                backgroundColor: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
              }}
            >
              <button
                type="button"
                aria-current={activeWorkspace === 'review' ? 'page' : undefined}
                onClick={() => {
                  if (activeWorkspace === 'review') {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    setActiveWorkspace('review');
                  }
                }}
                className="inline-flex h-full items-center gap-1.5 px-2.5 text-xs font-semibold transition"
                style={{
                  backgroundColor:
                    activeWorkspace === 'review' ? 'var(--surface)' : 'transparent',
                  color:
                    activeWorkspace === 'review' ? 'var(--text)' : 'var(--text-muted)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>{lang === 'es' ? 'Análisis' : 'Review'}</span>
              </button>
              <button
                type="button"
                aria-current={activeWorkspace === 'notebook' ? 'page' : undefined}
                onClick={() => {
                  setImportMistakeNotice(null);
                  setActiveWorkspace('notebook');
                }}
                className="relative inline-flex h-full items-center gap-1.5 px-2.5 text-xs font-semibold transition"
                style={{
                  backgroundColor:
                    activeWorkspace === 'notebook' ? 'var(--surface)' : 'transparent',
                  color:
                    activeWorkspace === 'notebook' ? 'var(--text)' : 'var(--text-muted)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <BookMarked className="h-3.5 w-3.5" />
                <span>{lang === 'es' ? 'Cuaderno' : 'Notebook'}</span>
                {dueMistakeCount > 0 && (
                  <span
                    className="font-mono-num inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    {dueMistakeCount > 9 ? '9+' : dueMistakeCount}
                  </span>
                )}
              </button>
            </nav>

            <span className="hidden h-5 w-px shrink-0 md:inline-block" style={{ backgroundColor: 'var(--border)' }} />

            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="hidden min-w-0 items-center gap-1.5 text-left text-sm transition hover:opacity-80 md:flex"
              aria-label={t.importModal.title}
            >
              <span className="truncate font-medium">
                {game.opening?.name || `${game.white.name} vs ${game.black.name}`}
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
            </button>

            {game.url && (game.source === 'lichess' || game.source === 'chesscom') && (
              <a
                href={game.url}
                target="_blank"
                rel="noreferrer"
                className="hidden shrink-0 items-center gap-1 text-xs transition hover:underline xl:inline-flex"
                style={{ color: 'var(--text-muted)' }}
              >
                {game.source === 'chesscom' ? 'Chess.com' : t.header.lichessLink}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>

          {/* Right: Latest game + Full analyze + AI Key + Settings Popover */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LatestGamePopover
              lang={lang}
              profile={watchProfile}
              loading={latestLoading}
              error={latestError}
              notice={latestNotice}
              pendingGameTitle={
                pendingAutoGame
                  ? `${pendingAutoGame.game.white.name} vs ${pendingAutoGame.game.black.name}`
                  : null
              }
              onUpdateProfile={handleUpdateWatchProfile}
              onFetchLatest={(override) => void handleFetchLatestGame(override)}
              onLoadPendingGame={() => {
                if (pendingAutoGame) {
                  loadFetchedLatestGame(pendingAutoGame, true);
                }
              }}
              onClearNotice={() => setLatestNotice(null)}
            />

            {activeWorkspace === 'review' && (
              <button
                onClick={handleRunFullAnalysis}
                className="inline-flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85 sm:px-3"
                style={{
                  backgroundColor:
                    fullAnalysisProgress || hasUnanalyzedMoves
                      ? 'var(--accent-soft)'
                      : 'var(--surface-2)',
                  color:
                    fullAnalysisProgress || hasUnanalyzedMoves
                      ? 'var(--highlight)'
                      : 'var(--text)',
                  border:
                    fullAnalysisProgress || hasUnanalyzedMoves
                      ? '1px solid var(--border-strong)'
                      : '1px solid transparent',
                  borderRadius: 'var(--radius)',
                }}
                title={t.header.analyzeTitle}
                aria-label={t.header.analyzeTitle}
              >
                {fullAnalysisProgress ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span className="font-mono-num">
                      {fullAnalysisProgress.completed}/{fullAnalysisProgress.total}
                    </span>
                    <Square className="h-3 w-3 fill-current" />
                  </>
                ) : (
                  <>
                    <Cpu className="h-4 w-4" />
                    <span className="hidden sm:inline">
                      {hasUnanalyzedMoves ? t.header.analyze : t.header.stockfish}
                    </span>
                  </>
                )}
              </button>
            )}

            <button
              onClick={() => setSettingsOpen(true)}
              className="relative inline-flex h-9 w-9 items-center justify-center transition hover:opacity-80"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
              title={t.header.aiSettingsTitle}
              aria-label={t.header.aiSettingsTitle}
            >
              <KeyRound className="h-4 w-4" />
              <span
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full"
                style={{
                  backgroundColor: isAIConfigured ? 'var(--status-ok)' : 'var(--status-warn)',
                }}
              />
            </button>

            {/* Lichess-style Settings Dropdown / Popover */}
            <div ref={settingsMenuRef} className="relative">
              <button
                onClick={() => setPopoverOpen((o) => !o)}
                className="inline-flex h-9 w-9 items-center justify-center transition hover:opacity-80"
                style={{
                  backgroundColor: popoverOpen ? 'var(--accent)' : 'var(--surface-2)',
                  color: popoverOpen ? 'var(--accent-fg)' : 'var(--text)',
                  borderRadius: 'var(--radius)',
                }}
                title={t.header.menuTitle}
                aria-label={t.header.menuTitle}
                aria-expanded={popoverOpen}
                aria-haspopup="dialog"
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>

              <SettingsPopover
                open={popoverOpen}
                onClose={() => setPopoverOpen(false)}
                containerRef={settingsMenuRef}
                lang={lang}
                onLanguageChange={handleLanguageChange}
                theme={theme}
                onThemeChange={setTheme}
                prefs={prefs}
                onPrefsChange={handlePrefsChange}
                maia3Status={maia3Status}
                onClearMaia3Cache={() => {
                  handlePrefsChange({ ...prefs, maia3Enabled: false });
                  setMaiaPredByFen(null);
                  void clearMaia3Cache();
                }}
                isAIConfigured={isAIConfigured}
                onOpenAiSettings={() => setSettingsOpen(true)}
              />
            </div>
          </div>
        </div>

        {/* Mobile Row 2 (< md): Workspace switcher + clickable active game / import selector */}
        <div
          className="flex items-center justify-between gap-2 px-3 py-1.5 md:hidden"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          <nav
            aria-label={lang === 'es' ? 'Vistas principales' : 'Primary workspaces'}
            className="inline-flex h-8 shrink-0 items-center p-0.5"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
            }}
          >
            <button
              type="button"
              aria-current={activeWorkspace === 'review' ? 'page' : undefined}
              onClick={() => {
                if (activeWorkspace === 'review') {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                } else {
                  setActiveWorkspace('review');
                }
              }}
              className="inline-flex h-full items-center gap-1 px-2 text-xs font-semibold transition"
              style={{
                backgroundColor:
                  activeWorkspace === 'review' ? 'var(--surface)' : 'transparent',
                color:
                  activeWorkspace === 'review' ? 'var(--text)' : 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>{lang === 'es' ? 'Análisis' : 'Review'}</span>
            </button>
            <button
              type="button"
              aria-current={activeWorkspace === 'notebook' ? 'page' : undefined}
              onClick={() => {
                setImportMistakeNotice(null);
                setActiveWorkspace('notebook');
              }}
              className="relative inline-flex h-full items-center gap-1 px-2 text-xs font-semibold transition"
              style={{
                backgroundColor:
                  activeWorkspace === 'notebook' ? 'var(--surface)' : 'transparent',
                color:
                  activeWorkspace === 'notebook' ? 'var(--text)' : 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              <BookMarked className="h-3.5 w-3.5" />
              <span>{lang === 'es' ? 'Cuaderno' : 'Notebook'}</span>
              {dueMistakeCount > 0 && (
                <span
                  className="font-mono-num inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                  }}
                >
                  {dueMistakeCount > 9 ? '9+' : dueMistakeCount}
                </span>
              )}
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex h-8 min-w-0 flex-1 items-center justify-end gap-1.5 px-2 text-right text-xs font-medium transition hover:opacity-80"
            style={{
              backgroundColor: 'var(--surface-2)',
              color: 'var(--text)',
              borderRadius: 'var(--radius)',
            }}
            aria-label={t.importModal.title}
            title={t.importModal.title}
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span className="truncate">
              {game.opening?.name || `${game.white.name} vs ${game.black.name}`}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>

        {fullAnalysisProgress && (
          <div className="h-0.5 w-full" style={{ backgroundColor: 'var(--surface-2)' }}>
            <div
              className="h-full transition-[width] duration-150"
              style={{
                backgroundColor: 'var(--highlight)',
                width: `${Math.round(
                  (fullAnalysisProgress.completed / Math.max(1, fullAnalysisProgress.total)) * 100
                )}%`,
              }}
            />
          </div>
        )}
      </header>

      {/* Expanded 2-column Lichess-inspired workspace (locked cleanly to viewport on desktop) */}
      <main
        className={`mx-auto grid w-full max-w-[1720px] flex-1 min-h-0 grid-cols-1 items-start gap-4 px-3 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3 lg:grid-cols-[auto_minmax(420px,1fr)] lg:items-stretch lg:gap-6 lg:overflow-hidden lg:pb-3 ${
          activeWorkspace === 'review' ? '' : 'hidden'
        }`}
      >
        <section
          ref={boardSectionRef}
          className="flex scroll-mt-[104px] justify-center lg:h-full lg:min-h-0 lg:scroll-mt-0 lg:items-center lg:justify-start"
        >
          <ChessBoardPanel
            lang={lang}
            game={game}
            currentPly={currentPly}
            currentMove={currentMove}
            displayFen={displayFen}
            displayScore={displayScore}
            liveEngineLines={boardLiveLines}
            isEngineThinking={isEngineThinking}
            arrowCount={prefs.engineEnabled ? prefs.arrowCount : 0}
            hoveredPvUci={hoveredPvUci}
            coachShapes={coachShapes}
            hoverAnnotation={hoverAnnotation}
            drillView={drillView}
            highlightStyle={prefs.highlightStyle}
            notationStyle={prefs.notationStyle}
            showCoordinates={prefs.showCoordinates}
            showQualityBadges={prefs.showQualityBadges}
            orientation={orientation}
            whiteAccuracy={whiteAccuracy}
            blackAccuracy={blackAccuracy}
            overlayPreview={overlayPreview}
            pendingPromotion={pendingPromotion}
            onChoosePromotion={handleChoosePromotion}
            onCancelPromotion={() => setPendingPromotion(null)}
            onUserMove={handleUserMove}
            onExitOverlay={handleExitOverlay}
            onAskAboutWhatIf={handleAskAboutWhatIf}
            onGoToPly={handleGoToPly}
            onNextKeyMoment={handleNextKeyMoment}
            onFlipBoard={handleFlipBoard}
          />
        </section>

        <section className="min-h-[540px] lg:h-full lg:min-h-0">
          {drillSession ? (
            <DrillPanel
              lang={lang}
              notationStyle={prefs.notationStyle}
              noHintMode={drillSession.noHintMode}
              stepCurrent={Math.floor(drillSession.pvPlyIndex / 2) + 1}
              stepTotal={drillSession.playerMoveTarget}
              entry={drillSession.queue[drillSession.index]}
              index={drillSession.index}
              total={drillSession.queue.length}
              status={drillSession.status}
              checking={drillSession.checking}
              feedback={drillSession.feedback}
              hintVisible={drillSession.hintVisible}
              onShowHint={() =>
                setDrillSession((prev) => (prev ? { ...prev, hintVisible: true } : null))
              }
              onRevealSolution={handleDrillReveal}
              onNext={handleDrillNext}
              onExit={handleExitDrill}
            />
          ) : (
            <ReviewPanel
              lang={lang}
              isDarkTheme={THEMES[theme].isDark}
              game={game}
              currentPly={currentPly}
              currentMove={currentMove}
              displayFen={displayFen}
              displayScore={displayScore}
              liveEngineLines={boardLiveLines}
              isEngineThinking={isEngineThinking}
              prefs={prefs}
              onToggleEngine={(engineEnabled) =>
                handlePrefsChange({ ...prefs, engineEnabled })
              }
              onOpenPopoverSettings={() => setPopoverOpen((o) => !o)}
              onHoverPvMove={setHoveredPvUci}
              onHoverNotation={setHoveredNotation}
              aiConfig={aiConfig}
              messages={currentMessages}
              coachStatus={coachStatus}
              coachToolLabel={coachToolLabel}
              streamingMessageId={streamingMessageId}
              coachError={coachError}
              activeStepKey={activeStepKey}
              isCurrentMoveSaved={isCurrentMoveSaved}
              isSavingMistake={isSavingMistake}
              onSaveCurrentMove={() => void handleSaveCurrentMoveToNotebook()}
              onSelectPly={(ply) => {
                handleGoToPly(ply);
                scrollBoardIntoViewOnMobile();
              }}
              onPreviewPvStep={(fenStart, pvUci, stepIndex, score) => {
                handlePreviewPvStep(fenStart, pvUci, stepIndex, score);
                scrollBoardIntoViewOnMobile();
              }}
              onActivateCoachStep={(stepKey, steps, index, bundle) => {
                handleActivateCoachStep(stepKey, steps, index, bundle);
                scrollBoardIntoViewOnMobile();
              }}
              onShowAnnotations={(arrows, squares) => {
                handleShowAnnotations(arrows, squares);
                scrollBoardIntoViewOnMobile();
              }}
              onExplainMove={handleExplainMove}
              onRetryMove={() => void handleRetryCurrentMove()}
              isPreparingRetry={isPreparingRetry}
              onCopyPrompt={handleCopyPrompt}
              onSendQuestion={(q) => void handleSendQuestion(q)}
              onRetryLastMessage={handleRetryLastMessage}
              onStopStreaming={stopCoachStream}
              onClearChat={() => {
                clearCoachOverlay();
                setChatsByKey((prev) => ({
                  ...prev,
                  [chatKey]: [],
                }));
              }}
              onQuickChangeModel={(nextModel) => {
                setAiConfig((prev) => {
                  const updated = { ...prev, model: nextModel };
                  saveAIConfig(updated);
                  return updated;
                });
                setCoachError(null);
              }}
              onToggleCoachMode={(coachMode) =>
                handlePrefsChange({ ...prefs, coachMode })
              }
              onCompareCandidates={(a, b) => void handleCompareCandidates(a, b)}
              onOpenAiSettings={() => setSettingsOpen(true)}
              gameReportText={gameReportById[game.id] ?? ''}
              gameReportLoading={gameReportLoading}
              onGenerateGameReport={() => void handleGenerateGameReport()}
              humanLens={currentHumanLens}
              maia3Status={maia3Status}
              syzygy={currentSyzygy}
            />
          )}
        </section>
      </main>

      {/* Full-width Notebook & Multi-Game Scanner workspace tab */}
      <NotebookView
        lang={lang}
        notationStyle={prefs.notationStyle}
        defaultScanPlatform={watchProfile.platform}
        defaultScanUsername={watchProfile.username}
        visible={activeWorkspace === 'notebook'}
        subTab={notebookSubTab}
        onSubTabChange={setNotebookSubTab}
        selectedTag={notebookSelectedTag}
        onSelectedTagChange={setNotebookSelectedTag}
        notebook={notebook}
        isImportingGame={isImportingMistakes}
        importNotice={importMistakeNotice}
        targetElo={aiConfig.playerElo}
        maia3Enabled={prefs.maia3Enabled}
        maia3Status={maia3Status}
        onImportGameMistakes={() => void handleImportGameMistakes()}
        onSaveScannedEntries={async (entries) => {
          const updated = await saveMistakeEntries(entries);
          setNotebook(updated);
        }}
        onStartDrill={handleStartDrill}
        onStartNoHintDrill={handleStartNoHintDrill}
        onOpenPositionInReview={handleOpenMistakeInReview}
        onDeleteEntry={(id) => void deleteMistakeEntry(id).then(setNotebook)}
      />

      <ImportModal
        lang={lang}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onGameLoaded={handleGameLoaded}
        onUsernameSearched={(platform, searchedUser) => {
          if (!watchProfile.username.trim()) {
            handleUpdateWatchProfile({
              platform,
              username: searchedUser,
              autoWatch: watchProfile.autoWatch,
            });
          }
        }}
      />

      <AISettingsModal
        lang={lang}
        open={settingsOpen}
        config={aiConfig}
        onSave={(next) => {
          setAiConfig(next);
          saveAIConfig(next);
          if (next.language !== lang) {
            setLang(next.language);
            applyLanguageToDocument(next.language);
            saveLanguage(next.language);
          }
          setCoachError(null);
        }}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}

export default App;
