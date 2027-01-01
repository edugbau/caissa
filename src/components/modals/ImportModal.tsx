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
import {
  extractChessComGameRef,
  fetchChessComGameByUrl,
  fetchChessComUserGames,
} from '../../engine/chesscom';
import {
  loadSavedChessComUsername,
  loadSavedLichessUsername,
  saveChessComUsername,
  saveLichessUsername,
} from '../../config/storage';
import { TRANSLATIONS, type Language } from '../../config/i18n';
import { ModalDialog } from './ModalDialog';

interface ImportModalProps {
  lang: Language;
  open: boolean;
  onClose: () => void;
  onGameLoaded: (game: GameData, preferredOrientation?: 'white' | 'black') => void;
  onUsernameSearched?: (platform: 'lichess' | 'chesscom', username: string) => void;
}

type ImportTab = 'user' | 'url' | 'pgn';
type UserPlatform = 'lichess' | 'chesscom';

export function ImportModal({
  lang,
  open,
  onClose,
  onGameLoaded,
  onUsernameSearched,
}: ImportModalProps) {
  const t = TRANSLATIONS[lang];
  const [tab, setTab] = useState<ImportTab>('user');
  const [platform, setPlatform] = useState<UserPlatform>('lichess');
  const [username, setUsername] = useState(() => loadSavedLichessUsername());
  const [userGames, setUserGames] = useState<LichessGameSummary[]>([]);
  const [urlInput, setUrlInput] = useState('');
  const [pgnInput, setPgnInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingGameId, setLoadingGameId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handlePlatformSwitch = (next: UserPlatform) => {
    setPlatform(next);
    setUserGames([]);
    setError(null);
    setUsername(next === 'chesscom' ? loadSavedChessComUsername() : loadSavedLichessUsername());
  };

  const handleFetchUserGames = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      let games: LichessGameSummary[];
      if (platform === 'chesscom') {
        saveChessComUsername(username);
        games = await fetchChessComUserGames(username, 15, lang);
      } else {
        saveLichessUsername(username);
        games = await fetchLichessUserGames(username, 15, lang);
      }
      if (username.trim()) {
        onUsernameSearched?.(platform, username.trim());
      }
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
      const lower = username.trim().toLowerCase();
      const orient = summary.black.name.toLowerCase() === lower ? 'black' : 'white';
      const game =
        summary.platform === 'chesscom' && summary.pgn
          ? parsePgnToGameData(summary.pgn, 'chesscom', lang)
          : await fetchLichessGame(summary.id, lang);
      if (summary.platform === 'chesscom' && summary.opening && !game.opening) {
        game.opening = summary.opening;
      }
      if (summary.platform === 'chesscom' && summary.url && !game.url) {
        game.url = summary.url;
      }
      onGameLoaded(game, orient);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'es'
            ? 'Error cargando la partida.'
            : 'Failed to load game.'
      );
    } finally {
      setLoadingGameId(null);
    }
  };

  const handleFetchByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const chessComRef = extractChessComGameRef(urlInput);
      if (chessComRef) {
        const game = await fetchChessComGameByUrl(chessComRef, lang);
        onGameLoaded(game, 'white');
        onClose();
        return;
      }
      const game = await fetchLichessGame(urlInput, lang);
      const orient = urlInput.includes('/black') ? 'black' : 'white';
      onGameLoaded(game, orient);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'es'
            ? 'Error importando el enlace de la partida.'
            : 'Failed to import game URL.'
      );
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
      setError(err instanceof Error ? err.message : t.errors.invalidPgn);
    }
  };

  const handleLoadSample = (pgn: string) => {
    onGameLoaded(parsePgnToGameData(pgn, 'sample'), 'white');
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy="import-modal-title"
      maxWidthClass="max-w-xl"
    >
      <div
        className="flex items-center justify-between px-5 py-4"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <h2 id="import-modal-title" className="font-display text-xl font-semibold">
          {t.importModal.title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.settingsModal.cancel}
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
            { id: 'user' as const, label: lang === 'es' ? 'Usuario' : 'Username', icon: User },
            { id: 'url' as const, label: t.importModal.tabUrl, icon: Link2 },
            { id: 'pgn' as const, label: 'PGN / FEN', icon: ClipboardPaste },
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
              {/* Platform switcher: Lichess | Chess.com */}
              <div
                className="inline-flex p-0.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderRadius: 'var(--radius)',
                }}
              >
                {(
                  [
                    { id: 'lichess' as const, label: 'Lichess' },
                    { id: 'chesscom' as const, label: 'Chess.com' },
                  ] as const
                ).map((p) => {
                  const active = platform === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePlatformSwitch(p.id)}
                      className="cursor-pointer px-3 py-1 transition"
                      style={{
                        backgroundColor: active ? 'var(--surface)' : 'transparent',
                        color: active ? 'var(--text)' : 'var(--text-muted)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleFetchUserGames} className="flex gap-2">
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  aria-label={
                    platform === 'chesscom'
                      ? lang === 'es'
                        ? 'Usuario de Chess.com'
                        : 'Chess.com username'
                      : lang === 'es'
                        ? 'Usuario de Lichess'
                        : 'Lichess username'
                  }
                  placeholder={
                    platform === 'chesscom'
                      ? lang === 'es'
                        ? 'Usuario de Chess.com (ej. hikaru)'
                        : 'Chess.com username (e.g. hikaru)'
                      : t.importModal.userPlaceholder
                  }
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 text-base sm:text-xs"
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
                            style={{ color: 'var(--status-ok)' }}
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
                aria-label={
                  lang === 'es'
                    ? 'Enlace de partida de Lichess o Chess.com'
                    : 'Lichess or Chess.com game URL'
                }
                placeholder={
                  lang === 'es'
                    ? 'https://lichess.org/AbCd1234 o https://www.chess.com/game/live/123456789'
                    : 'https://lichess.org/AbCd1234 or https://www.chess.com/game/live/123456789'
                }
                className="w-full bg-transparent px-3 py-2 text-base sm:text-xs"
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
                aria-label={lang === 'es' ? 'PGN o posición FEN' : 'PGN or FEN position'}
                placeholder={
                  lang === 'es'
                    ? 'Pega aquí cualquier PGN (Lichess, Chess.com…) o una posición FEN…'
                    : 'Paste any PGN (Lichess, Chess.com…) or a standalone FEN position…'
                }
                className="font-mono-num w-full bg-transparent p-3 text-base sm:text-xs"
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
                {lang === 'es' ? 'Cargar PGN / FEN' : 'Load PGN / FEN'}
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
    </ModalDialog>
  );
}
