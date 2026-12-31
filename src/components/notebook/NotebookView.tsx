import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookMarked,
  Check,
  Clock,
  Download,
  FolderOpen,
  Loader2,
  Play,
  Radar,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import type { MistakeEntry, NotebookSnapshot } from '../../notebook/types';
import { computePatternStats, isMistakeDueForReview } from '../../notebook/notebookStore';
import {
  scanRecentGames,
  type BatchScanProgress,
  type BatchScanReport,
  type ScanPlatform,
} from '../../engine/batchScanner';
import type { Maia3Status } from '../../engine/maia3';
import { MiniBoardPreview } from '../board/MiniBoardPreview';
import { MoveQualityBadge } from '../board/MoveQualityBadge';
import { TRANSLATIONS, type Language } from '../../config/i18n';

interface NotebookViewProps {
  lang: Language;
  visible: boolean;
  notebook: NotebookSnapshot;
  isImportingGame: boolean;
  importNotice: string | null;
  targetElo: number;
  maia3Enabled: boolean;
  maia3Status?: Maia3Status;
  onImportGameMistakes: () => void;
  onSaveScannedEntries: (entries: MistakeEntry[]) => Promise<void>;
  onStartDrill: (entries: MistakeEntry[]) => void;
  onOpenPositionInReview: (entry: MistakeEntry) => void;
  onDeleteEntry: (id: string) => void;
}

type NotebookSubTab = 'saved' | 'scanner';
type SideFilter = 'all' | 'w' | 'b';
type StatusFilter = 'all' | 'due';

