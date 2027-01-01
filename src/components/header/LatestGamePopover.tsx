import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Loader2, Radio, RefreshCw } from 'lucide-react';
import type { WatchProfile } from '../../config/watchProfile';
import type { Language } from '../../config/i18n';

interface LatestGamePopoverProps {
  lang: Language;
  profile: WatchProfile;
  loading: boolean;
  error: string | null;
  notice: string | null;
  pendingGameTitle: string | null;
  onUpdateProfile: (next: WatchProfile) => void;
  onFetchLatest: (profileOverride?: WatchProfile) => void;
  onLoadPendingGame: () => void;
  onClearNotice: () => void;
}

export function LatestGamePopover({
  lang,
  profile,
  loading,
  error,
  notice,
  pendingGameTitle,
  onUpdateProfile,
  onFetchLatest,
  onLoadPendingGame,
  onClearNotice,
}: LatestGamePopoverProps) {
  const [open, setOpen] = useState(false);
  const [draftPlatform, setDraftPlatform] = useState(profile.platform);
  const [draftUsername, setDraftUsername] = useState(profile.username);
  const [draftAutoWatch, setDraftAutoWatch] = useState(profile.autoWatch);
  const [justLoaded, setJustLoaded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setDraftPlatform(profile.platform);
    setDraftUsername(profile.username);
    setDraftAutoWatch(profile.autoWatch);
  }, [profile.platform, profile.username, profile.autoWatch]);

  // Surface fetch errors immediately even when triggered from the closed 1-click button
  useEffect(() => {
    if (error) setOpen(true);
  }, [error]);

  // Brief visible confirmation checkmark on the 1-click trigger when a game loads
  useEffect(() => {
    if (!notice) return;
    setJustLoaded(true);
    const id = window.setTimeout(() => setJustLoaded(false), 2200);
    return () => window.clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const hasUser = profile.username.trim().length > 0;

  const handlePrimaryClick = () => {
    if (!hasUser) {
      setOpen(true);
      return;
    }
    onClearNotice();
    onFetchLatest();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftUsername.trim().replace(/^@/, '');
    const next: WatchProfile = {
      platform: draftPlatform,
      username: clean,
      autoWatch: clean ? draftAutoWatch : false,
    };
    onUpdateProfile(next);
    if (clean) {
      onFetchLatest(next);
      setOpen(false);
    }
  };

  const handleToggleAutoWatch = () => {
    const nextAuto = !draftAutoWatch;
    setDraftAutoWatch(nextAuto);
    const clean = draftUsername.trim().replace(/^@/, '');
    if (clean) {
      onUpdateProfile({
        platform: draftPlatform,
        username: clean,
        autoWatch: nextAuto,
      });
    }
  };

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5">
      {/* Non-intrusive tonal banner pill if Auto-Watch caught a finished game while user was busy */}
      {pendingGameTitle && (
        <button
          type="button"
          onClick={onLoadPendingGame}
          className="inline-flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition-opacity duration-150 hover:opacity-90"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--highlight)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius)',
          }}
          title={pendingGameTitle}
        >
          <Radio className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden max-w-[140px] truncate sm:inline">
            {lang === 'es' ? 'Nueva partida' : 'New game'}
          </span>
        </button>
      )}

      {/* Split button: 1-click fetch latest + chevron to configure handle & auto-watch */}
      <div
        className="inline-flex min-h-9 items-stretch overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-2)',
          borderRadius: 'var(--radius)',
        }}
      >
        <button
          type="button"
          onClick={handlePrimaryClick}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-opacity duration-150 hover:opacity-80 disabled:opacity-50"
          style={{ color: 'var(--text)' }}
          title={
            hasUser
              ? lang === 'es'
                ? `Cargar última partida de ${profile.username} (${profile.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})`
                : `Load latest game for ${profile.username} (${profile.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})`
              : lang === 'es'
                ? 'Configurar usuario para cargar tu última partida'
                : 'Configure username to load your latest game'
          }
          aria-label={lang === 'es' ? 'Cargar última partida' : 'Load latest game'}
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : justLoaded ? (
            <Check className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          <span className="hidden lg:inline">
            {lang === 'es' ? 'Última' : 'Latest'}
          </span>
          {profile.autoWatch && hasUser && (
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: 'var(--status-ok)' }}
              aria-hidden="true"
            />
          )}
        </button>

        <button
          ref={toggleBtnRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center justify-center px-1.5 transition-opacity duration-150 hover:opacity-80"
          style={{
            borderLeft: '1px solid var(--border)',
            color: open ? 'var(--highlight)' : 'var(--text-muted)',
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={
            lang === 'es'
              ? 'Configurar última partida y auto-detección'
              : 'Configure latest game and auto-watch'
          }
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Popover panel */}
      {open && (
        <div
          role="dialog"
          aria-label={
            lang === 'es'
              ? 'Última partida y auto-detección'
              : 'Latest game and auto-watch'
          }
          className="fixed inset-x-3 top-14 z-50 max-h-[calc(100dvh-72px)] overflow-y-auto shadow-2xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[304px] sm:max-w-[calc(100vw-24px)]"
          style={{
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-lg)',
            color: 'var(--text)',
          }}
        >
          <form onSubmit={handleSubmit} className="space-y-3 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                {lang === 'es' ? 'Última partida' : 'Latest game'}
              </span>
              <div
                className="inline-flex p-0.5"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderRadius: 'var(--radius)',
                }}
              >
                {(['lichess', 'chesscom'] as const).map((plat) => {
                  const active = draftPlatform === plat;
                  return (
                    <button
                      key={plat}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDraftPlatform(plat)}
                      className="px-2 py-1 text-[11px] font-medium transition-colors duration-150"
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
            </div>

            <input
              ref={inputRef}
              type="text"
              value={draftUsername}
              onChange={(e) => setDraftUsername(e.target.value)}
              aria-label={
                draftPlatform === 'lichess'
                  ? lang === 'es'
                    ? 'Usuario de Lichess'
                    : 'Lichess username'
                  : lang === 'es'
                    ? 'Usuario de Chess.com'
                    : 'Chess.com username'
              }
              placeholder={
                draftPlatform === 'lichess'
                  ? lang === 'es'
                    ? 'Usuario de Lichess (ej. DrNykterstein)'
                    : 'Lichess username (e.g. DrNykterstein)'
                  : lang === 'es'
                    ? 'Usuario de Chess.com (ej. Hikaru)'
                    : 'Chess.com username (e.g. Hikaru)'
              }
              className="w-full px-3 py-2 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
              }}
            />

            {/* Auto-watch switch */}
            <button
              type="button"
              role="switch"
              aria-checked={draftAutoWatch}
              onClick={handleToggleAutoWatch}
              className="flex w-full items-center justify-between gap-2 py-1 text-left transition-opacity duration-150 hover:opacity-85"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium">
                  {lang === 'es' ? 'Auto-detectar al terminar (25s)' : 'Auto-watch after games (25s)'}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {lang === 'es'
                    ? 'Carga partidas nuevas si no estás en un ejercicio.'
                    : 'Loads new games when you are idle.'}
                </div>
              </div>
              <span
                className="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors duration-150"
                style={{
                  backgroundColor: draftAutoWatch ? 'var(--highlight)' : 'var(--surface-2)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full transition-transform duration-150"
                  style={{
                    backgroundColor: draftAutoWatch ? 'var(--accent-fg)' : 'var(--text-muted)',
                    transform: draftAutoWatch ? 'translateX(13px)' : 'translateX(2px)',
                  }}
                />
              </span>
            </button>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 p-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--status-error-bg)',
                  color: 'var(--status-error-fg)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && !error && (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {notice}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !draftUsername.trim()}
              className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold transition-opacity duration-150 hover:opacity-90 disabled:opacity-45"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
                borderRadius: 'var(--radius)',
              }}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>
                {lang === 'es' ? 'Cargar última partida' : 'Load latest game'}
              </span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
