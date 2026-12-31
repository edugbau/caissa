import type { AIConfig, AIProviderId, GameData, LocalCliId } from '../types/chess';
import { loadSavedLanguage } from './i18n';

const AI_CONFIG_KEY = 'caissa:ai-config:v1';
const AI_KEY_STORAGE_MODE_KEY = 'caissa:ai-key-session-only:v1';
const AI_SESSION_API_KEY = 'caissa:ai-api-key:session:v1';
const LICHESS_USER_KEY = 'caissa:lichess-username:v1';
const CHESSCOM_USER_KEY = 'caissa:chesscom-username:v1';
const LAST_GAME_KEY = 'caissa:last-game:v1';
const EXPLANATION_CACHE_KEY = 'caissa:explanation-cache:v1';

export interface ProviderPreset {
  id: AIProviderId;
  name: string;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresKey: boolean;
  keyPlaceholder: string;
  docsHint: string;
}

export const PROVIDER_PRESETS: Record<AIProviderId, ProviderPreset> = {
  'local-cli': {
    id: 'local-cli',
    name: 'Local CLI (Sub)',
    defaultBaseUrl: '/api/local-cli',
    defaultModel: 'default',
    suggestedModels: ['default'],
    requiresKey: false,
    keyPlaceholder: '(uses your CLI subscription login)',
    docsHint: 'Uses your locally logged-in Claude Code, OpenAI Codex, or Gemini CLI subscription.',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    docsHint: 'Rápido y barato con gpt-4o-mini / gpt-4.1-mini.',
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    requiresKey: true,
    keyPlaceholder: 'AIza...',
    docsHint: 'Excelente relación calidad/precio (tiene tier gratuito en AI Studio).',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    suggestedModels: [
      'claude-3-5-haiku-latest',
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
    ],
    requiresKey: true,
    keyPlaceholder: 'sk-ant-...',
    docsHint: 'Explicaciones muy pedagógicas y claras.',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    suggestedModels: [
      'google/gemini-2.5-flash',
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'deepseek/deepseek-chat',
    ],
    requiresKey: true,
    keyPlaceholder: 'sk-or-v1-...',
    docsHint: 'Una sola API Key para decenas de modelos.',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Local)',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:14b',
    suggestedModels: ['qwen2.5:14b', 'llama3.1:8b', 'gemma3:12b', 'mistral'],
    requiresKey: false,
    keyPlaceholder: '(no hace falta API Key)',
    docsHint: '100% privado y gratis en tu PC. Recuerda tener OLLAMA_ORIGINS="*" si pide CORS.',
  },
  custom: {
    id: 'custom',
    name: 'OpenAI-Compatible (Groq, DeepSeek, LM Studio...)',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'deepseek-chat'],
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    docsHint: 'Any OpenAI-compatible /chat/completions endpoint.',
  },
};

export function getDefaultAIConfig(): AIConfig {
  return {
    provider: 'gemini',
    localCli: 'claude',
    apiKey: '',
    model: PROVIDER_PRESETS.gemini.defaultModel,
    baseUrl: PROVIDER_PRESETS.gemini.defaultBaseUrl,
    playerElo: 1200,
    language: loadSavedLanguage(),
  };
}

