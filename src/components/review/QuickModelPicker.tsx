import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronUp, Settings2, Sparkles } from 'lucide-react';
import type { AIConfig, AIProviderId } from '../../types/chess';
import { fetchLocalCliStatus } from '../../ai/aiCoach';
import {
  API_PROVIDER_MODEL_CATALOG,
  buildModelFamilies,
  findFamilyAndEffort,
  getLocalCliModels,
  getSupportedEfforts,
  resolveModelForFamily,
  type ModelOption,
} from '../../ai/modelCatalog';
import { TRANSLATIONS, type Language } from '../../config/i18n';

interface QuickModelPickerProps {
  lang: Language;
  config: AIConfig;
  disabled?: boolean;
  onChangeModel: (nextModel: string) => void;
  onOpenFullSettings: () => void;
}

let cachedAgyLiveModels: ModelOption[] | null = null;

/**
 * Compact inline model + effort selector embedded in the chat composer.
 * Displays a human-readable label (e.g. "Gemini Helium · Medium") and opens
 * an upward popover to switch model or reasoning effort in one click.
 */
export function QuickModelPicker({
  lang,
  config,
  disabled = false,
  onChangeModel,
  onOpenFullSettings,
}: QuickModelPickerProps) {
  const t = TRANSLATIONS[lang];
  const [open, setOpen] = useState(false);
  const [liveAgyModels, setLiveAgyModels] = useState<ModelOption[] | null>(cachedAgyLiveModels);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isLocalCli = config.provider === 'local-cli';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Fetch live `agy models` once when using Local CLI (agy)
  useEffect(() => {
    if (isLocalCli && config.localCli === 'agy' && liveAgyModels === null) {
      void fetchLocalCliStatus().then((status) => {
        const models = status.clis.agy.models;
        if (models && models.length > 0) {
          cachedAgyLiveModels = models;
          setLiveAgyModels(models);
        }
      });
    }
  }, [isLocalCli, config.localCli, liveAgyModels]);

  const options = useMemo<ModelOption[]>(() => {
    if (isLocalCli) {
      return getLocalCliModels(
        config.localCli,
        config.localCli === 'agy' ? liveAgyModels ?? undefined : undefined
      );
    }
    return API_PROVIDER_MODEL_CATALOG[config.provider as Exclude<AIProviderId, 'local-cli'>];
  }, [isLocalCli, config.provider, config.localCli, liveAgyModels]);

  const families = useMemo(() => buildModelFamilies(options), [options]);
  const hasEffortFamilies = useMemo(
    () => families.some((f) => getSupportedEfforts(f).length > 0),
    [families]
  );
  const matched = useMemo(() => findFamilyAndEffort(families, config.model), [families, config.model]);

  const humanLabel = useMemo(() => {
    if (matched) {
      if (matched.effort) {
        return `${matched.family.label} · ${t.settingsModal.effortNames[matched.effort]}`;
      }
      return matched.family.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
    }
    const directOpt = options.find((o) => o.id === config.model);
    if (directOpt) {
      return directOpt.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
    }
    return config.model || 'Model';
  }, [matched, options, config.model, t.settingsModal.effortNames]);

  const activeFamily = matched?.family ?? null;
  const activeEffort = matched?.effort ?? null;
  const supportedEfforts = activeFamily ? getSupportedEfforts(activeFamily) : [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t.review.quickModelTitle}
        className="inline-flex max-w-[155px] cursor-pointer items-center gap-1.5 px-2 py-1 text-xs font-medium transition hover:opacity-85 disabled:cursor-default disabled:opacity-50 sm:max-w-[230px]"
        style={{
          backgroundColor: open ? 'var(--surface-hover)' : 'transparent',
          color: 'var(--text-secondary)',
          borderRadius: 'var(--radius)',
        }}
      >
        <Sparkles className="h-3 w-3 shrink-0" style={{ color: 'var(--highlight)' }} />
        <span className="truncate">{humanLabel}</span>
        <ChevronUp
          className={`h-3 w-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t.review.quickModelTitle}
          className="fixed inset-x-3 bottom-3 z-50 max-h-[70dvh] overflow-hidden pb-[env(safe-area-inset-bottom)] shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:z-40 sm:mb-2 sm:w-68 sm:max-w-[calc(100vw-32px)] sm:pb-0"
          style={{
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-lg)',
            color: 'var(--text)',
          }}
        >
          {/* Model list */}
          <div className="max-h-56 overflow-y-auto p-1.5">
            {hasEffortFamilies
              ? families.map((fam) => {
                  const isSelected = activeFamily?.familyId === fam.familyId;
                  return (
                    <button
                      key={fam.familyId}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const nextId = resolveModelForFamily(fam, activeEffort ?? 'low');
                        onChangeModel(nextId);
                        if (getSupportedEfforts(fam).length === 0) {
                          setOpen(false);
                        }
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition hover:opacity-90"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                        color: isSelected ? 'var(--text)' : 'var(--text-secondary)',
                        fontWeight: isSelected ? 600 : 400,
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <span className="truncate">{fam.label}</span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--highlight)' }} />
                      )}
                    </button>
                  );
                })
              : options.map((opt) => {
                  const isSelected = config.model === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onChangeModel(opt.id);
                        setOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition hover:opacity-90"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                        color: isSelected ? 'var(--text)' : 'var(--text-secondary)',
                        fontWeight: isSelected ? 600 : 400,
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--highlight)' }} />
                      )}
                    </button>
                  );
                })}
          </div>

          {/* Effort selector pills when the chosen model family supports effort variants */}
          {hasEffortFamilies && activeFamily && supportedEfforts.length > 0 && (
            <div
              className="space-y-1.5 px-2.5 py-2"
              style={{ borderTop: '1px solid var(--border)' }}
            >
              <div
                className="text-xs font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                {t.settingsModal.effortLabel}
              </div>
              <div
                className="grid gap-1"
                style={{
                  gridTemplateColumns: `repeat(${supportedEfforts.length}, minmax(0, 1fr))`,
                }}
              >
                {supportedEfforts.map((eff) => {
                  const isSelected = activeEffort === eff;
                  return (
                    <button
                      key={eff}
                      type="button"
                      onClick={() => {
                        onChangeModel(activeFamily.efforts[eff]!);
                        setOpen(false);
                      }}
                      className="cursor-pointer py-1 text-xs font-medium transition"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent)' : 'var(--surface-2)',
                        color: isSelected ? 'var(--accent-fg)' : 'var(--text)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      {t.settingsModal.effortNames[eff]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Shortcut to full AI settings */}
          <div className="p-1.5" style={{ borderTop: '1px solid var(--border)' }}>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenFullSettings();
              }}
              className="flex w-full cursor-pointer items-center gap-2 px-2 py-1.5 text-xs font-medium transition hover:opacity-80"
              style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius)' }}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{t.review.quickModelAllSettings}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
