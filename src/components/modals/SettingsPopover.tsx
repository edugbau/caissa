import { useEffect, useRef, type RefObject } from 'react';
import { ChevronRight, KeyRound } from 'lucide-react';
import type { AnalysisPreferences } from '../../config/preferences';
import {
  SOUND_PACK_ORDER,
  playChessSound,
  setChessSoundPack,
  setChessSoundVolume,
} from '../../config/sounds';
import type { Maia3Status } from '../../engine/maia3';
import { THEME_ORDER, THEMES, type ThemeId } from '../../config/themes';
import { TRANSLATIONS, type Language } from '../../config/i18n';

interface SettingsPopoverProps {
  open: boolean;
  onClose: () => void;
  /** Parent wrapper ref that includes both the trigger button and the popover */
  containerRef?: RefObject<HTMLDivElement | null>;
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  prefs: AnalysisPreferences;
  onPrefsChange: (next: AnalysisPreferences) => void;
  maia3Status?: Maia3Status;
  onClearMaia3Cache?: () => void;
  isAIConfigured: boolean;
  onOpenAiSettings: () => void;
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between py-2 text-left text-sm transition hover:opacity-85"
    >
      <span>{label}</span>
      <span
        className="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors"
        style={{
          backgroundColor: checked ? 'var(--highlight)' : 'var(--surface-2)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <span
          className="inline-block h-2.5 w-2.5 rounded-full transition-transform"
          style={{
            backgroundColor: checked ? 'var(--accent-fg)' : 'var(--text-muted)',
            transform: checked ? 'translateX(13px)' : 'translateX(2px)',
          }}
        />
      </span>
    </button>
  );
}

function SliderRow({
  id,
  label,
  value,
  valueLabel,
  min,
  max,
  step = 1,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
}) {
  return (
    <div className="space-y-1.5 py-1.5">
      <div className="flex items-center justify-between text-sm">
        <label htmlFor={id}>{label}</label>
        <span className="font-mono-num text-xs font-semibold" style={{ color: 'var(--highlight)' }}>
          {valueLabel}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        onPointerUp={(e) => onCommit?.(parseInt(e.currentTarget.value, 10))}
        onKeyUp={(e) => onCommit?.(parseInt(e.currentTarget.value, 10))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full"
        style={{
          backgroundColor: 'var(--surface-2)',
          accentColor: 'var(--highlight)',
        }}
      />
    </div>
  );
}

export function SettingsPopover({
  open,
  onClose,
  containerRef,
  lang,
  onLanguageChange,
  theme,
  onThemeChange,
  prefs,
  onPrefsChange,
  maia3Status,
  onClearMaia3Cache,
  isAIConfigured,
  onOpenAiSettings,
}: SettingsPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const boundary = containerRef?.current ?? ref.current;
      if (boundary && !boundary.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        const trigger = containerRef?.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]');
        trigger?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, containerRef]);

  if (!open) return null;

