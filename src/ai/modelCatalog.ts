import type { AIProviderId, LocalCliId } from '../types/chess';

export interface ModelOption {
  id: string;
  label: string;
  group?: string;
  recommended?: boolean;
}

/**
 * Verified model IDs for each Local CLI.
 * For `agy`, live `/api/local-cli/status` refreshes this dynamically from `agy models`,
 * and this exact list serves as the offline/initial verified fallback.
 */
export const LOCAL_CLI_MODEL_CATALOG: Record<LocalCliId, ModelOption[]> = {
  agy: [
    { id: 'default', label: 'CLI Default', group: 'Default' },
    { id: 'gemini-helium-low', label: 'Gemini Helium (Low) · Fast', group: 'Gemini Helium', recommended: true },
    { id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)', group: 'Gemini Helium' },
    { id: 'gemini-helium-high', label: 'Gemini Helium (High)', group: 'Gemini Helium' },
    { id: 'gemini-helium-xhigh', label: 'Gemini Helium (XHigh)', group: 'Gemini Helium' },
    { id: 'gemini-4-neon-low', label: 'Gemini Neon (Low)', group: 'Gemini Neon' },
    { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)', group: 'Gemini Neon' },
    { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', group: 'Gemini Neon' },
    { id: 'gemini-4-neon-xhigh', label: 'Gemini Neon (XHigh)', group: 'Gemini Neon' },
    { id: 'gemini-4-carbon-low', label: 'Gemini Carbon (Low)', group: 'Gemini Carbon' },
    { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)', group: 'Gemini Carbon' },
    { id: 'gemini-4-carbon-high', label: 'Gemini Carbon (High)', group: 'Gemini Carbon' },
    { id: 'gemini-4-hydrogen-low', label: 'Gemini Hydrogen (Low)', group: 'Gemini Hydrogen' },
    { id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium)', group: 'Gemini Hydrogen' },
    { id: 'gemini-4-hydrogen-high', label: 'Gemini Hydrogen (High)', group: 'Gemini Hydrogen' },
    { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)', group: 'Claude' },
    { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)', group: 'Claude' },
    { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)', group: 'Claude' },
    { id: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low)', group: 'Claude' },
    { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)', group: 'Claude' },
    { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)', group: 'Claude' },
  ],
  claude: [
    { id: 'default', label: 'CLI Default', group: 'Default' },
    { id: 'haiku', label: 'Claude Haiku (fast)', group: 'Aliases', recommended: true },
    { id: 'sonnet', label: 'Claude Sonnet (balanced)', group: 'Aliases' },
    { id: 'opus', label: 'Claude Opus (deep)', group: 'Aliases' },
    { id: 'claude-3-5-haiku-latest', label: 'claude-3-5-haiku-latest', group: 'Explicit IDs' },
    { id: 'claude-sonnet-4-20250514', label: 'claude-sonnet-4-20250514', group: 'Explicit IDs' },
  ],
  codex: [
    { id: 'default', label: 'CLI Default', group: 'Default' },
    { id: 'gpt-5-codex', label: 'gpt-5-codex', group: 'OpenAI', recommended: true },
    { id: 'gpt-5', label: 'gpt-5', group: 'OpenAI' },
    { id: 'o4-mini', label: 'o4-mini (fast)', group: 'OpenAI' },
    { id: 'o3', label: 'o3 (reasoning)', group: 'OpenAI' },
  ],
  gemini: [
    { id: 'default', label: 'CLI Default', group: 'Default' },
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (fast)', group: 'Gemini', recommended: true },
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (deep)', group: 'Gemini' },
    { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash', group: 'Gemini' },
  ],
};

/**
 * Verified model catalogs for API-key & local HTTP providers.
 */
export const API_PROVIDER_MODEL_CATALOG: Record<Exclude<AIProviderId, 'local-cli'>, ModelOption[]> = {
  gemini: [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (fast & free tier)', group: 'Gemini 2.5', recommended: true },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (deep reasoning)', group: 'Gemini 2.5' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', group: 'Gemini 2.0' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini (fast & cheap)', group: 'GPT-4o', recommended: true },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', group: 'GPT-4.1' },
    { id: 'gpt-4.1', label: 'GPT-4.1', group: 'GPT-4.1' },
    { id: 'gpt-4o', label: 'GPT-4o', group: 'GPT-4o' },
    { id: 'o4-mini', label: 'o4-mini (reasoning)', group: 'Reasoning' },
  ],
  anthropic: [
    { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku (fast)', group: 'Claude', recommended: true },
    { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', group: 'Claude' },
    { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', group: 'Claude' },
  ],
  openrouter: [
    { id: 'google/gemini-2.5-flash', label: 'Google: Gemini 2.5 Flash', group: 'Recommended', recommended: true },
    { id: 'openai/gpt-4o-mini', label: 'OpenAI: GPT-4o mini', group: 'Recommended' },
    { id: 'anthropic/claude-3.5-haiku', label: 'Anthropic: Claude 3.5 Haiku', group: 'Recommended' },
    { id: 'deepseek/deepseek-chat', label: 'DeepSeek Chat', group: 'Value' },
  ],
  ollama: [
    { id: 'qwen2.5:14b', label: 'qwen2.5:14b (recommended local)', group: 'Local', recommended: true },
    { id: 'llama3.1:8b', label: 'llama3.1:8b', group: 'Local' },
    { id: 'gemma3:12b', label: 'gemma3:12b', group: 'Local' },
    { id: 'mistral', label: 'mistral', group: 'Local' },
  ],
  custom: [
    { id: 'llama-3.3-70b-versatile', label: 'Groq: llama-3.3-70b-versatile', group: 'Examples', recommended: true },
    { id: 'deepseek-chat', label: 'DeepSeek: deepseek-chat', group: 'Examples' },
  ],
};

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh';

export const EFFORT_ORDER: EffortLevel[] = ['low', 'medium', 'high', 'xhigh'];

export interface ModelFamily {
  familyId: string;
  label: string;
  efforts: Partial<Record<EffortLevel, string>>;
  /** Set for models without effort variants (e.g. default, Orchestrator) */
  directId?: string;
}

const LABEL_EFFORT_RE = /^(.+?)\s+\((Low|Medium|High|XHigh)\)(?:\s+[—·-].*)?$/i;

/**
 * Group flat model options (e.g. from `agy models`) into distinct model families
 * with their exact supported effort levels, preventing invalid (model, effort) combinations.
 */
export function buildModelFamilies(options: ModelOption[]): ModelFamily[] {
  const families: ModelFamily[] = [];
  const byFamilyLabel = new Map<string, ModelFamily>();

  for (const opt of options) {
    const match = opt.label.match(LABEL_EFFORT_RE);
    if (match) {
      const baseLabel = match[1].trim();
      const effort = match[2].toLowerCase() as EffortLevel;
      const key = baseLabel.toLowerCase();
      let fam = byFamilyLabel.get(key);
      if (!fam) {
        fam = {
          familyId: key.replace(/\s+/g, '-'),
          label: baseLabel,
          efforts: {},
        };
        byFamilyLabel.set(key, fam);
        families.push(fam);
      }
      fam.efforts[effort] = opt.id;
    } else {
      families.push({
        familyId: opt.id,
        label: opt.label,
        efforts: {},
        directId: opt.id,
      });
    }
  }

  return families;
}

export function getSupportedEfforts(family: ModelFamily): EffortLevel[] {
  return EFFORT_ORDER.filter((e) => Boolean(family.efforts[e]));
}

export function findFamilyAndEffort(
  families: ModelFamily[],
  modelId: string
): { family: ModelFamily; effort: EffortLevel | null } | null {
  for (const family of families) {
    if (family.directId === modelId) {
      return { family, effort: null };
    }
    for (const effort of EFFORT_ORDER) {
      if (family.efforts[effort] === modelId) {
        return { family, effort };
      }
    }
  }
  return null;
}

/**
 * Resolve a valid concrete model ID when selecting a family + desired effort.
 * If the desired effort isn't supported by the new family (e.g. xhigh -> Carbon),
 * falls back cleanly to the closest supported effort.
 */
export function resolveModelForFamily(
  family: ModelFamily,
  preferredEffort: EffortLevel | null
): string {
  if (family.directId) return family.directId;
  if (preferredEffort && family.efforts[preferredEffort]) {
    return family.efforts[preferredEffort]!;
  }
  // Closest fallback order based on preferredEffort
  const fallbackOrders: Record<EffortLevel, EffortLevel[]> = {
    xhigh: ['high', 'medium', 'low'],
    high: ['medium', 'xhigh', 'low'],
    medium: ['low', 'high', 'xhigh'],
    low: ['medium', 'high', 'xhigh'],
  };
  const order: EffortLevel[] = preferredEffort
    ? fallbackOrders[preferredEffort]
    : ['low', 'medium', 'high', 'xhigh'];
  for (const candidate of order) {
    if (family.efforts[candidate]) return family.efforts[candidate]!;
  }
  return 'default';
}

/**
 * Resolve the effective model options for a Local CLI, merging live-discovered models
 * (from `agy models`, etc.) cleanly on top of the verified fallback catalog.
 */
export function getLocalCliModels(
  cli: LocalCliId,
  liveModels?: ModelOption[]
): ModelOption[] {
  if (liveModels && liveModels.length > 0) {
    const hasDefault = liveModels.some((m) => m.id === 'default');
    return hasDefault
      ? liveModels
      : [{ id: 'default', label: 'CLI Default', group: 'Default' }, ...liveModels];
  }
  return LOCAL_CLI_MODEL_CATALOG[cli];
}
