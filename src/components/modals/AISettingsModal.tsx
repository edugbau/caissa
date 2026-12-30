import { useState, useEffect, useMemo } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type { AIConfig, AIProviderId, LocalCliId } from '../../types/chess';
import { PROVIDER_PRESETS } from '../../config/storage';
import { fetchLocalCliStatus, type LocalCliStatus } from '../../ai/aiCoach';
import {
  API_PROVIDER_MODEL_CATALOG,
  buildModelFamilies,
  findFamilyAndEffort,
  getLocalCliModels,
  getSupportedEfforts,
  resolveModelForFamily,
  type EffortLevel,
  type ModelOption,
} from '../../ai/modelCatalog';
import { TRANSLATIONS, type Language } from '../../config/i18n';

interface AISettingsModalProps {
  lang: Language;
  open: boolean;
  config: AIConfig;
  onSave: (config: AIConfig) => void;
  onClose: () => void;
}

const PROVIDER_ORDER: AIProviderId[] = [
  'local-cli',
  'gemini',
  'openai',
  'anthropic',
  'openrouter',
  'ollama',
  'custom',
];

const LOCAL_CLI_OPTIONS: Array<{
  id: LocalCliId;
  name: string;
  subLabel: string;
  installCmd: string;
  loginCmd: string;
}> = [
  {
    id: 'agy',
    name: 'Antigravity (agy)',
    subLabel: 'Google Antigravity',
    installCmd: 'agy login',
    loginCmd: 'agy login',
  },
  {
    id: 'claude',
    name: 'Claude Code',
    subLabel: 'Claude Pro / Max',
    installCmd: 'npm i -g @anthropic-ai/claude-code && claude login',
    loginCmd: 'claude login',
  },
  {
    id: 'codex',
    name: 'OpenAI Codex',
    subLabel: 'ChatGPT Plus / Pro',
    installCmd: 'npm i -g @openai/codex && codex login',
    loginCmd: 'codex login',
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    subLabel: 'Google / Gemini',
    installCmd: 'npm i -g @google/gemini-cli && gemini',
    loginCmd: 'gemini',
  },
];

const ELO_PRESETS = [800, 1200, 1500, 1800, 2200];
const CUSTOM_SENTINEL = '__custom__';

function groupModels(models: ModelOption[]): Array<{ group: string; items: ModelOption[] }> {
  const map = new Map<string, ModelOption[]>();
  for (const m of models) {
    const g = m.group || 'Models';
    const list = map.get(g);
    if (list) list.push(m);
    else map.set(g, [m]);
  }
  return Array.from(map.entries()).map(([group, items]) => ({ group, items }));
}