export function isApiKeySessionOnly(): boolean {
  try {
    return localStorage.getItem(AI_KEY_STORAGE_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setApiKeySessionOnly(sessionOnly: boolean): void {
  try {
    localStorage.setItem(AI_KEY_STORAGE_MODE_KEY, sessionOnly ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadAIConfig(): AIConfig {
  const defaults = getDefaultAIConfig();
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AIConfig>;
    const provider: AIProviderId =
      parsed.provider && parsed.provider in PROVIDER_PRESETS ? parsed.provider : 'gemini';
    const localCli: LocalCliId =
      parsed.localCli === 'agy' ||
      parsed.localCli === 'claude' ||
      parsed.localCli === 'codex' ||
      parsed.localCli === 'gemini'
        ? parsed.localCli
        : 'agy';
    const preset = PROVIDER_PRESETS[provider];
    const sessionOnly = isApiKeySessionOnly();
    const sessionKey = sessionOnly
      ? (() => {
          try {
            return sessionStorage.getItem(AI_SESSION_API_KEY) ?? '';
          } catch {
            return '';
          }
        })()
      : '';
    const apiKey = sessionOnly
      ? sessionKey
      : typeof parsed.apiKey === 'string'
        ? parsed.apiKey
        : '';
    return {
      provider,
      localCli,
      apiKey,
      model: typeof parsed.model === 'string' && parsed.model ? parsed.model : preset.defaultModel,
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl
          ? parsed.baseUrl
          : preset.defaultBaseUrl,
      playerElo:
        typeof parsed.playerElo === 'number' && parsed.playerElo >= 400
          ? parsed.playerElo
          : 1200,
      language:
        parsed.language === 'en' || parsed.language === 'es'
          ? parsed.language
          : defaults.language,
    };
  } catch {
    return defaults;
  }
}

export function saveAIConfig(config: AIConfig): void {
  try {
    const sessionOnly = isApiKeySessionOnly();
    if (sessionOnly) {
      try {
        if (config.apiKey.trim()) {
          sessionStorage.setItem(AI_SESSION_API_KEY, config.apiKey);
        } else {
          sessionStorage.removeItem(AI_SESSION_API_KEY);
        }
      } catch {
        // ignore
      }
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ ...config, apiKey: '' }));
    } else {
      try {
        sessionStorage.removeItem(AI_SESSION_API_KEY);
      } catch {
        // ignore
      }
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore quota errors
  }
}

export function loadSavedLichessUsername(): string {
  try {
    return localStorage.getItem(LICHESS_USER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveLichessUsername(username: string): void {
  try {
    localStorage.setItem(LICHESS_USER_KEY, username.trim());
  } catch {
    // Ignore
  }
}

export function loadSavedChessComUsername(): string {
  try {
    return localStorage.getItem(CHESSCOM_USER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveChessComUsername(username: string): void {
  try {
    localStorage.setItem(CHESSCOM_USER_KEY, username.trim());
  } catch {
    // Ignore
  }
}

export interface PersistedGameState {
  game: GameData;
  currentPly: number;
  orientation: 'white' | 'black';
}

export function loadLastGameState(): PersistedGameState | null {
  try {
    const raw = localStorage.getItem(LAST_GAME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedGameState>;
    if (
      !parsed.game ||
      typeof parsed.game.id !== 'string' ||
      typeof parsed.game.initialFen !== 'string' ||
      !Array.isArray(parsed.game.moves)
    ) {
      return null;
    }
    const orientation: 'white' | 'black' = parsed.orientation === 'black' ? 'black' : 'white';
    const currentPly =
      typeof parsed.currentPly === 'number' && Number.isFinite(parsed.currentPly)
        ? Math.max(0, Math.min(parsed.game.moves.length, Math.round(parsed.currentPly)))
        : 0;
    return { game: parsed.game, currentPly, orientation };
  } catch {
    return null;
  }
}

export function saveLastGameState(state: PersistedGameState): void {
  try {
    // Trim heavy topLinesBefore beyond top 1 PV so localStorage stays fast and well under quota
    const compactGame: GameData = {
      ...state.game,
      moves: state.game.moves.map((m) => ({
        ...m,
        topLinesBefore: m.topLinesBefore.slice(0, 2),
      })),
    };
    localStorage.setItem(
      LAST_GAME_KEY,
      JSON.stringify({
        game: compactGame,
        currentPly: state.currentPly,
        orientation: state.orientation,
      })
    );
  } catch {
    // Ignore quota errors
  }
}

const MAX_CACHE_ENTRIES = 120;
let explanationCacheMemo: Record<string, string> | null = null;

function readExplanationCacheMap(): Record<string, string> {
  if (explanationCacheMemo) return explanationCacheMemo;
  try {
    const raw = localStorage.getItem(EXPLANATION_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    explanationCacheMemo =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, string>)
        : {};
  } catch {
    explanationCacheMemo = {};
  }
  return explanationCacheMemo;
}

export function getCachedExplanation(cacheKey: string): string | null {
  const map = readExplanationCacheMap();
  return typeof map[cacheKey] === 'string' ? map[cacheKey] : null;
}

export function setCachedExplanation(cacheKey: string, text: string): void {
  try {
    const map = { ...readExplanationCacheMap(), [cacheKey]: text };
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHE_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_CACHE_ENTRIES)) {
        delete map[oldKey];
      }
    }
    explanationCacheMemo = map;
    localStorage.setItem(EXPLANATION_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}
