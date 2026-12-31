import type {
  AIConfig,
  AnalyzedMove,
  ChatMessage,
  EngineLine,
  GameData,
  LocalCliId,
} from '../types/chess';
import { buildCoachContextText, extractBoardFacts } from '../engine/boardFacts';
import { formatScore } from '../engine/classification';
import { formatPvWithNumbers } from '../engine/stockfish';
import { TRANSLATIONS } from '../config/i18n';
import { PROVIDER_PRESETS } from '../config/storage';

interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function buildSystemPrompt(config: AIConfig): string {
  if (config.language === 'en') {
    return `You are cAIssa, an expert, friendly chess coach explaining Stockfish analysis to a ~${config.playerElo} ELO player.

STRICT RULES:
1. NEVER calculate your own chess lines or invent tactics. Base every tactical claim strictly on the verified Stockfish + chess.js data provided.
2. Explain the HUMAN idea ("why"): king safety, hanging pieces, center control, development, piece activity, forks/pins/discovered attacks shown by the engine line.
3. Keep it clear, encouraging, and concise (around 100–160 words). Avoid robotic recitation of long variations; mention only the key 1–3 moves that illustrate the point.
4. Structure your initial move explanation with:
   - **Verdict**: 1 punchy sentence summarizing the move.
   - **Why**: The concrete tactical or positional reason backed by the engine line.
   - **Better plan / takeaway**: What to look for next time (or why the played move was strong).`;
  }

  return `Eres cAIssa, una entrenadora de ajedrez experta, cercana y muy clara. Explicas el análisis de Stockfish a un jugador de aproximadamente ${config.playerElo} ELO.

REGLAS ESTRICTAS:
1. NUNCA calcules variantes por tu cuenta ni inventes tácticas, piezas o casillas. Apóyate SIEMPRE en los datos verificados por Stockfish y chess.js que se te dan en el contexto.
2. Traduce el cálculo del motor a IDEAS HUMANAS comprensibles: piezas colgadas, seguridad del rey, desarrollo, control del centro, clavadas, horquillas, actividad de piezas o estructura de peones.
3. Sé directa, didáctica y concisa (entre 100 y 170 palabras). No recites listas robóticas de jugadas; menciona solo las 1–3 jugadas clave de la línea de Stockfish que demuestran el concepto.
4. Para explicar una jugada usa esta estructura ligera en Markdown:
   - **Resumen**: 1 frase directa sobre qué tal fue la jugada.
   - **El porqué**: Qué amenaza permite (o crea) basándote en la línea de Stockfish.
   - **Clave para mejorar**: La idea práctica detrás de la mejor jugada (o el principio a recordar).`;
}

async function streamOpenAICompatible(
  config: AIConfig,
  messages: LLMMessage[],
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'cAIssa Chess Coach';
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: config.model,
      messages,
      stream: true,
      temperature: 0.35,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(formatProviderError(config.provider, response.status, errBody, config.language));
  }

  if (!response.body) {
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const full = data.choices?.[0]?.message?.content ?? '';
    if (full) onDelta(full);
    return full;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // Ignore partial SSE JSON frames
      }
    }
  }

  return fullText;
}

async function streamAnthropic(
  config: AIConfig,
  messages: LLMMessage[],
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;

  const systemMsg = messages.find((m) => m.role === 'system')?.content ?? '';
  const chatMessages = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    signal,
    body: JSON.stringify({
      model: config.model,
      max_tokens: 700,
      temperature: 0.35,
      system: systemMsg,
      messages: chatMessages,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(formatProviderError('anthropic', response.status, errBody, config.language));
  }

  if (!response.body) {
    const data = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const full = data.content?.map((c) => c.text ?? '').join('') ?? '';
    if (full) onDelta(full);
    return full;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      try {
        const parsed = JSON.parse(payload) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
          fullText += parsed.delta.text;
          onDelta(parsed.delta.text);
        }
      } catch {
        // Ignore non-delta SSE events
      }
    }
  }

  return fullText;
}