function GroupedModelSelect({
  value,
  options,
  customLabel,
  effortLabel,
  effortNames,
  onChange,
}: {
  value: string;
  options: ModelOption[];
  customLabel: string;
  effortLabel: string;
  effortNames: Record<EffortLevel, string>;
  onChange: (nextModel: string) => void;
}) {
  const families = useMemo(() => buildModelFamilies(options), [options]);
  const hasEffortFamilies = useMemo(
    () => families.some((f) => getSupportedEfforts(f).length > 0),
    [families]
  );

  const matched = useMemo(() => findFamilyAndEffort(families, value), [families, value]);
  const [customMode, setCustomMode] = useState(() => !matched);

  useEffect(() => {
    setCustomMode(!matched);
  }, [matched]);

  const groups = useMemo(() => groupModels(options), [options]);

  // Split Model + Effort selector when catalog has effort-variant families (e.g. Antigravity)
  if (hasEffortFamilies) {
    const activeFamily = matched?.family ?? null;
    const activeEffort = matched?.effort ?? null;
    const supportedEfforts = activeFamily ? getSupportedEfforts(activeFamily) : [];

    return (
      <div className="space-y-2.5">
        <select
          value={customMode || !activeFamily ? CUSTOM_SENTINEL : activeFamily.familyId}
          onChange={(e) => {
            const pickedId = e.target.value;
            if (pickedId === CUSTOM_SENTINEL) {
              setCustomMode(true);
              return;
            }
            setCustomMode(false);
            const nextFamily = families.find((f) => f.familyId === pickedId);
            if (nextFamily) {
              onChange(resolveModelForFamily(nextFamily, activeEffort ?? 'low'));
            }
          }}
          className="font-mono-num w-full px-3 py-2 text-xs focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-2)',
            color: 'var(--text)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
          }}
        >
          {families.map((fam) => (
            <option key={fam.familyId} value={fam.familyId}>
              {fam.label}
            </option>
          ))}
          <option value={CUSTOM_SENTINEL}>{customLabel}</option>
        </select>

        {!customMode && activeFamily && supportedEfforts.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>{effortLabel}</span>
              <code className="font-mono-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {value}
              </code>
            </div>
            <div
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${supportedEfforts.length}, minmax(0, 1fr))`,
              }}
            >
              {supportedEfforts.map((eff) => {
                const isSelected = activeEffort === eff;
                const concreteId = activeFamily.efforts[eff]!;
                return (
                  <button
                    key={eff}
                    type="button"
                    onClick={() => onChange(concreteId)}
                    className="py-1.5 text-xs font-medium transition"
                    style={{
                      backgroundColor: isSelected ? 'var(--accent)' : 'var(--surface-2)',
                      color: isSelected ? 'var(--accent-fg)' : 'var(--text)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {effortNames[eff]}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {customMode && (
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="model-id..."
            className="font-mono-num w-full bg-transparent px-3 py-2 text-xs focus:outline-none"
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <select
        value={customMode ? CUSTOM_SENTINEL : value}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === CUSTOM_SENTINEL) {
            setCustomMode(true);
          } else {
            setCustomMode(false);
            onChange(picked);
          }
        }}
        className="font-mono-num w-full px-3 py-2 text-xs focus:outline-none"
        style={{
          backgroundColor: 'var(--surface-2)',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
        }}
      >
        {groups.map(({ group, items }) => (
          <optgroup key={group} label={group}>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </optgroup>
        ))}
        <option value={CUSTOM_SENTINEL}>{customLabel}</option>
      </select>

      {customMode && (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="model-id..."
          className="font-mono-num w-full bg-transparent px-3 py-2 text-xs focus:outline-none"
          style={{
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
          }}
        />
      )}
    </div>
  );
}

export function AISettingsModal({
  lang,
  open,
  config,
  onSave,
  onClose,
}: AISettingsModalProps) {
  const [draft, setDraft] = useState<AIConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [cliStatus, setCliStatus] = useState<LocalCliStatus | null>(null);
  const [checkingCli, setCheckingCli] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (open) setDraft(config);
  }, [open, config]);

  const refreshCliStatus = async (forceRefresh = false) => {
    setCheckingCli(true);
    const status = await fetchLocalCliStatus(forceRefresh);
    setCliStatus(status);
    setCheckingCli(false);
  };

  useEffect(() => {
    if (open && draft.provider === 'local-cli') {
      void refreshCliStatus();
    }
  }, [open, draft.provider]);

  const isLocalCli = draft.provider === 'local-cli';
  const activeCliInfo = cliStatus?.clis[draft.localCli];

  const availableModels = useMemo<ModelOption[]>(() => {
    if (isLocalCli) {
      return getLocalCliModels(draft.localCli, activeCliInfo?.models);
    }
    return API_PROVIDER_MODEL_CATALOG[draft.provider as Exclude<AIProviderId, 'local-cli'>];
  }, [isLocalCli, draft.provider, draft.localCli, activeCliInfo?.models]);

  // Auto-heal stale invalid `agy` shorthand models like "helium" / "neon" saved previously
  useEffect(() => {
    if (!open || !isLocalCli || draft.localCli !== 'agy') return;
    const staleMap: Record<string, string> = {
      helium: 'gemini-helium-low',
      neon: 'gemini-4-neon-medium',
      carbon: 'gemini-4-carbon-medium',
      hydrogen: 'gemini-4-hydrogen-medium',
    };
    const replacement = staleMap[draft.model.trim().toLowerCase()];
    if (replacement && availableModels.some((m) => m.id === replacement)) {
      setDraft((prev) => ({ ...prev, model: replacement }));
    }
  }, [open, isLocalCli, draft.localCli, draft.model, availableModels]);

  if (!open) return null;

  const t = TRANSLATIONS[lang];
  const preset = PROVIDER_PRESETS[draft.provider];
  const providerHint = t.settingsModal.providerHints[draft.provider];
  const activeCliMeta =
    LOCAL_CLI_OPTIONS.find((c) => c.id === draft.localCli) ?? LOCAL_CLI_OPTIONS[0];

  const handleProviderChange = (provider: AIProviderId) => {
    const nextPreset = PROVIDER_PRESETS[provider];
    const nextModel =
      provider === 'local-cli'
        ? 'default'
        : API_PROVIDER_MODEL_CATALOG[provider][0]?.id ?? nextPreset.defaultModel;
    setDraft((prev) => ({
      ...prev,
      provider,
      model: nextModel,
      baseUrl: nextPreset.defaultBaseUrl,
    }));
  };

  const handleCopyInstallCmd = async () => {
    const cmd = activeCliInfo?.installed ? activeCliMeta.loginCmd : activeCliMeta.installCmd;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  const liveModelsCount = activeCliInfo?.models?.length ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-settings-title"
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden shadow-2xl"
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
          <div>
            <h2 id="ai-settings-title" className="font-display text-xl font-semibold">
              {t.settingsModal.title}
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.settingsModal.subtitle}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded transition hover:opacity-70"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Provider grid */}
          <div>
            <label className="mb-1.5 block text-xs font-medium">
              {t.settingsModal.providerLabel}
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {PROVIDER_ORDER.map((id) => {
                const p = PROVIDER_PRESETS[id];
                const active = draft.provider === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleProviderChange(id)}
                    className="flex items-center gap-1.5 px-2.5 py-2 text-left text-xs font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--surface-2)',
                      color: active ? 'var(--accent-fg)' : 'var(--text)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {id === 'local-cli' && <Terminal className="h-3.5 w-3.5 shrink-0" />}
                    <span className="truncate">{p.name}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {providerHint.hint}
            </p>
          </div>

          {/* LOCAL CLI (Subscription) CONFIGURATION */}
          {isLocalCli ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">{t.settingsModal.localCliLabel}</label>
                <button
                  type="button"
                  onClick={() => void refreshCliStatus(true)}
                  className="inline-flex items-center gap-1 text-[11px] transition hover:opacity-75"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <RefreshCw className={`h-3 w-3 ${checkingCli ? 'animate-spin' : ''}`} />
                  {checkingCli ? t.settingsModal.localCliChecking : 'Check'}
                </button>
              </div>

              {cliStatus && !cliStatus.bridgeAvailable && (
                <div
                  className="p-2.5 text-[11px]"
                  style={{
                    backgroundColor: 'rgba(229, 143, 42, 0.14)',
                    color: '#e58f2a',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  {t.settingsModal.localCliUnavailable}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {LOCAL_CLI_OPTIONS.map((opt) => {
                  const active = draft.localCli === opt.id;
                  const info = cliStatus?.clis[opt.id];
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          localCli: opt.id,
                          model: 'default',
                        }))
                      }
                      className="flex flex-col gap-1 p-2.5 text-left transition"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                        border: active
                          ? '1px solid var(--highlight)'
                          : '1px solid transparent',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold">{opt.name}</span>
                        {info && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: info.installed
                                ? 'var(--status-ok)'
                                : 'var(--status-warn)',
                            }}
                            title={
                              info.installed
                                ? t.settingsModal.localCliInstalled
                                : t.settingsModal.localCliMissing
                            }
                          />
                        )}
                      </div>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {opt.subLabel}
                      </span>
                      {info && (
                        <span
                          className="font-mono-num text-[11px] font-semibold"
                          style={{
                            color: info.installed ? 'var(--status-ok)' : 'var(--status-warn)',
                          }}
                        >
                          {info.installed
                            ? t.settingsModal.localCliInstalled
                            : t.settingsModal.localCliMissing}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Real grouped model selector (live-populated for agy) */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium">
                    {t.settingsModal.localCliModelOptional}
                  </label>
                  {liveModelsCount > 0 && (
                    <span
                      className="font-mono-num text-xs font-semibold"
                      style={{ color: 'var(--status-ok)' }}
                    >
                      {liveModelsCount} live
                    </span>
                  )}
                </div>
                <GroupedModelSelect
                  value={draft.model}
                  options={availableModels}
                  customLabel={lang === 'es' ? 'Otro ID de modelo…' : 'Custom model ID…'}
                  effortLabel={t.settingsModal.effortLabel}
                  effortNames={t.settingsModal.effortNames}
                  onChange={(model) => setDraft({ ...draft, model })}
                />
              </div>

              {/* Install or login helper command */}
              <div
                className="space-y-1.5 p-2.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <div style={{ color: 'var(--text-muted)' }}>
                  {activeCliInfo?.installed
                    ? t.settingsModal.localCliLoginHint
                    : t.settingsModal.localCliInstallHint}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code
                    className="font-mono-num overflow-x-auto text-[11px]"
                    style={{ color: 'var(--text)' }}
                  >
                    {activeCliInfo?.installed ? activeCliMeta.loginCmd : activeCliMeta.installCmd}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyInstallCmd()}
                    className="shrink-0 p-1 transition hover:opacity-75"
                    title="Copy command"
                  >
                    {copiedCmd ? (
                      <Check className="h-3.5 w-3.5" style={{ color: '#81b64c' }} />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* STANDARD BYOK API KEY CONFIGURATION */
            <>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  {t.settingsModal.apiKeyLabel}{' '}
                  {!preset.requiresKey && t.settingsModal.optional}
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={draft.apiKey}
                    onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                    placeholder={providerHint.keyPlaceholder}
                    className="font-mono-num w-full bg-transparent py-2 pr-9 pl-3 text-xs focus:outline-none"
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    {t.settingsModal.modelLabel}
                  </label>
                  <GroupedModelSelect
                    value={draft.model}
                    options={availableModels}
                    customLabel={lang === 'es' ? 'Otro ID de modelo…' : 'Custom model ID…'}
                    effortLabel={t.settingsModal.effortLabel}
                    effortNames={t.settingsModal.effortNames}
                    onChange={(model) => setDraft({ ...draft, model })}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium">
                    {t.settingsModal.baseUrlLabel}
                  </label>
                  <input
                    type="text"
                    value={draft.baseUrl}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                    className="font-mono-num w-full bg-transparent px-3 py-2 text-xs focus:outline-none"
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                    }}
                  />
                </div>
              </div>
            </>
          )}

          {/* ELO + Language */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settingsModal.eloLabel}
              </label>
              <div className="flex flex-wrap gap-1">
                {ELO_PRESETS.map((elo) => (
                  <button
                    key={elo}
                    type="button"
                    onClick={() => setDraft({ ...draft, playerElo: elo })}
                    className="font-mono-num px-2 py-1 text-xs font-medium transition"
                    style={{
                      backgroundColor:
                        draft.playerElo === elo ? 'var(--accent)' : 'var(--surface-2)',
                      color: draft.playerElo === elo ? 'var(--accent-fg)' : 'var(--text)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {elo}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                {t.settingsModal.languageLabel}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'en', label: 'English' },
                    { id: 'es', label: 'Español' },
                  ] as const
                ).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, language: l.id })}
                    className="py-1 text-xs font-medium transition"
                    style={{
                      backgroundColor:
                        draft.language === l.id ? 'var(--accent)' : 'var(--surface-2)',
                      color: draft.language === l.id ? 'var(--accent-fg)' : 'var(--text)',
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!isLocalCli && (
            <div
              className="flex items-start gap-2 p-2.5 text-[11px]"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius)',
              }}
            >
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{t.settingsModal.privacyNotice}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderRadius: 'var(--radius)',
              }}
            >
              {t.settingsModal.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
                borderRadius: 'var(--radius)',
              }}
            >
              {t.settingsModal.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