export function NotebookView({
  lang,
  visible,
  notebook,
  isImportingGame,
  importNotice,
  targetElo,
  maia3Enabled,
  maia3Status,
  onImportGameMistakes,
  onSaveScannedEntries,
  onStartDrill,
  onOpenPositionInReview,
  onDeleteEntry,
}: NotebookViewProps) {
  const t = TRANSLATIONS[lang];
  const [subTab, setSubTab] = useState<NotebookSubTab>('saved');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sideFilter, setSideFilter] = useState<SideFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Multi-game scanner state (preserved across Review <-> Notebook switches!)
  const [scanPlatform, setScanPlatform] = useState<ScanPlatform>('lichess');
  const [scanUsername, setScanUsername] = useState('');
  const [scanCount, setScanCount] = useState<15 | 20 | 25>(15);
  const [scanUseMaia3, setScanUseMaia3] = useState<boolean>(maia3Enabled);
  const [scanRequestedMaia3, setScanRequestedMaia3] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<BatchScanProgress | null>(null);
  const [scanReport, setScanReport] = useState<BatchScanReport | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [savingScan, setSavingScan] = useState(false);
  const [savedScanCount, setSavedScanCount] = useState<number | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  const handleStopScan = () => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    setScanProgress(null);
  };

  useEffect(() => {
    setScanUseMaia3(maia3Enabled);
  }, [maia3Enabled]);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
    };
  }, []);

  const patternStats = useMemo(
    () => computePatternStats(notebook.entries),
    [notebook.entries]
  );

  const dueEntries = useMemo(
    () => notebook.entries.filter((e) => isMistakeDueForReview(e)),
    [notebook.entries]
  );

  const profileStats = useMemo(() => {
    const entries = notebook.entries;
    const totalAttempts = entries.reduce((s, e) => s + e.practiceAttempts, 0);
    const totalSolved = entries.reduce((s, e) => s + e.practiceSolved, 0);
    const solveRate =
      totalAttempts > 0 ? Math.round((totalSolved / totalAttempts) * 100) : null;
    const avgLoss =
      entries.length > 0
        ? (entries.reduce((s, e) => s + e.winProbLoss, 0) / entries.length).toFixed(1)
        : null;

    const phases: Array<{
      id: 'opening' | 'middlegame' | 'endgame';
      count: number;
      pct: number;
    }> = (['opening', 'middlegame', 'endgame'] as const).map((phase) => {
      const count = entries.filter((e) => e.phase === phase).length;
      return {
        id: phase,
        count,
        pct: entries.length > 0 ? Math.round((count / entries.length) * 100) : 0,
      };
    });

    return { solveRate, avgLoss, phases };
  }, [notebook.entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notebook.entries.filter((e) => {
      if (selectedTag) {
        const target = selectedTag.toLowerCase();
        if (!e.tags.some((tag) => tag.trim().toLowerCase() === target)) return false;
      }
      if (sideFilter !== 'all' && e.side !== sideFilter) return false;
      if (statusFilter === 'due' && !isMistakeDueForReview(e)) return false;
      if (q) {
        const haystack = `${e.opening ?? ''} ${e.gameTitle} ${e.playedSan} ${e.bestMoveSan} ${e.headline} ${e.tags.join(' ')}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [notebook.entries, selectedTag, sideFilter, statusFilter, searchQuery]);

  const filteredDueEntries = useMemo(
    () => filteredEntries.filter((e) => isMistakeDueForReview(e)),
    [filteredEntries]
  );

  const isScanning = scanProgress !== null && scanProgress.stage !== 'done';

  const handleRunScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isScanning) {
      handleStopScan();
      return;
    }
    const clean = scanUsername.trim();
    if (!clean) {
      setScanError(
        lang === 'es'
          ? 'Introduce un nombre de usuario para escanear.'
          : 'Enter a username to scan.'
      );
      return;
    }

    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setScanError(null);
    setScanReport(null);
    setSavedScanCount(null);
    setScanRequestedMaia3(scanUseMaia3);

    try {
      const report = await scanRecentGames({
        platform: scanPlatform,
        username: clean,
        count: scanCount,
        targetElo,
        useMaia3: scanUseMaia3,
        lang,
        signal: controller.signal,
        onProgress: setScanProgress,
      });
      if (!controller.signal.aborted) {
        setScanReport(report);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setScanError(err instanceof Error ? err.message : t.errors.stockfishAnalysisError);
      }
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null;
      setScanProgress(null);
    }
  };

  const handleSaveScanToNotebook = async () => {
    if (!scanReport || scanReport.topEntries.length === 0 || savingScan || savedScanCount !== null) {
      return;
    }
    setSavingScan(true);
    try {
      await onSaveScannedEntries(scanReport.topEntries);
      setSavedScanCount(scanReport.topEntries.length);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : t.errors.stockfishAnalysisError);
    } finally {
      setSavingScan(false);
    }
  };

  const launchDrillSafely = (entries: MistakeEntry[]) => {
    // Stop any running background StockfishPool scan before entering Drill mode
    if (isScanning) handleStopScan();
    onStartDrill(entries);
  };

  return (
    <div
      className={`mx-auto flex w-full max-w-[1720px] flex-1 min-h-0 flex-col px-4 py-4 sm:px-6 lg:h-full lg:overflow-hidden ${
        visible ? '' : 'hidden'
      }`}
    >
      {/* Top workspace header + sub-view switcher */}
      <div
        className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3 pb-3"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <BookMarked className="h-5 w-5 shrink-0" style={{ color: 'var(--highlight)' }} />
            <h1 className="font-display text-2xl leading-none font-semibold tracking-tight">
              {t.notebook.title}
            </h1>
            <span
              className="font-mono-num inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              <FolderOpen className="h-3 w-3" />
              {notebook.storageMode === 'filesystem' && notebook.notebookPath
                ? t.notebook.storageFs(notebook.notebookPath)
                : t.notebook.storageBrowser}
            </span>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.notebook.subtitle}
          </p>
        </div>

        {/* Sub-view segmented tabs */}
        <div
          role="tablist"
          aria-label={t.notebook.title}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              setSubTab((prev) => (prev === 'saved' ? 'scanner' : 'saved'));
            }
          }}
          className="inline-flex p-1"
          style={{
            backgroundColor: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
          }}
        >
          <button
            id="caissa-notebook-view-tab-saved"
            type="button"
            role="tab"
            aria-selected={subTab === 'saved'}
            aria-controls="caissa-notebook-view-panel-saved"
            onClick={() => setSubTab('saved')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold transition"
            style={{
              backgroundColor: subTab === 'saved' ? 'var(--surface)' : 'transparent',
              color: subTab === 'saved' ? 'var(--text)' : 'var(--text-muted)',
              borderRadius: 'var(--radius)',
            }}
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span>
              {lang === 'es'
                ? `Mis errores y patrones (${notebook.entries.length})`
                : `My mistakes & patterns (${notebook.entries.length})`}
            </span>
          </button>
          <button
            id="caissa-notebook-view-tab-scanner"
            type="button"
            role="tab"
            aria-selected={subTab === 'scanner'}
            aria-controls="caissa-notebook-view-panel-scanner"
            onClick={() => setSubTab('scanner')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold transition"
            style={{
              backgroundColor: subTab === 'scanner' ? 'var(--surface)' : 'transparent',
              color: subTab === 'scanner' ? 'var(--text)' : 'var(--text-muted)',
              borderRadius: 'var(--radius)',
            }}
          >
            <Radar className="h-3.5 w-3.5" />
            <span>
              {lang === 'es' ? 'Escáner de partidas (15–25)' : 'Multi-game scanner (15–25)'}
            </span>
          </button>
        </div>
      </div>

      {/* SUB-VIEW 1: SAVED MISTAKES & PATTERNS (Full-width 2-column workspace) */}
      {subTab === 'saved' ? (
        <div
          id="caissa-notebook-view-panel-saved"
          role="tabpanel"
          aria-labelledby="caissa-notebook-view-tab-saved"
          className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[330px_minmax(0,1fr)]"
        >
          {/* Left column: Profile KPIs, Phase bars, Pattern filters & Actions */}
          <aside className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
            {/* Primary Actions Card */}
            <div
              className="space-y-2.5 p-4"
              style={{
                backgroundColor: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-lg)',
              }}
            >
              {filteredEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const queue =
                      filteredDueEntries.length > 0 ? filteredDueEntries : filteredEntries;
                    launchDrillSafely(queue);
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Play className="h-3.5 w-3.5" />
                  {filteredDueEntries.length > 0
                    ? t.notebook.drillDueBtn(filteredDueEntries.length)
                    : t.notebook.drillAllBtn(filteredEntries.length)}
                </button>
              )}

              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  disabled={isImportingGame}
                  onClick={onImportGameMistakes}
                  className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium transition hover:opacity-85 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  {isImportingGame ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {isImportingGame
                    ? t.notebook.importingMistakes
                    : t.notebook.importGameMistakesBtn}
                </button>

                <button
                  type="button"
                  onClick={() => setSubTab('scanner')}
                  className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold transition hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--highlight)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <Radar className="h-3.5 w-3.5" />
                  {lang === 'es' ? 'Escanear últimas 15–25 partidas' : 'Scan last 15–25 games'}
                </button>
              </div>

              {importNotice && (
                <p className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {importNotice}
                </p>
              )}
            </div>

            {/* Profile KPIs */}
            <div className="grid grid-cols-2 gap-2.5">
              {[
                {
                  label: lang === 'es' ? 'Guardados' : 'Logged',
                  value: String(notebook.entries.length),
                },
                {
                  label: lang === 'es' ? 'Pendientes hoy' : 'Due today',
                  value: String(dueEntries.length),
                  highlight: dueEntries.length > 0,
                },
                {
                  label: lang === 'es' ? 'Acierto Drills' : 'Drill solve rate',
                  value: profileStats.solveRate !== null ? `${profileStats.solveRate}%` : '—',
                },
                {
                  label: lang === 'es' ? 'Caída media' : 'Avg Win% drop',
                  value: profileStats.avgLoss !== null ? `−${profileStats.avgLoss}%` : '—',
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-3"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                  }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {stat.label}
                  </div>
                  <div
                    className="font-mono-num mt-0.5 text-xl font-bold"
                    style={{ color: stat.highlight ? 'var(--highlight)' : 'var(--text)' }}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Phase distribution */}
            {notebook.entries.length > 0 && (
              <div
                className="space-y-2.5 p-4"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <div
                  className="font-mono-num text-[10px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {lang === 'es' ? 'Distribución por fase' : 'Mistakes by phase'}
                </div>
                <div className="space-y-2">
                  {profileStats.phases.map((p) => (
                    <div key={p.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span>{t.phases[p.id]}</span>
                        <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {p.count} ({p.pct}%)
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--surface-2)' }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${p.pct}%`,
                            backgroundColor: 'var(--highlight)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recurring pattern filters */}
            {patternStats.length > 0 && (
              <div
                className="space-y-2.5 p-4"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <div
                  className="font-mono-num text-[10px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.notebook.patternsHeading}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTag(null)}
                    className="font-mono-num px-2.5 py-1 text-xs font-semibold transition"
                    style={{
                      backgroundColor:
                        selectedTag === null ? 'var(--accent)' : 'var(--surface-2)',
                      color: selectedTag === null ? 'var(--accent-fg)' : 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {t.notebook.allPatternsBtn} ({notebook.entries.length})
                  </button>
                  {patternStats.slice(0, 12).map((stat) => {
                    const active = selectedTag?.toLowerCase() === stat.tag.toLowerCase();
                    return (
                      <button
                        key={stat.tag}
                        type="button"
                        onClick={() => setSelectedTag(active ? null : stat.tag)}
                        className="font-mono-num inline-flex items-center gap-1.5 px-2.5 py-1 text-xs transition"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'var(--surface-2)',
                          color: active ? 'var(--accent-fg)' : 'var(--text)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        <span className="font-semibold">{stat.tag}</span>
                        <span className="opacity-75">
                          {stat.count}× · −{stat.avgWinLoss}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>

          {/* Right column: Search/Filters + Spacious Mistake Card Grid */}
          <section className="flex min-h-0 flex-col gap-3">
            {/* Search & quick filter toolbar */}
            {notebook.entries.length > 0 && (
              <div
                className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 p-3"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <div className="relative min-w-[200px] flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label={
                      lang === 'es'
                        ? 'Buscar por apertura, jugada o etiqueta'
                        : 'Filter by opening, move, or tag'
                    }
                    placeholder={
                      lang === 'es'
                        ? 'Buscar por apertura, jugada o etiqueta…'
                        : 'Filter by opening, move, or tag…'
                    }
                    className="w-full py-1.5 pr-3 pl-8 text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Side filter */}
                  <div
                    className="inline-flex p-0.5 text-xs"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {(
                      [
                        { id: 'all', label: lang === 'es' ? 'Ambos' : 'Both' },
                        { id: 'w', label: lang === 'es' ? 'Blancas' : 'White' },
                        { id: 'b', label: lang === 'es' ? 'Negras' : 'Black' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={sideFilter === opt.id}
                        onClick={() => setSideFilter(opt.id)}
                        className="px-2.5 py-1 text-[11px] font-medium transition"
                        style={{
                          backgroundColor:
                            sideFilter === opt.id ? 'var(--surface)' : 'transparent',
                          color: sideFilter === opt.id ? 'var(--text)' : 'var(--text-muted)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Status filter */}
                  <div
                    className="inline-flex p-0.5 text-xs"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {(
                      [
                        { id: 'all', label: lang === 'es' ? 'Todos' : 'All' },
                        { id: 'due', label: lang === 'es' ? 'Pendientes' : 'Due' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={statusFilter === opt.id}
                        onClick={() => setStatusFilter(opt.id)}
                        className="px-2.5 py-1 text-[11px] font-medium transition"
                        style={{
                          backgroundColor:
                            statusFilter === opt.id ? 'var(--surface)' : 'transparent',
                          color: statusFilter === opt.id ? 'var(--text)' : 'var(--text-muted)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Cards area */}
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {notebook.entries.length === 0 ? (
                <div
                  className="flex h-full min-h-[340px] flex-col items-center justify-center p-10 text-center"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                  }}
                >
                  <BookMarked
                    className="mb-3 h-9 w-9 opacity-60"
                    style={{ color: 'var(--highlight)' }}
                  />
                  <h2 className="font-display text-xl font-semibold">{t.notebook.emptyTitle}</h2>
                  <p
                    className="mt-2 max-w-md text-xs leading-relaxed"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t.notebook.emptyDesc}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSubTab('scanner')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold transition hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-fg)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <Radar className="h-3.5 w-3.5" />
                      {lang === 'es'
                        ? 'Escanear mis últimas 15–25 partidas'
                        : 'Scan my last 15–25 games'}
                    </button>
                    <button
                      type="button"
                      disabled={isImportingGame}
                      onClick={onImportGameMistakes}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium transition hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--surface-2)',
                        color: 'var(--text)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t.notebook.importGameMistakesBtn}
                    </button>
                  </div>
                </div>
              ) : filteredEntries.length === 0 ? (
                <div
                  className="p-10 text-center text-xs"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {lang === 'es'
                    ? 'Ningún error coincide con los filtros actuales.'
                    : 'No mistakes match the current filters.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                  {filteredEntries.map((entry) => {
                    const due = isMistakeDueForReview(entry);
                    const moveLabel = `${entry.moveNumber}${entry.side === 'w' ? '.' : '...'}${entry.playedSan}`;
                    return (
                      <article
                        key={entry.id}
                        className="flex items-start gap-3.5 p-3.5"
                        style={{
                          backgroundColor: 'var(--surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius-lg)',
                        }}
                      >
                        <MiniBoardPreview
                          fen={entry.fenBefore}
                          orientation={entry.side}
                          size={96}
                        />

                        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <MoveQualityBadge
                                quality={entry.quality}
                                size="sm"
                                label={t.qualities[entry.quality].label}
                              />
                              <span className="font-mono-num text-sm font-bold">{moveLabel}</span>
                              <span
                                className="font-mono-num text-xs"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {t.notebook.betterLabel}{' '}
                                <strong style={{ color: 'var(--text)' }}>
                                  {entry.bestMoveSan}
                                </strong>
                              </span>
                              <span
                                className="font-mono-num text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                ({entry.evalBefore} → {entry.evalAfter})
                              </span>
                              {due ? (
                                <span
                                  className="font-mono-num px-1.5 py-0.5 text-[10px] font-bold uppercase"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    color: 'var(--highlight)',
                                    borderRadius: 'var(--radius)',
                                  }}
                                >
                                  {t.notebook.dueBadge}
                                </span>
                              ) : (
                                <span
                                  className="font-mono-num text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {t.notebook.solvedBadge(
                                    entry.practiceSolved,
                                    entry.practiceAttempts
                                  )}
                                </span>
                              )}
                            </div>

                            <p
                              className="text-xs leading-relaxed"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {entry.headline}
                            </p>

                            <div
                              className="flex flex-wrap items-center gap-1.5 text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <span>{entry.opening || entry.gameTitle}</span>
                              <span>·</span>
                              <span>{t.phases[entry.phase]}</span>
                              {entry.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="font-mono-num px-1.5 py-0.5 text-[10px]"
                                  style={{
                                    backgroundColor: 'var(--surface-2)',
                                    color: 'var(--text)',
                                    border: '1px solid var(--border)',
                                    borderRadius: 'var(--radius)',
                                  }}
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => launchDrillSafely([entry])}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--accent)',
                                  color: 'var(--accent-fg)',
                                  borderRadius: 'var(--radius)',
                                }}
                              >
                                <Play className="h-3 w-3" />
                                {t.notebook.practiceBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenPositionInReview(entry)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--surface-2)',
                                  color: 'var(--text)',
                                  border: '1px solid var(--border)',
                                  borderRadius: 'var(--radius)',
                                }}
                              >
                                <ArrowUpRight className="h-3 w-3" />
                                {lang === 'es' ? 'Analizar' : 'Analyze'}
                              </button>
                            </div>

                            {confirmDeleteId === entry.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    onDeleteEntry(entry.id);
                                  }}
                                  className="px-2 py-1 text-xs font-semibold transition hover:opacity-90"
                                  style={{
                                    backgroundColor: 'var(--status-error-bg)',
                                    color: 'var(--status-error-fg)',
                                    borderRadius: 'var(--radius)',
                                  }}
                                >
                                  {lang === 'es' ? 'Borrar' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 text-xs transition hover:opacity-75"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {t.settingsModal.cancel}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(entry.id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded transition hover:opacity-75"
                                style={{ color: 'var(--text-muted)' }}
                                title={t.notebook.deleteTitle}
                                aria-label={t.notebook.deleteTitle}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* SUB-VIEW 2: MULTI-GAME BATCH SCANNER (Full-width 2-column workspace) */
        <div
          id="caissa-notebook-view-panel-scanner"
          role="tabpanel"
          aria-labelledby="caissa-notebook-view-tab-scanner"
          className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[410px_minmax(0,1fr)]"
        >
          {/* Left column: Scanner controls + Diagnostics */}
          <aside className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
            <form
              onSubmit={(e) => void handleRunScan(e)}
              className="space-y-3.5 p-4"
              style={{
                backgroundColor: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-lg)',
              }}
            >
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {lang === 'es'
                  ? 'Escanea en lote tus últimas 15–25 partidas con Stockfish paralelo + caché IndexedDB para diagnosticar tus fugas reales por fase, apertura y reloj.'
                  : 'Batch-scan your last 15–25 games with parallel Stockfish workers + IndexedDB cache to diagnose recurring phase, opening, and clock leaks.'}
              </p>

              {/* Platform + Game count */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex p-0.5"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  {(['lichess', 'chesscom'] as const).map((plat) => {
                    const active = scanPlatform === plat;
                    return (
                      <button
                        key={plat}
                        type="button"
                        disabled={isScanning}
                        aria-pressed={active}
                        onClick={() => setScanPlatform(plat)}
                        className="px-3 py-1 text-xs font-semibold transition"
                        style={{
                          backgroundColor: active ? 'var(--surface)' : 'transparent',
                          color: active ? 'var(--text)' : 'var(--text-muted)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        {plat === 'lichess' ? 'Lichess' : 'Chess.com'}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {lang === 'es' ? 'Partidas:' : 'Games:'}
                  </span>
                  {([15, 20, 25] as const).map((n) => {
                    const active = scanCount === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={isScanning}
                        aria-pressed={active}
                        onClick={() => setScanCount(n)}
                        className="font-mono-num px-2.5 py-1 text-xs font-semibold transition"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'var(--surface-2)',
                          color: active ? 'var(--accent-fg)' : 'var(--text)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Username + Scan button */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={scanUsername}
                  disabled={isScanning}
                  onChange={(e) => setScanUsername(e.target.value)}
                  aria-label={
                    scanPlatform === 'lichess'
                      ? lang === 'es'
                        ? 'Usuario de Lichess'
                        : 'Lichess username'
                      : lang === 'es'
                        ? 'Usuario de Chess.com'
                        : 'Chess.com username'
                  }
                  placeholder={
                    scanPlatform === 'lichess'
                      ? lang === 'es'
                        ? 'Usuario de Lichess (ej. DrNykterstein)'
                        : 'Lichess username (e.g. DrNykterstein)'
                      : lang === 'es'
                        ? 'Usuario de Chess.com (ej. Hikaru)'
                        : 'Chess.com username (e.g. Hikaru)'
                  }
                  className="flex-1 px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius)',
                  }}
                />
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
                  style={{
                    backgroundColor: isScanning ? 'var(--status-error-bg)' : 'var(--accent)',
                    color: isScanning ? 'var(--status-error-fg)' : 'var(--accent-fg)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  {isScanning ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" />
                      {t.review.stop}
                    </>
                  ) : (
                    <>
                      <Radar className="h-3.5 w-3.5" />
                      {lang === 'es' ? 'Escanear' : 'Scan'}
                    </>
                  )}
                </button>
              </div>

              <label
                className="flex cursor-pointer items-center gap-2 text-xs select-none"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={scanUseMaia3}
                  disabled={isScanning}
                  onChange={(e) => setScanUseMaia3(e.target.checked)}
                  style={{ accentColor: 'var(--highlight)' }}
                />
                <span>
                  {lang === 'es'
                    ? `Filtrar errores humanos con Maia-3 (~${targetElo} ELO)`
                    : `Filter human-findable mistakes with Maia-3 (~${targetElo} ELO)`}
                </span>
                <span
                  className="font-mono-num shrink-0 whitespace-nowrap text-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {maia3Status?.cachedLocally
                    ? lang === 'es'
                      ? '(en caché)'
                      : '(cached)'
                    : '(~11 MB)'}
                </span>
              </label>

              {/* Progress bar */}
              {scanProgress && scanProgress.stage !== 'done' && (() => {
                const pct =
                  scanProgress.stage === 'fetching'
                    ? 8
                    : scanProgress.stage === 'maia-loading'
                      ? Math.max(12, maia3Status?.progress ?? 15)
                      : Math.round(
                          ((scanProgress.completedGames + 0.4) /
                            Math.max(1, scanProgress.totalGames)) *
                            100
                        );
                return (
                  <div
                    aria-live="polite"
                    className="space-y-2 p-3"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        <span className="truncate">
                          {scanProgress.stage === 'fetching'
                            ? lang === 'es'
                              ? 'Descargando partidas recientes…'
                              : 'Fetching recent games…'
                            : scanProgress.stage === 'maia-loading'
                              ? lang === 'es'
                                ? `Cargando Maia-3 (${maia3Status?.progress ?? 0}%)…`
                                : `Loading Maia-3 (${maia3Status?.progress ?? 0}%)…`
                              : lang === 'es'
                                ? `Analizando ${scanProgress.completedGames + 1}/${scanProgress.totalGames}: ${scanProgress.currentGameTitle}`
                                : `Scanning ${scanProgress.completedGames + 1}/${scanProgress.totalGames}: ${scanProgress.currentGameTitle}`}
                        </span>
                      </span>
                      <span
                        className="font-mono-num shrink-0 text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {scanProgress.mistakesFound} {lang === 'es' ? 'errores' : 'mistakes'}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      aria-label={lang === 'es' ? 'Progreso del escaneo' : 'Scan progress'}
                      className="h-1.5 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--surface)' }}
                    >
                      <div
                        className="h-full transition-all duration-200"
                        style={{
                          backgroundColor: 'var(--highlight)',
                          width: `${pct}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })()}

              {scanError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--status-error-bg)',
                    color: 'var(--status-error-fg)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{scanError}</span>
                </div>
              )}
            </form>

            {/* Left Diagnostics (visible as soon as scanReport arrives) */}
            {scanReport && (
              <>
                {scanRequestedMaia3 && !scanReport.usedMaia3 && (
                  <div
                    className="flex items-start gap-2 p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--surface)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-lg)',
                    }}
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {lang === 'es'
                        ? 'Maia-3 no pudo cargarse (sin conexión o error ONNX); se usó la heurística determinista como respaldo.'
                        : 'Maia-3 could not be loaded (offline or ONNX error); deterministic heuristic fallback was used.'}
                    </span>
                  </div>
                )}

                {/* 4 KPI cards */}
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    {
                      label: lang === 'es' ? 'Partidas analizadas' : 'Games scanned',
                      value: String(scanReport.gamesScanned),
                    },
                    {
                      label: lang === 'es' ? 'Precisión media' : 'Avg accuracy',
                      value:
                        scanReport.avgAccuracy !== null ? `${scanReport.avgAccuracy}%` : '—',
                    },
                    {
                      label: lang === 'es' ? 'A tu alcance' : 'Human-findable',
                      value: String(scanReport.findableMistakes),
                      highlight: scanReport.findableMistakes > 0,
                    },
                    {
                      label: lang === 'es' ? 'Sutilezas motor' : 'Engine-only',
                      value: String(scanReport.engineOnlyMistakes),
                    },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="p-3"
                      style={{
                        backgroundColor: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-lg)',
                      }}
                    >
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {kpi.label}
                      </div>
                      <div
                        className="font-mono-num mt-0.5 text-xl font-bold"
                        style={{ color: kpi.highlight ? 'var(--highlight)' : 'var(--text)' }}
                      >
                        {kpi.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Impact by phase */}
                <div
                  className="space-y-2.5 p-4"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                  }}
                >
                  <div
                    className="font-mono-num text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {lang === 'es' ? 'Impacto por fase' : 'Impact by phase'}
                  </div>
                  <div className="space-y-2.5">
                    {(() => {
                      const maxLoss = Math.max(
                        1,
                        ...scanReport.phaseBreakdown.map((p) => p.winLossPerGame)
                      );
                      return scanReport.phaseBreakdown.map((p) => (
                        <div key={p.phase} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5">
                              <span className="font-medium">{t.phases[p.phase]}</span>
                              {p.signal !== 'low' && (
                                <span
                                  className="font-mono-num px-1.5 py-0.5 text-[10px]"
                                  style={{
                                    backgroundColor: 'var(--surface-2)',
                                    color:
                                      p.signal === 'confirmed'
                                        ? 'var(--highlight)'
                                        : 'var(--text-muted)',
                                    border: '1px solid var(--border)',
                                    borderRadius: 'var(--radius)',
                                  }}
                                >
                                  {p.signal === 'confirmed'
                                    ? lang === 'es'
                                      ? 'confirmado'
                                      : 'confirmed'
                                    : lang === 'es'
                                      ? 'sugestivo'
                                      : 'suggestive'}
                                </span>
                              )}
                            </span>
                            <span
                              className="font-mono-num text-[11px]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {p.mistakeCount} · −{p.winLossPerGame}%/g
                            </span>
                          </div>
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--surface-2)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.round((p.winLossPerGame / maxLoss) * 100)}%`,
                                backgroundColor: 'var(--highlight)',
                              }}
                            />
                          </div>
                        </div>
                      ));
                    })()}
                  </div>
                </div>

                {/* Clock habits */}
                <div
                  className="space-y-2 p-4"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                  }}
                >
                  <div
                    className="font-mono-num flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {lang === 'es' ? 'Gestión del reloj' : 'Clock habits'}
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {lang === 'es' ? 'En apuro de tiempo (≤30s)' : 'In time trouble (≤30s)'}
                      </span>
                      <span className="font-mono-num font-semibold">
                        {scanReport.clockHabits.timeTroubleMistakes}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {lang === 'es' ? 'Jugadas precipitadas (≤4s)' : 'Rushed blunders (≤4s)'}
                      </span>
                      <span className="font-mono-num font-semibold">
                        {scanReport.clockHabits.rushedMistakes}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between pt-1 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>{lang === 'es' ? 'Impacto del reloj' : 'Clock impact'}</span>
                      <span className="font-mono-num">
                        −{scanReport.clockHabits.clockWinLossPerGame}% win/g
                      </span>
                    </div>
                  </div>
                </div>

                {/* Opening leaks */}
                {scanReport.openingLeaks.length > 0 && (
                  <div
                    className="space-y-2 p-4"
                    style={{
                      backgroundColor: 'var(--surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-lg)',
                    }}
                  >
                    <div
                      className="font-mono-num text-[10px] font-semibold tracking-wider uppercase"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {lang === 'es' ? 'Fugas recurrentes de apertura' : 'Recurring opening leaks'}
                    </div>
                    <div className="space-y-1.5">
                      {scanReport.openingLeaks.map((op) => (
                        <div
                          key={op.opening}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate font-medium" title={op.opening}>
                            {op.opening}
                          </span>
                          <span
                            className="font-mono-num shrink-0 text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {op.gamesAffected}{' '}
                            {lang === 'es'
                              ? 'part.'
                              : op.gamesAffected === 1
                                ? 'game'
                                : 'games'}{' '}
                            · −{op.winLossPerGame}%/g
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>

          {/* Right column: Full prioritized mistake results (zero truncation!) */}
          <section className="flex min-h-0 flex-col gap-3">
            {!scanReport ? (
              <div
                className="flex h-full min-h-[380px] flex-col items-center justify-center p-10 text-center"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <Radar
                  className="mb-3 h-10 w-10 opacity-60"
                  style={{ color: 'var(--highlight)' }}
                />
                <h2 className="font-display text-xl font-semibold">
                  {lang === 'es'
                    ? 'Diagnóstico de tus últimas 15–25 partidas'
                    : 'Diagnose your last 15–25 games'}
                </h2>
                <p
                  className="mt-2 max-w-lg text-xs leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {lang === 'es'
                    ? 'Introduce tu usuario de Lichess o Chess.com a la izquierda. cAIssa detectará en qué fase pierdes más partidas, qué aperturas te están costando puntos, si fallas por reloj y qué errores eran realmente encontrables en tu ELO.'
                    : 'Enter your Lichess or Chess.com username on the left. cAIssa will uncover which phase costs you the most Win%, recurring opening leaks, clock habits, and the mistakes most realistic to fix at your ELO.'}
                </p>
              </div>
            ) : (
              <>
                <div
                  className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 p-3.5"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                  }}
                >
                  <div>
                    <div className="font-display text-base font-semibold">
                      {lang === 'es'
                        ? `Top ${scanReport.topEntries.length} errores prioritarios · ${scanReport.username}`
                        : `Top ${scanReport.topEntries.length} prioritized mistakes · ${scanReport.username}`}
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {scanReport.usedMaia3
                        ? lang === 'es'
                          ? 'Ordenados por impacto real ponderado con Maia-3 (errores humanos primero).'
                          : 'Ranked by real Win% impact weighted by Maia-3 human findability.'
                        : lang === 'es'
                          ? 'Ordenados por impacto real y heurística de jugadas encontrables.'
                          : 'Ranked by real Win% impact and practical findability heuristic.'}
                    </p>
                  </div>

                  {scanReport.topEntries.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingScan || savedScanCount !== null}
                        onClick={() => void handleSaveScanToNotebook()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-fg)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        {savedScanCount !== null ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : savingScan ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {savedScanCount !== null
                          ? lang === 'es'
                            ? `¡${savedScanCount} guardados!`
                            : `Saved ${savedScanCount}!`
                          : lang === 'es'
                            ? 'Guardar en Cuaderno'
                            : 'Save to Notebook'}
                      </button>
                      <button
                        type="button"
                        onClick={() => launchDrillSafely(scanReport.topEntries)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          color: 'var(--text)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        <Play className="h-3.5 w-3.5" />
                        {lang === 'es' ? 'Practicar todos' : 'Drill all'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                  {scanReport.topMistakes.length === 0 ? (
                    <div
                      className="p-10 text-center text-xs"
                      style={{
                        backgroundColor: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-lg)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {lang === 'es'
                        ? '¡Partidas muy limpias! No se detectaron errores graves en esta muestra.'
                        : 'Very clean games! No major mistakes detected in this sample.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                      {scanReport.topMistakes.map((m) => (
                        <article
                          key={m.entry.id}
                          className="flex items-start gap-3.5 p-3.5"
                          style={{
                            backgroundColor: 'var(--surface)',
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius-lg)',
                          }}
                        >
                          <MiniBoardPreview
                            fen={m.entry.fenBefore}
                            orientation={m.entry.side}
                            size={88}
                          />

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <MoveQualityBadge
                                quality={m.entry.quality}
                                size="sm"
                                label={t.qualities[m.entry.quality].label}
                              />
                              <span className="font-mono-num text-sm font-bold">
                                {m.entry.moveNumber}
                                {m.entry.side === 'w' ? '.' : '...'}
                                {m.entry.playedSan}
                              </span>
                              <span
                                className="font-mono-num text-xs"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                →{' '}
                                <strong style={{ color: 'var(--text)' }}>
                                  {m.entry.bestMoveSan}
                                </strong>
                              </span>
                              <span
                                className="font-mono-num text-[11px] font-semibold"
                                style={{ color: 'var(--highlight)' }}
                              >
                                −{m.entry.winProbLoss}%
                              </span>
                            </div>

                            <p
                              className="text-xs leading-relaxed"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {lang === 'es' ? m.humanLens.summaryEs : m.humanLens.summaryEn}
                            </p>

                            <div
                              className="flex flex-wrap items-center gap-1.5 text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <span>{m.openingName}</span>
                              <span>·</span>
                              <span>{t.phases[m.phase]}</span>
                              {m.entry.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="font-mono-num px-1.5 py-0.5 text-[10px]"
                                  style={{
                                    backgroundColor: 'var(--surface-2)',
                                    color: 'var(--text)',
                                    border: '1px solid var(--border)',
                                    borderRadius: 'var(--radius)',
                                  }}
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => launchDrillSafely([m.entry])}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold transition hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--surface-2)',
                                  color: 'var(--text)',
                                  border: '1px solid var(--border-strong)',
                                  borderRadius: 'var(--radius)',
                                }}
                              >
                                <Play className="h-3 w-3" />
                                {t.notebook.practiceBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenPositionInReview(m.entry)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium transition hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--surface-2)',
                                  color: 'var(--text-secondary)',
                                  border: '1px solid var(--border)',
                                  borderRadius: 'var(--radius)',
                                }}
                              >
                                <ArrowUpRight className="h-3 w-3" />
                                {lang === 'es' ? 'Analizar' : 'Analyze'}
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
