import { useMemo, useState } from 'react';
import {
  BookMarked,
  Download,
  FolderOpen,
  Loader2,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { MistakeEntry, NotebookSnapshot } from '../../notebook/types';
import { computePatternStats, isMistakeDueForReview } from '../../notebook/notebookStore';
import { MoveQualityBadge } from '../board/MoveQualityBadge';
import { TRANSLATIONS, type Language } from '../../config/i18n';
import { ModalDialog } from './ModalDialog';

interface NotebookModalProps {
  lang: Language;
  open: boolean;
  notebook: NotebookSnapshot;
  isImportingGame: boolean;
  importNotice: string | null;
  onClose: () => void;
  onImportGameMistakes: () => void;
  onStartDrill: (entries: MistakeEntry[]) => void;
  onDeleteEntry: (id: string) => void;
}

export function NotebookModal({
  lang,
  open,
  notebook,
  isImportingGame,
  importNotice,
  onClose,
  onImportGameMistakes,
  onStartDrill,
  onDeleteEntry,
}: NotebookModalProps) {
  const t = TRANSLATIONS[lang];
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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

  if (!open) return null;

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        setConfirmDeleteId(null);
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
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded transition hover:opacity-75"
            style={{ color: 'var(--text-muted)' }}
            aria-label={t.settingsModal.cancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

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
              {isImportingGame ? t.notebook.importingMistakes : t.notebook.importGameMistakesBtn}
            </button>
          </div>
          {importNotice && (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {importNotice}
            </span>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {notebook.entries.length === 0 ? (
            <div className="py-10 text-center">
              <p className="font-display text-lg font-semibold">{t.notebook.emptyTitle}</p>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t.notebook.emptyDesc}
              </p>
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
                          <span className="font-mono-num text-xs" style={{ color: 'var(--text-muted)' }}>
                            {t.notebook.betterLabel}{' '}
                            <strong style={{ color: 'var(--text)' }}>{entry.bestMoveSan}</strong>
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
                              {t.notebook.solvedBadge(entry.practiceSolved, entry.practiceAttempts)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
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
    </ModalDialog>
  );
}
