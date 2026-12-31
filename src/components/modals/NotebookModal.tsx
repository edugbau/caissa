import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  Clock,
  Download,
  FolderOpen,
  Loader2,
  Play,
  Radar,
  Square,
  Trash2,
  X,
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
import { MoveQualityBadge } from '../board/MoveQualityBadge';
import { TRANSLATIONS, type Language } from '../../config/i18n';
import { ModalDialog } from './ModalDialog';

interface NotebookModalProps {
  lang: Language;
  open: boolean;
  notebook: NotebookSnapshot;
  isImportingGame: boolean;
  importNotice: string | null;
  targetElo: number;
  maia3Enabled: boolean;
  maia3Status?: Maia3Status;
  onClose: () => void;
  onImportGameMistakes: () => void;
  onSaveScannedEntries: (entries: MistakeEntry[]) => Promise<void>;
  onStartDrill: (entries: MistakeEntry[]) => void;
  onDeleteEntry: (id: string) => void;
}

type ModalTab = 'saved' | 'scanner';

export function NotebookModal({
  lang,
  open,
  notebook,
  isImportingGame,
  importNotice,
  targetElo,
  maia3Enabled,
  maia3Status,
  onClose,
  onImportGameMistakes,
  onSaveScannedEntries,
  onStartDrill,
  onDeleteEntry,
}: NotebookModalProps) {
  const t = TRANSLATIONS[lang];
  const [activeTab, setActiveTab] = useState<ModalTab>('saved');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Batch Scanner state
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
    if (!open) {
      handleStopScan();
      setConfirmDeleteId(null);
    }
  }, [open]);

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

  const filteredEntries = useMemo(() => {
    if (!selectedTag) return notebook.entries;
    const lower = selectedTag.toLowerCase();
    return notebook.entries.filter((e) =>
      e.tags.some((tag) => tag.trim().toLowerCase() === lower)
    );
  }, [notebook.entries, selectedTag]);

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
    if (!scanReport || scanReport.topEntries.length === 0 || savingScan) return;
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

  if (!open) return null;

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        setConfirmDeleteId(null);
        handleStopScan();
        onClose();
      }}
      ariaLabel={t.notebook.title}
      maxWidthClass="max-w-2xl"
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 px-5 py-4"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <div>
          <div className="flex items-center gap-2">
            <BookMarked className="h-5 w-5" style={{ color: 'var(--highlight)' }} />
            <h2 className="font-display text-xl font-semibold tracking-tight">
              {t.notebook.title}
            </h2>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.notebook.subtitle}
          </p>
          <div
            className="font-mono-num mt-2 flex flex-wrap items-center gap-2 text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              <FolderOpen className="h-3 w-3" />
              {notebook.storageMode === 'filesystem' && notebook.notebookPath
                ? t.notebook.storageFs(notebook.notebookPath)
                : t.notebook.storageBrowser}
            </span>
            <span>·</span>
            <span>{t.notebook.loggedCount(notebook.entries.length)}</span>
            {dueEntries.length > 0 && (
              <>
                <span>·</span>
                <span style={{ color: 'var(--highlight)' }}>
                  {t.notebook.dueCount(dueEntries.length)}
                </span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setConfirmDeleteId(null);
            handleStopScan();
            onClose();
          }}
          className="inline-flex h-8 w-8 items-center justify-center rounded transition hover:opacity-75"
          style={{ color: 'var(--text-muted)' }}
          aria-label={t.settingsModal.cancel}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 2-tab bar: Saved Mistakes | Scan Games (15-25) */}
      <div
        role="tablist"
        aria-label={t.notebook.title}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            setActiveTab((prev) => (prev === 'saved' ? 'scanner' : 'saved'));
          }
        }}
        className="grid grid-cols-2 text-xs font-semibold"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <button
          id="caissa-notebook-tab-saved"
          type="button"
          role="tab"
          aria-selected={activeTab === 'saved'}
          aria-controls="caissa-notebook-panel-saved"
          onClick={() => setActiveTab('saved')}
          className="relative flex items-center justify-center gap-1.5 py-2.5 transition"
          style={{ color: activeTab === 'saved' ? 'var(--text)' : 'var(--text-muted)' }}
        >
          <BookMarked className="h-3.5 w-3.5" />
          <span>
            {lang === 'es'
              ? `Errores guardados (${notebook.entries.length})`
              : `Saved mistakes (${notebook.entries.length})`}
          </span>
          {activeTab === 'saved' && (
            <span
              className="absolute inset-x-8 bottom-0 h-[2px]"
              style={{ backgroundColor: 'var(--highlight)' }}
            />
          )}
        </button>
        <button
          id="caissa-notebook-tab-scanner"
          type="button"
          role="tab"
          aria-selected={activeTab === 'scanner'}
          aria-controls="caissa-notebook-panel-scanner"
          onClick={() => setActiveTab('scanner')}
          className="relative flex items-center justify-center gap-1.5 py-2.5 transition"
          style={{ color: activeTab === 'scanner' ? 'var(--text)' : 'var(--text-muted)' }}
        >
          <Radar className="h-3.5 w-3.5" />
          <span>
            {lang === 'es' ? 'Escanear partidas (15–25)' : 'Scan recent games (15–25)'}
          </span>
          {activeTab === 'scanner' && (
            <span
              className="absolute inset-x-8 bottom-0 h-[2px]"
              style={{ backgroundColor: 'var(--highlight)' }}
            />
          )}
        </button>
      </div>

      {activeTab === 'saved' ? (
        <div
          id="caissa-notebook-panel-saved"
          role="tabpanel"
          aria-labelledby="caissa-notebook-tab-saved"
          className="flex min-h-0 flex-1 flex-col"
        >
          {/* Action bar */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
            style={{
              backgroundColor: 'var(--surface-2)',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div className="flex flex-wrap items-center gap-2">
              {filteredEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const queue =
                      filteredDueEntries.length > 0 ? filteredDueEntries : filteredEntries;
                    onClose();
                    onStartDrill(queue);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition hover:opacity-90"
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
              <button
                type="button"
                disabled={isImportingGame}
                onClick={onImportGameMistakes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition hover:opacity-85 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--surface)',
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
                onClick={() => setActiveTab('scanner')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
                style={{
                  backgroundColor: 'var(--surface)',
                  color: 'var(--highlight)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <Radar className="h-3.5 w-3.5" />
                {lang === 'es' ? 'Escanear historial…' : 'Scan history…'}
              </button>
            </div>
            {importNotice && (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {importNotice}
              </span>
            )}
          </div>

          {/* Saved Mistakes Body */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {notebook.entries.length === 0 ? (
              <div className="py-10 text-center">
                <p className="font-display text-lg font-semibold">{t.notebook.emptyTitle}</p>
                <p
                  className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.notebook.emptyDesc}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('scanner')}
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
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
              </div>
            ) : (
              <>
                {/* Recurring pattern filters */}
                {patternStats.length > 0 && (
                  <div className="space-y-2">
                    <div
                      className="font-mono-num text-[11px] font-semibold tracking-wider uppercase"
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
                      {patternStats.slice(0, 8).map((stat) => {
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

                {/* Mistake cards */}
                <div className="space-y-2">
                  {filteredEntries.map((entry) => {
                    const due = isMistakeDueForReview(entry);
                    const moveLabel = `${entry.moveNumber}${entry.side === 'w' ? '.' : '...'}${entry.playedSan}`;
                    return (
                      <div
                        key={entry.id}
                        className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        <div className="min-w-0 space-y-1">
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
                            className="text-xs leading-snug"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {entry.headline}
                          </p>
                          <div
                            className="flex flex-wrap items-center gap-1.5 text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <span>{entry.opening || entry.gameTitle}</span>
                            {entry.tags.map((tag) => (
                              <span
                                key={tag}
                                className="font-mono-num px-1.5 py-0.5 text-[10px]"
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
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onStartDrill([entry]);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-85"
                            style={{
                              backgroundColor: 'var(--surface)',
                              color: 'var(--text)',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius)',
                            }}
                          >
                            <Play className="h-3 w-3" />
                            {t.notebook.practiceBtn}
                          </button>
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
                              className="inline-flex h-8 w-8 items-center justify-center rounded transition hover:opacity-75"
                              style={{ color: 'var(--text-muted)' }}
                              title={t.notebook.deleteTitle}
                              aria-label={t.notebook.deleteTitle}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* TAB 2: MULTI-GAME BATCH SCANNER (15-25 GAMES -> MISTAKE NOTEBOOK) */
        <div
          id="caissa-notebook-panel-scanner"
          role="tabpanel"
          aria-labelledby="caissa-notebook-tab-scanner"
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
        >
          <form onSubmit={(e) => void handleRunScan(e)} className="space-y-3">
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {lang === 'es'
                ? 'Analiza en lote tus últimas 15–25 partidas con Stockfish paralelo + caché IndexedDB para detectar tus patrones recurrentes, fugas de apertura y errores más rentables para tu Cuaderno.'
                : 'Batch-scan your last 15–25 games with parallel Stockfish workers + IndexedDB cache to surface recurring weaknesses, opening leaks, clock habits, and top mistakes for your Notebook.'}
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

            {/* Optional Maia-3 human-ELO filter checkbox */}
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
              <span className="font-mono-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {maia3Status?.cachedLocally
                  ? lang === 'es'
                    ? '(en caché)'
                    : '(cached)'
                  : '(~11 MB)'}
              </span>
            </label>
          </form>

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
                  <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {scanProgress.mistakesFound}{' '}
                    {lang === 'es' ? 'errores' : 'mistakes'}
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

          {/* Diagnostic Scan Report */}
          {scanReport && (
            <div className="space-y-4">
              {scanRequestedMaia3 && !scanReport.usedMaia3 && (
                <div
                  className="flex items-start gap-2 p-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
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
              {/* Top KPI strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  {
                    label: lang === 'es' ? 'Partidas' : 'Games',
                    value: String(scanReport.gamesScanned),
                  },
                  {
                    label: lang === 'es' ? 'Precisión media' : 'Avg accuracy',
                    value:
                      scanReport.avgAccuracy !== null ? `${scanReport.avgAccuracy}%` : '—',
                  },
                  {
                    label: lang === 'es' ? 'A tu alcance' : 'Findable',
                    value: String(scanReport.findableMistakes),
                  },
                  {
                    label: lang === 'es' ? 'Sutileza motor' : 'Engine-only',
                    value: String(scanReport.engineOnlyMistakes),
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="p-2.5"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {kpi.label}
                    </div>
                    <div className="font-mono-num mt-0.5 text-lg font-bold">{kpi.value}</div>
                  </div>
                ))}
              </div>

              {/* Phase impact + Clock habits */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div
                  className="space-y-2 p-3"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div
                    className="font-mono-num text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {lang === 'es' ? 'Impacto por fase' : 'Impact by phase'}
                  </div>
                  <div className="space-y-1.5">
                    {scanReport.phaseBreakdown.map((p) => (
                      <div key={p.phase} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5">
                          <span className="font-medium">{t.phases[p.phase]}</span>
                          {p.signal !== 'low' && (
                            <span
                              className="font-mono-num px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor: 'var(--surface)',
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
                        <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {p.mistakeCount} · −{p.winLossPerGame}%/g
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div
                  className="space-y-2 p-3"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div
                    className="font-mono-num flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Clock className="h-3 w-3" />
                    {lang === 'es' ? 'Gestión del reloj' : 'Clock habits'}
                  </div>
                  <div className="space-y-1 text-xs">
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
                    <div className="flex items-center justify-between pt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span>{lang === 'es' ? 'Impacto del reloj' : 'Clock impact'}</span>
                      <span className="font-mono-num">
                        −{scanReport.clockHabits.clockWinLossPerGame}% win/g
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Recurring Opening Leaks */}
              {scanReport.openingLeaks.length > 0 && (
                <div
                  className="space-y-2 p-3"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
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
                      <div key={op.opening} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium">{op.opening}</span>
                        <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {op.gamesAffected}{' '}
                          {lang === 'es'
                            ? op.gamesAffected === 1
                              ? 'part.'
                              : 'part.'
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

              {/* Save / Drill CTAs */}
              {scanReport.topEntries.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="font-mono-num text-[11px] font-semibold tracking-wider uppercase"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {lang === 'es'
                        ? `Top ${scanReport.topEntries.length} errores prioritarios`
                        : `Top ${scanReport.topEntries.length} prioritized mistakes`}
                    </span>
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
                        onClick={() => {
                          onClose();
                          onStartDrill(scanReport.topEntries);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          color: 'var(--text)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        <Play className="h-3.5 w-3.5" />
                        {lang === 'es' ? 'Practicar ahora' : 'Drill now'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {scanReport.topMistakes.slice(0, 6).map((m) => (
                      <div
                        key={m.entry.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <MoveQualityBadge
                              quality={m.entry.quality}
                              size="xs"
                              label={t.qualities[m.entry.quality].label}
                            />
                            <span className="font-mono-num font-bold">
                              {m.entry.moveNumber}
                              {m.entry.side === 'w' ? '.' : '...'}
                              {m.entry.playedSan}
                            </span>
                            <span className="font-mono-num" style={{ color: 'var(--text-muted)' }}>
                              → <strong style={{ color: 'var(--text)' }}>{m.entry.bestMoveSan}</strong>
                            </span>
                            <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              −{m.entry.winProbLoss}%
                            </span>
                          </div>
                          <p
                            className="mt-0.5 truncate text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                            title={`${m.openingName} · ${lang === 'es' ? m.humanLens.summaryEs : m.humanLens.summaryEn}`}
                          >
                            {m.openingName} · {lang === 'es' ? m.humanLens.summaryEs : m.humanLens.summaryEn}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  {lang === 'es'
                    ? '¡Partidas muy limpias! No se detectaron errores graves en esta muestra.'
                    : 'Very clean games! No major mistakes detected in this sample.'}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