  const update = (patch: Partial<AnalysisPreferences>) => {
    onPrefsChange({ ...prefs, ...patch });
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t.header.menuTitle}
      className="fixed inset-x-3 top-14 z-50 max-h-[calc(100dvh-72px)] overflow-hidden shadow-2xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[330px] sm:max-w-[calc(100vw-24px)]"
      style={{
        backgroundColor: 'var(--surface)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-lg)',
        color: 'var(--text)',
      }}
    >
      <div className="max-h-[78vh] divide-y overflow-y-auto" style={{ borderColor: 'var(--border)' }}>
        {/* Theme + Language */}
        <div className="space-y-3 p-3.5">
          <div>
            <div
              className="mb-2 text-xs font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.popover.themeSection}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {THEME_ORDER.map((id) => {
                const item = THEMES[id];
                const active = theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onThemeChange(id)}
                    className="flex items-center gap-2 px-2.5 py-2 text-left text-xs font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                      border: active
                        ? '1px solid var(--highlight)'
                        : '1px solid transparent',
                      borderRadius: 'var(--radius)',
                      color: 'var(--text)',
                    }}
                  >
                    {/* Tiny 2x2 board preview swatch */}
                    <span
                      className="grid h-4 w-4 shrink-0 grid-cols-2 overflow-hidden rounded-[2px]"
                      style={{ border: '1px solid var(--border-strong)' }}
                    >
                      <span style={{ backgroundColor: item.boardLight }} />
                      <span style={{ backgroundColor: item.boardDark }} />
                      <span style={{ backgroundColor: item.boardDark }} />
                      <span style={{ backgroundColor: item.boardLight }} />
                    </span>
                    <span className="truncate">{item.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.popover.languageSection}
            </span>
            <div
              className="inline-flex p-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {(
                [
                  { id: 'en', label: 'English' },
                  { id: 'es', label: 'Español' },
                ] as const
              ).map((opt) => {
                const active = lang === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onLanguageChange(opt.id)}
                    className="px-2.5 py-1 text-[11px] font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Engine & Arrows sliders (Lichess-style) */}
        <div className="space-y-1.5 p-3.5">
          <div
            className="mb-1 text-xs font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            {t.popover.engineSection}
          </div>

          <ToggleRow
            label={t.popover.localEngineToggle}
            checked={prefs.engineEnabled}
            onChange={(engineEnabled) => update({ engineEnabled })}
          />

          <SliderRow
            id="caissa-slider-arrows"
            label={t.popover.arrowsLabel}
            value={prefs.arrowCount}
            valueLabel={prefs.arrowCount === 0 ? t.popover.arrowsOff : String(prefs.arrowCount)}
            min={0}
            max={5}
            onChange={(arrowCount) =>
              update({
                arrowCount,
                // Ensure Stockfish computes at least as many lines as arrows requested
                multiPv: arrowCount > prefs.multiPv ? arrowCount : prefs.multiPv,
              })
            }
          />

          <SliderRow
            id="caissa-slider-multipv"
            label={t.popover.multiPvLabel}
            value={prefs.multiPv}
            valueLabel={String(prefs.multiPv)}
            min={1}
            max={5}
            onChange={(multiPv) =>
              update({
                multiPv,
                arrowCount: Math.min(prefs.arrowCount, multiPv),
              })
            }
          />

          <SliderRow
            id="caissa-slider-depth"
            label={t.popover.depthLabel}
            value={prefs.engineDepth}
            valueLabel={`d${prefs.engineDepth}`}
            min={10}
            max={20}
            onChange={(engineDepth) => update({ engineDepth })}
          />

          <div
            className="mt-2 pt-2"
            style={{ borderTop: '1px solid var(--border)' }}
          >
            <ToggleRow
              label={
                lang === 'es' ? 'Lente humana por ELO (Maia-3)' : 'Human ELO lens (Maia-3)'
              }
              checked={prefs.maia3Enabled}
              onChange={(maia3Enabled) => update({ maia3Enabled })}
            />
            <div
              className="flex items-center justify-between gap-2 text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {(() => {
                const statusText =
                  maia3Status?.status === 'downloading'
                    ? lang === 'es'
                      ? `Descargando Maia-3… ${maia3Status.progress}%`
                      : `Downloading Maia-3… ${maia3Status.progress}%`
                    : maia3Status?.status === 'initializing'
                      ? lang === 'es'
                        ? 'Inicializando ONNX…'
                        : 'Initializing ONNX…'
                      : maia3Status?.status === 'ready'
                        ? lang === 'es'
                          ? `Lista (${maia3Status.backend?.toUpperCase() ?? 'WASM'})`
                          : `Ready (${maia3Status.backend?.toUpperCase() ?? 'WASM'})`
                        : maia3Status?.status === 'error'
                          ? maia3Status.error || 'Error'
                          : maia3Status?.cachedLocally
                            ? lang === 'es'
                              ? 'En caché local (10.8 MB)'
                              : 'Cached locally (10.8 MB)'
                            : lang === 'es'
                              ? 'Descarga ~11 MB bajo demanda'
                              : 'Downloads ~11 MB on demand';
                return (
                  <span className="truncate" title={statusText}>
                    {statusText}
                  </span>
                );
              })()}
              {maia3Status?.cachedLocally && onClearMaia3Cache && (
                <button
                  type="button"
                  onClick={onClearMaia3Cache}
                  className="shrink-0 underline underline-offset-2 transition hover:opacity-80"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {lang === 'es' ? 'Borrar caché' : 'Clear cache'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Reading & Accessibility */}
        <div className="space-y-2.5 p-3.5">
          <div
            className="text-xs font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            {t.popover.readingSection}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">{t.popover.textSizeLabel}</span>
            <div
              className="inline-flex p-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {(['normal', 'large', 'xlarge'] as const).map((sz) => {
                const active = prefs.textScale === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => update({ textScale: sz })}
                    className="cursor-pointer px-2 py-1 text-xs font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {t.popover.textSizeOptions[sz]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">{t.popover.fontLabel}</span>
            <div
              className="inline-flex p-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {(['editorial', 'sans'] as const).map((f) => {
                const active = prefs.coachFont === f;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => update({ coachFont: f })}
                    className="cursor-pointer px-2 py-1 text-xs font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {t.popover.fontOptions[f]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">{lang === 'es' ? 'Estilo Coach' : 'Coach mode'}</span>
            <div
              className="inline-flex p-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {(
                [
                  { id: 'direct', label: lang === 'es' ? 'Directo' : 'Direct' },
                  { id: 'socratic', label: lang === 'es' ? 'Socrático' : 'Socratic' },
                ] as const
              ).map((opt) => {
                const active = prefs.coachMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => update({ coachMode: opt.id })}
                    className="cursor-pointer px-2 py-1 text-xs font-medium transition-colors duration-150"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">{lang === 'es' ? 'Notación' : 'Notation'}</span>
            <div
              className="inline-flex p-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {(
                [
                  { id: 'san-en', label: 'KQRBN' },
                  { id: 'san-es', label: 'RDTAC' },
                  { id: 'figurine', label: '♚♛♜' },
                ] as const
              ).map((opt) => {
                const active = prefs.notationStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => update({ notationStyle: opt.id })}
                    className="font-mono-num cursor-pointer px-2 py-1 text-xs font-medium transition-colors duration-150"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <ToggleRow
            label={t.popover.reduceMotionToggle}
            checked={prefs.reduceMotion}
            onChange={(reduceMotion) => update({ reduceMotion })}
          />
        </div>

        {/* Board display toggles */}
        <div className="space-y-0.5 p-3.5">
          <div
            className="mb-1 text-xs font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            {t.popover.boardSection}
          </div>
          <ToggleRow
            label={t.popover.badgesToggle}
            checked={prefs.showQualityBadges}
            onChange={(showQualityBadges) => update({ showQualityBadges })}
          />
          <ToggleRow
            label={t.popover.coordinatesToggle}
            checked={prefs.showCoordinates}
            onChange={(showCoordinates) => update({ showCoordinates })}
          />
          <ToggleRow
            label={t.popover.soundsToggle}
            checked={prefs.soundEnabled}
            onChange={(soundEnabled) => {
              update({ soundEnabled });
              if (soundEnabled) {
                setChessSoundPack(prefs.soundPack);
                setChessSoundVolume(prefs.soundVolume);
                playChessSound('move', prefs.soundPack);
              }
            }}
          />
          {prefs.soundEnabled && (
            <div className="space-y-1 pb-1">
              <div className="space-y-1.5 pt-1">
                <span className="text-sm">{t.popover.soundPackLabel}</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {SOUND_PACK_ORDER.map((packId) => {
                    const active = prefs.soundPack === packId;
                    return (
                      <button
                        key={packId}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setChessSoundPack(packId);
                          update({ soundPack: packId });
                          if (prefs.soundVolume > 0) playChessSound('move', packId);
                        }}
                        className="cursor-pointer px-2.5 py-1.5 text-left text-xs font-medium transition"
                        style={{
                          backgroundColor: active ? 'var(--surface-2)' : 'transparent',
                          color: active ? 'var(--text)' : 'var(--text-muted)',
                          border: active
                            ? '1px solid var(--highlight)'
                            : '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                        }}
                      >
                        {t.popover.soundPackOptions[packId]}
                      </button>
                    );
                  })}
                </div>
              </div>
              <SliderRow
                id="caissa-slider-volume"
                label={t.popover.soundVolumeLabel}
                value={prefs.soundVolume}
                valueLabel={`${prefs.soundVolume}%`}
                min={0}
                max={100}
                step={5}
                onChange={(soundVolume) => {
                  setChessSoundVolume(soundVolume);
                  update({ soundVolume });
                }}
                onCommit={(vol) => {
                  if (vol > 0) playChessSound('move', prefs.soundPack);
                }}
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1.5">
            <span className="text-sm">{t.popover.highlightStyleLabel}</span>
            <div
              className="inline-flex p-0.5"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {(['tint', 'ring', 'corners'] as const).map((st) => {
                const active = prefs.highlightStyle === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => update({ highlightStyle: st })}
                    className="cursor-pointer px-2 py-1 text-xs font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {t.popover.highlightStyleOptions[st]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* AI Settings shortcut */}
        <div className="p-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAiSettings();
            }}
            className="flex w-full items-center justify-between px-2.5 py-2 text-xs font-medium transition hover:opacity-80"
            style={{
              backgroundColor: 'var(--surface-2)',
              borderRadius: 'var(--radius)',
            }}
          >
            <span className="flex items-center gap-2">
              <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--highlight)' }} />
              <span>{t.popover.openAiSettings}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: isAIConfigured ? 'var(--status-ok)' : 'var(--status-warn)',
                }}
              />
              <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
