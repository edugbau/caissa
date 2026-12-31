import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Link2,
  Loader2,
  Search,
  User,
  X,
} from 'lucide-react';
import type { GameData, LichessGameSummary } from '../../types/chess';
import {
  fetchLichessGame,
  fetchLichessUserGames,
  parsePgnToGameData,
  SAMPLE_CLUB_GAME_PGN,
  SAMPLE_OPERA_GAME_PGN,
} from '../../engine/lichess';
import { loadSavedLichessUsername, saveLichessUsername } from '../../config/storage';
import { TRANSLATIONS, type Language } from '../../config/i18n';

interface ImportModalProps {
  lang: Language;
  open: boolean;
  onClose: () => void;
  onGameLoaded: (game: GameData, preferredOrientation?: 'white' | 'black') => void;
}

type ImportTab = 'user' | 'url' | 'pgn';

export function ImportModal({ lang, open, onClose, onGameLoaded }: ImportModalProps) {
  const t = TRANSLATIONS[lang];
  const [tab, setTab] = useState<ImportTab>('user');
  const [username, setUsername] = useState(() => loadSavedLichessUsername());
  const [userGames, setUserGames] = useState<LichessGameSummary[]>([]);
  const [urlInput, setUrlInput] = useState('');
  const [pgnInput, setPgnInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingGameId, setLoadingGameId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFetchUserGames = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      saveLichessUsername(username);
      const games = await fetchLichessUserGames(username, 15, lang);
      setUserGames(games);
      if (games.length === 0) {
        setError(t.importModal.noGamesFound);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errors.lichessHttpError(500));
    } finally {
      setLoading(false);
    }
  };

  const handleSelectUserGame = async (summary: LichessGameSummary) => {
    setError(null);
    setLoadingGameId(summary.id);
    try {
      const game = await fetchLichessGame(summary.id, lang);
      const lower = username.trim().toLowerCase();
      const orient = summary.black.name.toLowerCase() === lower ? 'black' : 'white';
      onGameLoaded(game, orient);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando la partida.');
    } finally {
      setLoadingGameId(null);
    }
  };

  const handleFetchByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const game = await fetchLichessGame(urlInput, lang);
      const orient = urlInput.includes('/black') ? 'black' : 'white';
      onGameLoaded(game, orient);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error importando URL de Lichess.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadPgn = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const game = parsePgnToGameData(pgnInput, 'pgn', lang);
      onGameLoaded(game, 'white');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PGN inválido.');
    }
  };

  const handleLoadSample = (pgn: string) => {
    onGameLoaded(parsePgnToGameData(pgn, 'sample'), 'white');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        className="flex max-h-[86vh] w-full max-w-xl flex-col overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          color: 'var(--text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <h2 id="import-modal-title" className="font-display text-xl font-semibold">
            {t.importModal.title}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded transition hover:opacity-70"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="tablist"
          className="grid grid-cols-3 text-sm font-medium"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          {[
            { id: 'user' as const, label: t.importModal.tabUser, icon: User },
            { id: 'url' as const, label: t.importModal.tabUrl, icon: Link2 },
            { id: 'pgn' as const, label: t.importModal.tabPgn, icon: ClipboardPaste },
          ].map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(id);
                  setError(null);
                }}
                className="relative flex items-center justify-center gap-1.5 py-2.5 transition"
                style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div
              role="alert"
              className="px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--status-error-bg)',
                color: 'var(--status-error-fg)',
                borderRadius: 'var(--radius)',
              }}
            >
              {error}
            </div>
          )}

          {tab === 'user' && (
            <div className="space-y-3">
              <form onSubmit={handleFetchUserGames} className="flex gap-2">
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t.importModal.userPlaceholder}
                  className="flex-1 bg-transparent px-3 py-2 text-xs focus:outline-none"
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                />
                <button
                  type="submit"
                  disabled={loading || !username.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  {loading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  {t.importModal.searchBtn}
                </button>
              </form>

              {userGames.length > 0 && (
                <div
                  className="max-h-60 divide-y overflow-y-auto"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {userGames.map((g) => (
                    <button
                      key={g.id}
                      disabled={Boolean(loadingGameId)}
                      onClick={() => handleSelectUserGame(g)}
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:opacity-80 disabled:opacity-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold">
                          {g.white.name} ({g.white.rating ?? '?'}) vs {g.black.name} (
                          {g.black.rating ?? '?'})
                        </div>
                        <div
                          className="mt-0.5 flex items-center gap-2 text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span className="capitalize">{g.speed}</span>
                          {g.opening && <span className="truncate">· {g.opening.name}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {g.hasAnalysis && (
                          <CheckCircle2
                            className="h-3.5 w-3.5"
                            style={{ color: '#81b64c' }}
                          />
                        )}
                        {loadingGameId === g.id && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'url' && (
            <form onSubmit={handleFetchByUrl} className="space-y-3">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t.importModal.urlPlaceholder}
                className="w-full bg-transparent px-3 py-2 text-xs focus:outline-none"
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                }}
              />
              <button
                type="submit"
                disabled={loading || !urlInput.trim()}
                className="inline-flex w-full items-center justify-center gap-2 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                  borderRadius: 'var(--radius)',
                }}
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t.importModal.loadGameBtn}
              </button>
            </form>
          )}

          {tab === 'pgn' && (
            <form onSubmit={handleLoadPgn} className="space-y-3">
              <textarea
                rows={6}
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                placeholder={t.importModal.pgnPlaceholder}
                className="font-mono-num w-full bg-transparent p-3 text-xs focus:outline-none"
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                }}
              />
              <button
                type="submit"
                disabled={!pgnInput.trim()}
                className="w-full py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                  borderRadius: 'var(--radius)',
                }}
              >
                {t.importModal.loadPgnBtn}
              </button>
            </form>
          )}

          {/* Sample games */}
          <div className="pt-3" style={{ borderTop: '1px solid var(--border)' }}>
            <div
              className="mb-2 text-[11px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.importModal.samplesHeading}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                onClick={() => handleLoadSample(SAMPLE_CLUB_GAME_PGN)}
                className="p-2.5 text-left transition hover:opacity-80"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <div className="text-xs font-semibold">{t.importModal.sampleClubTitle}</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t.importModal.sampleClubDesc}
                </div>
              </button>
              <button
                onClick={() => handleLoadSample(SAMPLE_OPERA_GAME_PGN)}
                className="p-2.5 text-left transition hover:opacity-80"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <div className="text-xs font-semibold">{t.importModal.sampleOperaTitle}</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t.importModal.sampleOperaDesc}
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