function formatProviderError(
  provider: string,
  status: number,
  body: string,
  lang: 'en' | 'es' = 'en'
): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
    else if (parsed.message) detail = parsed.message;
  } catch {
    detail = body.slice(0, 180);
  }
  if (lang === 'en') {
    if (status === 401 || status === 403) {
      return `Invalid API Key or missing permissions for ${provider} (HTTP ${status}). ${detail}`;
    }
    if (status === 429) {
      return `Rate limit / quota reached on ${provider} (HTTP 429). ${detail}`;
    }
    return `Provider error on ${provider} (HTTP ${status}): ${detail || 'Check model and endpoint.'}`;
  }
  if (status === 401 || status === 403) {
    return `API Key inválida o sin permisos en ${provider} (HTTP ${status}). ${detail}`;
  }
  if (status === 429) {
    return `Límite de cuota / rate limit alcanzado en ${provider} (HTTP 429). ${detail}`;
  }
  return `Error del proveedor ${provider} (HTTP ${status}): ${detail || 'Revisa modelo y endpoint.'}`;
}

export function validateAIConfig(config: AIConfig): string | null {
  const t = TRANSLATIONS[config.language];
  const preset = PROVIDER_PRESETS[config.provider];
  if (preset.requiresKey && !config.apiKey.trim()) {
    return t.errors.missingKey(preset.name);
  }
  if (!config.model.trim()) {
    return t.errors.missingModel;
  }
  return null;
}

import type { ModelOption } from './modelCatalog';

export interface LocalCliStatus {
  bridgeAvailable: boolean;
  clis: Record<
    LocalCliId,
    { installed: boolean; path: string | null; models?: ModelOption[] }
  >;
}

export async function fetchLocalCliStatus(forceRefresh = false): Promise<LocalCliStatus> {
  try {
    const res = await fetch(
      forceRefresh ? '/api/local-cli/status?refresh=1' : '/api/local-cli/status'
    );
    if (!res.ok) throw new Error('Unavailable');
    return (await res.json()) as LocalCliStatus;
  } catch {
    return {
      bridgeAvailable: false,
      clis: {
        agy: { installed: false, path: null, models: [] },
        claude: { installed: false, path: null, models: [] },
        codex: { installed: false, path: null, models: [] },
        gemini: { installed: false, path: null, models: [] },
      },
    };
  }
}

async function streamLocalCli(
  config: AIConfig,
  messages: LLMMessage[],
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const response = await fetch('/api/local-cli/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      cli: config.localCli,
      model: config.model,
      messages,
    }),
  });

  if (!response.ok) {
    let errText = '';
    try {
      const parsed = (await response.json()) as { error?: string };
      errText = parsed.error ?? '';
    } catch {
      errText = await response.text().catch(() => '');
    }
    throw new Error(
      errText || `Local CLI bridge error (HTTP ${response.status}). Make sure cAIssa runs via npm run dev.`
    );
  }

  if (!response.body) {
    throw new Error('Local CLI response stream unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      let parsed: { delta?: string; error?: string };
      try {
        parsed = JSON.parse(payload) as { delta?: string; error?: string };
      } catch {
        continue;
      }
      if (parsed.error) {
        throw new Error(parsed.error);
      }
      if (parsed.delta) {
        fullText += parsed.delta;
        onDelta(parsed.delta);
      }
    }
  }

  return fullText;
}

async function runLLMStream(
  config: AIConfig,
  messages: LLMMessage[],
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const validationError = validateAIConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }

  if (config.provider === 'local-cli') {
    return streamLocalCli(config, messages, onDelta, signal);
  }
  if (config.provider === 'anthropic') {
    return streamAnthropic(config, messages, onDelta, signal);
  }
  return streamOpenAICompatible(config, messages, onDelta, signal);
}

export function buildExplanationCacheKey(
  gameId: string,
  ply: number,
  config: AIConfig
): string {
  const providerKey =
    config.provider === 'local-cli' ? `local-cli:${config.localCli}` : config.provider;
  return `${gameId}:${ply}:${providerKey}:${config.model}:${config.playerElo}:${config.language}`;
}

/**
 * Build a self-contained Stockfish-verified prompt for users who want to paste it
 * into their ChatGPT Plus / Claude Pro / Gemini web subscription without an API key.
 */
export function buildStandaloneCoachPrompt(
  game: GameData,
  move: AnalyzedMove,
  playerElo: number,
  language: 'en' | 'es'
): string {
  const facts = extractBoardFacts(move);
  const context = buildCoachContextText(game, move, facts, playerElo, language);
  if (language === 'en') {
    return `Act as a friendly chess coach for a ~${playerElo} ELO player. Do NOT calculate your own lines or invent tactics — rely strictly on the verified Stockfish + chess.js data below. Explain clearly why **${move.san}** got this evaluation and the human idea behind the best move.\n\n${context}`;
  }
  return `Actúa como un entrenador de ajedrez cercano para un jugador de ~${playerElo} ELO. NO calcules variantes por tu cuenta ni inventes tácticas: apóyate estrictamente en los datos verificados de Stockfish + chess.js de abajo. Explica con claridad por qué **${move.san}** recibió esta valoración y la idea humana detrás de la mejor jugada.\n\n${context}`;
}

/**
 * Generate a grounded explanation for a specific move in the game.
 */
export async function streamMoveExplanation(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const { config, game, move, onDelta, signal } = params;
  const facts = extractBoardFacts(move);
  const context = buildCoachContextText(game, move, facts, config.playerElo, config.language);

  const userPrompt =
    config.language === 'en'
      ? `${context}\n\nExplain why **${move.san}** received this evaluation and what the key chess idea is.`
      : `${context}\n\nExplícame por qué **${move.san}** recibió esta valoración y cuál es la idea ajedrecística clave frente a la mejor opción de Stockfish.`;

  const messages: LLMMessage[] = [
    { role: 'system', content: buildSystemPrompt(config) },
    { role: 'user', content: userPrompt },
  ];

  return runLLMStream(config, messages, onDelta, signal);
}

export interface WhatIfContext {
  playedSan: string;
  fenAfterAlternative: string;
  evalBefore: string;
  evalAfterAlternative: string;
  refutationLine: EngineLine | null;
}

/**
 * Stream a follow-up answer in the Coach chat (including "What if I played X?" explorations).
 */
export async function streamCoachFollowUp(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  history: ChatMessage[];
  question: string;
  whatIf?: WhatIfContext | null;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const { config, game, move, history, question, whatIf, onDelta, signal } = params;
  const facts = extractBoardFacts(move);
  const context = buildCoachContextText(game, move, facts, config.playerElo, config.language);

  let extraBlock = '';
  if (whatIf) {
    const refutationFormatted =
      whatIf.refutationLine && whatIf.refutationLine.pvSan.length > 0
        ? formatPvWithNumbers(whatIf.fenAfterAlternative, whatIf.refutationLine.pvSan, 6)
        : config.language === 'en'
          ? 'unavailable'
          : 'no disponible';
    extraBlock =
      config.language === 'en'
        ? `\n\n=== ALTERNATIVE MOVE TESTED BY USER ("WHAT IF?") ===
Alternative move tested on the board: **${whatIf.playedSan}**
Stockfish eval before: ${whatIf.evalBefore} → after ${whatIf.playedSan}: ${whatIf.evalAfterAlternative}
Best Stockfish reply after ${whatIf.playedSan}: ${refutationFormatted} (${formatScore(
            whatIf.refutationLine?.score ?? null
          )})`
        : `\n\n=== JUGADA ALTERNATIVA PROBADA POR EL USUARIO ("¿Y SI...?") ===
Jugada alternativa probada en el tablero: **${whatIf.playedSan}**
Evaluación Stockfish antes: ${whatIf.evalBefore} → tras ${whatIf.playedSan}: ${whatIf.evalAfterAlternative}
Mejor respuesta de Stockfish tras ${whatIf.playedSan}: ${refutationFormatted} (${formatScore(
            whatIf.refutationLine?.score ?? null
          )})`;
  }

  const followUpIntro =
    config.language === 'en'
      ? 'The student has a follow-up question about this position. Answer concisely relying only on the verified analysis.'
      : 'El alumno tiene una pregunta de seguimiento sobre esta posición. Responde de forma concisa y apoyándote solo en el análisis verificado.';

  const messages: LLMMessage[] = [
    { role: 'system', content: buildSystemPrompt(config) },
    {
      role: 'user',
      content: `${context}${extraBlock}\n\n${followUpIntro}`,
    },
    ...history.map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: 'user', content: question },
  ];

  return runLLMStream(config, messages, onDelta, signal);
}
