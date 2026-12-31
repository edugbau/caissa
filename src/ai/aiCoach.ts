import { Chess } from 'chess.js';
import type {
  AIConfig,
  AnalyzedMove,
  ChatMessage,
  EngineLine,
  GameData,
  LocalCliId,
} from '../types/chess';
import {
  buildCoachContextText,
  extractBoardFacts,
  sanitizePromptField,
} from '../engine/boardFacts';
import { formatScore } from '../engine/classification';
import type { GameSummary } from '../engine/gameSummary';
import type { HumanLensAssessment } from '../engine/maia3Codec';
import type { SyzygyResult } from '../engine/syzygy';
import type { CoachModeOption } from '../config/preferences';
import { formatPvWithNumbers, getStockfishEngine } from '../engine/stockfish';
import { TRANSLATIONS } from '../config/i18n';
import { PROVIDER_PRESETS } from '../config/storage';
import type { ModelOption } from './modelCatalog';
import {
  buildVerifiedLineBundle,
  formatVerifiedLinesForPrompt,
  parseCoachOutput,
  type EvaluateMovesToolCall,
  type ParsedCoachOutput,
  type StructuredCoachResponse,
  type VerifiedLineBundle,
} from './coachSchema';

interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function buildStructuredSystemPrompt(
  config: AIConfig,
  mode: 'explain' | 'followup' | 'compare',
  coachMode: CoachModeOption = 'direct'
): string {
  const isEn = config.language === 'en';
  const langRule = isEn
    ? 'Write all text fields in concise, natural English.'
    : 'Escribe todos los textos en español claro, directo y natural.';

  const antiSlopRules = isEn
    ? `STYLE RULES (STRICT):
- No greetings, filler, meta-talk, or generic chess advice ("develop pieces", "control the center") unless directly proven by the engine lines.
- NEVER invent chess variations. Every step MUST reference one of the verified Stockfish line IDs (L_REF, L_BEST, L_ALT) using their exact 0-based ply indices.
- Be concrete and punchy: explain the exact tactic or positional threat shown by Stockfish for a ~${config.playerElo} ELO player.
- Output ONLY a single raw JSON object (no markdown prose outside JSON).`
    : `REGLAS DE ESTILO (ESTRICTAS):
- Prohibidos saludos, relleno, muletillas o consejos genéricos ("desarrolla tus piezas", "controla el centro") salvo que lo demuestre la línea del motor.
- NUNCA inventes variantes. Cada paso DEBE referenciar uno de los IDs verificados de Stockfish (L_REF, L_BEST, L_ALT) usando sus índices 0-based exactos.
- Sé concreto y directo: explica la táctica o amenaza exacta que muestra Stockfish para un jugador de ~${config.playerElo} ELO.
- Devuelve ÚNICAMENTE un único objeto JSON válido (sin texto fuera del JSON).`;

  if (mode === 'explain' && coachMode === 'socratic') {
    return `You are cAIssa in SOCRATIC COACH mode: guide the student to discover the key idea themselves instead of spoiling the full engine answer immediately.
${langRule}
${antiSlopRules}

REQUIRED JSON SCHEMA (SOCRATIC):
{
  "headline": "Max 12 words framing the critical tension WITHOUT naming the exact best move or full refutation",
  "reply": "1-2 short sentences pointing to the key piece, undefended square, or structural clue, ending with ONE concrete guiding question for the student to answer.",
  "tags": ["1-2 short pattern labels"],
  "steps": [],
  "squares": [["sq", "yellow"|"red"]],
  "arrows": [],
  "followUps": [${
    isEn
      ? '"Reveal the full explanation", "Give me one more clue"'
      : '"Muéstrame la respuesta completa", "Dame otra pista más"'
  }]
}

SOCRATIC RULES:
- Leave "steps" empty and omit "betterPlan" so the student thinks first!
- Highlight only 1-2 clue squares in "squares" (e.g. a weak pawn or undefended piece) — never draw the solution arrow.`;
  }

  if (mode === 'compare') {
    return `You are cAIssa comparing TWO specific candidate moves backed strictly by Stockfish 19 calculations.
${langRule}
${antiSlopRules}

REQUIRED JSON SCHEMA:
{
  "headline": "Max 12 words directly stating why Candidate A outperforms Candidate B (or why they are close)",
  "reply": "2-4 crisp sentences contrasting the concrete tactical/positional difference between Candidate A and Candidate B using only the verified Stockfish lines.",
  "tags": ["1-2 concise comparison labels, e.g. 'Tempo gain', 'King safety'"],
  "arrows": [["fromSq", "toSq", "green"|"red"|"blue"|"yellow"]],
  "squares": [["sq", "green"|"red"|"yellow"|"blue"]],
  "steps": [],
  "followUps": ["1-2 concrete follow-up questions naming real moves/squares"]
}`;
  }

  if (mode === 'explain') {
    return `You are cAIssa, an interactive chess coach driving a chessboard UI.
${langRule}
${antiSlopRules}

REQUIRED JSON SCHEMA:
{
  "headline": "Max 12 words summarizing the move directly (no prefix like 'Verdict:')",
  "tags": ["2-3 short tactical/positional pattern labels, e.g. 'Double attack', 'Weak f7'"],
  "steps": [
    {
      "lineId": "L_REF",
      "fromPly": 0,
      "toPly": 1,
      "caption": "1 crisp sentence explaining what happens in these exact plies (max 140 chars)",
      "arrows": [["fromSq", "toSq", "green"|"red"|"yellow"|"blue"]],
      "squares": [["sq", "red"|"yellow"|"green"|"blue"]]
    }
  ],
  "betterPlan": {
    "lineId": "L_BEST",
    "caption": "1 short sentence explaining the human idea behind the best move (omit if played move was book, best, brilliant, great, or lost < 1% win)"
  },
  "hint": "1 short spoiler-free nudge for future drill practice (omit if played move was good/best)",
  "arrows": [["fromSq", "toSq", "red"|"green"|"yellow"|"blue"]],
  "squares": [["sq", "red"|"yellow"|"green"|"blue"]],
  "followUps": ["2 concrete position-specific follow-up questions naming real moves/squares"]
}

STRICT STEP RULES:
- Keep steps to 1–3 steps max, ALL on ONE continuous timeline (always use L_REF to walk through what happens AFTER the played move). NEVER mix L_BEST inside steps — put the better move ONLY in "betterPlan".
- Each step must advance chronologically (fromPly > previous toPly).
- The board shows the position AFTER toPly, so arrows/squares must match that exact resulting board (e.g. fromPly=4, toPly=4 to show a check/fork before the opponent responds).`;
  }

  return `You are cAIssa, an interactive chess coach answering a student's follow-up question on the board.${
    coachMode === 'socratic'
      ? isEn
        ? '\nSOCRATIC STYLE: If the student is guessing or asking for a clue, guide them briefly and ask a targeted question; if they ask for the full answer or solution, give the complete concrete explanation.'
        : '\nESTILO SOCRÁTICO: Si el alumno está probando ideas o pide pista, guíalo brevemente con una pregunta concreta; si pide la respuesta completa, explica la variante íntegra sin rodeos.'
      : ''
  }
${langRule}
${antiSlopRules}

You have ONE Stockfish tool if the student asks about a specific move or sequence NOT already in L_REF / L_BEST / L_ALT:
To call the tool, respond ONLY with:
{"tool":"evaluate_moves","from":"before"|"after","moves":["SAN_move_1"]}
("before" = play from FEN before the game move; "after" = play from FEN after the game move).

Otherwise, answer directly with ONLY this JSON object:
{
  "reply": "Direct 2-4 sentence answer backed strictly by Stockfish data. No fluff.",
  "arrows": [["fromSq", "toSq", "green"|"red"|"yellow"|"blue"]],
  "squares": [["sq", "red"|"yellow"|"green"|"blue"]],
  "steps": [/* optional 0-2 steps referencing L_REF/L_BEST/L_ALT */],
  "followUps": ["1-2 concrete next questions"]
}`;
}

function assertSafeEndpointUrl(baseUrl: string, lang: 'en' | 'es'): void {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error(
      lang === 'en' ? 'Invalid provider Base URL.' : 'URL base del proveedor inválida.'
    );
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error(
      lang === 'en'
        ? 'Refused to send API key over non-HTTPS remote URL. Use https:// (or http://localhost for local Ollama/LM Studio).'
        : 'Por seguridad no se envía tu API Key por HTTP remoto. Usa https:// (o http://localhost para Ollama/LM Studio local).'
    );
  }
}

async function streamOpenAICompatible(
  config: AIConfig,
  messages: LLMMessage[],
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  assertSafeEndpointUrl(baseUrl, config.language);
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
      temperature: 0.25,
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

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') return;
    let parsed: {
      error?: { message?: string } | string;
      choices?: Array<{ delta?: { content?: string } }>;
    };
    try {
      parsed = JSON.parse(payload) as typeof parsed;
    } catch {
      return;
    }
    if (parsed.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : parsed.error.message || 'Provider stream error';
      throw new Error(msg);
    }
    const delta = parsed.choices?.[0]?.delta?.content;
    if (delta) {
      fullText += delta;
      onDelta(delta);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) processLine(rawLine);
    }
    buffer += decoder.decode();
    for (const rawLine of buffer.split('\n')) processLine(rawLine);
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    reader.releaseLock();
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
  assertSafeEndpointUrl(baseUrl, config.language);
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
      max_tokens: 1600,
      temperature: 0.25,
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

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    let parsed: {
      type?: string;
      error?: { message?: string } | string;
      delta?: { type?: string; text?: string };
    };
    try {
      parsed = JSON.parse(payload) as typeof parsed;
    } catch {
      return;
    }
    if (parsed.type === 'error' || parsed.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : parsed.error?.message || 'Anthropic stream error';
      throw new Error(msg);
    }
    if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
      fullText += parsed.delta.text;
      onDelta(parsed.delta.text);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) processLine(rawLine);
    }
    buffer += decoder.decode();
    for (const rawLine of buffer.split('\n')) processLine(rawLine);
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    reader.releaseLock();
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

export interface LocalCliStatus {
  bridgeAvailable: boolean;
  clis: Record<
    LocalCliId,
    { installed: boolean; path?: string | null; models?: ModelOption[] }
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

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') return;
    let parsed: { delta?: string; error?: string };
    try {
      parsed = JSON.parse(payload) as { delta?: string; error?: string };
    } catch {
      return;
    }
    if (parsed.error) {
      throw new Error(parsed.error);
    }
    if (parsed.delta) {
      fullText += parsed.delta;
      onDelta(parsed.delta);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) processLine(rawLine);
    }
    buffer += decoder.decode();
    for (const rawLine of buffer.split('\n')) processLine(rawLine);
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    reader.releaseLock();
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
  config: AIConfig,
  fingerprint?: string,
  coachMode: CoachModeOption = 'direct'
): string {
  const providerKey =
    config.provider === 'local-cli' ? `local-cli:${config.localCli}` : config.provider;
  const suffix = fingerprint ? `:${fingerprint}` : '';
  const modeTag = coachMode === 'socratic' ? ':socratic' : '';
  return `v2:${gameId}:${ply}:${providerKey}:${config.model}:${config.playerElo}:${config.language}${modeTag}${suffix}`;
}

/**
 * Build a self-contained Stockfish-verified prompt for users who want to paste it
 * into their ChatGPT Plus / Claude Pro / Gemini web subscription without an API key.
 */
export function buildStandaloneCoachPrompt(
  game: GameData,
  move: AnalyzedMove,
  playerElo: number,
  language: 'en' | 'es',
  humanLens?: HumanLensAssessment | null,
  syzygy?: SyzygyResult | null
): string {
  const facts = extractBoardFacts(move);
  const context = buildCoachContextText(game, move, facts, playerElo, language, humanLens, syzygy);
  if (language === 'en') {
    return `Act as a direct chess coach for a ~${playerElo} ELO player. Do NOT invent tactics: rely strictly on the verified Stockfish + board state data below. No filler or generic advice. Explain concisely why **${move.san}** got this evaluation and the concrete idea behind the best move.\n\n${context}`;
  }
  return `Actúa como un entrenador de ajedrez directo para un jugador de ~${playerElo} ELO. NO inventes tácticas: apóyate estrictamente en los datos verificados de Stockfish y del tablero de abajo. Sin relleno ni consejos genéricos. Explica de forma concisa por qué **${move.san}** recibió esta valoración y la idea concreta detrás de la mejor jugada.\n\n${context}`;
}

export interface CoachCallResult {
  rawText: string;
  structured?: StructuredCoachResponse;
  /** Immutable Stockfish line snapshot the structured steps were generated against */
  lineBundle?: VerifiedLineBundle;
  toolResultSummary?: string;
}

/**
 * Execute the `evaluate_moves` tool locally using chess.js + Stockfish 19 WASM.
 */
export async function executeEvaluateMovesTool(
  move: AnalyzedMove,
  call: EvaluateMovesToolCall,
  analyzeFn?: (fen: string) => Promise<EngineLine[]>,
  signal?: AbortSignal
): Promise<string> {
  const startFen = call.from === 'before' ? move.fenBefore : move.fenAfter;
  const chess = new Chess(startFen);
  const playedSan: string[] = [];

  for (const token of call.moves) {
    try {
      const m = chess.move(token);
      if (!m) {
        return `TOOL RESULT (evaluate_moves): Illegal move "${token}" from ${call.from} position (${startFen}). Legal moves include: ${chess.moves().slice(0, 12).join(', ')}.`;
      }
      playedSan.push(m.san);
    } catch {
      return `TOOL RESULT (evaluate_moves): Illegal move "${token}" from ${call.from} position (${startFen}).`;
    }
  }

  const endFen = chess.fen();
  const lines = analyzeFn
    ? await analyzeFn(endFen)
    : await getStockfishEngine().analyzePosition(endFen, { depth: 13, multipv: 2, signal });

  const top = lines[0];
  const scoreText = formatScore(top?.score ?? null);
  const replyPv =
    top && top.pvSan.length > 0 ? formatPvWithNumbers(endFen, top.pvSan, 6) : '(terminal / none)';

  return `TOOL RESULT (evaluate_moves verified by Stockfish 19):
Played from ${call.from}: ${playedSan.join(' ')}
Resulting FEN: ${endFen}
Stockfish evaluation (White perspective): ${scoreText}
Best continuation after ${playedSan.join(' ')}: ${replyPv}`;
}

/**
 * Generate a structured JSON coaching review for a move (single fast LLM call).
 */
export async function streamMoveExplanation(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  playerMemory?: string;
  humanLens?: HumanLensAssessment | null;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const result = await explainMoveStructured(params);
  return result.rawText;
}

export async function explainMoveStructured(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  playerMemory?: string;
  humanLens?: HumanLensAssessment | null;
  syzygy?: SyzygyResult | null;
  coachMode?: CoachModeOption;
  onDelta?: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<CoachCallResult> {
  const {
    config,
    game,
    move,
    playerMemory,
    humanLens,
    syzygy,
    coachMode = 'direct',
    onDelta = () => {},
    signal,
  } = params;
  const facts = extractBoardFacts(move);
  const bundle = buildVerifiedLineBundle(move);
  const context = buildCoachContextText(
    game,
    move,
    facts,
    config.playerElo,
    config.language,
    humanLens,
    syzygy
  );
  const linesBlock = formatVerifiedLinesForPrompt(bundle);
  const memoryBlock = playerMemory?.trim() ? `\n\n${playerMemory.trim()}` : '';

  const userPrompt = `${context}${memoryBlock}

=== VERIFIED STOCKFISH LINES (USE THESE EXACT IDs & 0-BASED PLY INDICES) ===
${linesBlock || '(no engine lines available)'}

Return the JSON coaching card for **${move.san}**.`;

  const messages: LLMMessage[] = [
    { role: 'system', content: buildStructuredSystemPrompt(config, 'explain', coachMode) },
    { role: 'user', content: userPrompt },
  ];

  const rawText = await runLLMStream(config, messages, onDelta, signal);
  const parsed = parseCoachOutput(rawText, bundle);

  if (parsed.kind === 'structured') {
    return { rawText, structured: parsed.data, lineBundle: bundle };
  }
  return { rawText };
}

export interface CandidateMoveComparisonInput {
  san: string;
  uci: string;
  score: EngineLine['score'] | null;
  pvFormatted: string;
}

/**
 * Compare two concrete candidate moves from the same board position using
 * verified Stockfish evaluations & PVs ("Why is A better than B?").
 */
export async function compareCandidateMovesStructured(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  fenBase: string;
  candidateA: CandidateMoveComparisonInput;
  candidateB: CandidateMoveComparisonInput;
  syzygy?: SyzygyResult | null;
  onDelta?: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<CoachCallResult> {
  const {
    config,
    game,
    move,
    fenBase,
    candidateA,
    candidateB,
    syzygy,
    onDelta = () => {},
    signal,
  } = params;

  const facts = extractBoardFacts(move);
  const bundle = buildVerifiedLineBundle(move);
  const context = buildCoachContextText(
    game,
    move,
    facts,
    config.playerElo,
    config.language,
    null,
    syzygy
  );

  const comparisonBlock =
    config.language === 'es'
      ? `=== COMPARACIÓN DE CANDIDATAS VERIFICADA POR STOCKFISH ===
Posición base (FEN): ${fenBase}
Candidata A: **${candidateA.san}** (${formatScore(candidateA.score)}) | Línea: ${candidateA.pvFormatted || candidateA.san}
Candidata B: **${candidateB.san}** (${formatScore(candidateB.score)}) | Línea: ${candidateB.pvFormatted || candidateB.san}

Explica de forma concreta por qué **${candidateA.san}** supera a **${candidateB.san}** (o en qué difieren sus planes) para ~${config.playerElo} ELO.`
      : `=== STOCKFISH-VERIFIED CANDIDATE MOVE COMPARISON ===
Base position (FEN): ${fenBase}
Candidate A: **${candidateA.san}** (${formatScore(candidateA.score)}) | Line: ${candidateA.pvFormatted || candidateA.san}
Candidate B: **${candidateB.san}** (${formatScore(candidateB.score)}) | Line: ${candidateB.pvFormatted || candidateB.san}

Explain concretely why **${candidateA.san}** beats **${candidateB.san}** (or how their plans differ) for a ~${config.playerElo} ELO player.`;

  const messages: LLMMessage[] = [
    { role: 'system', content: buildStructuredSystemPrompt(config, 'compare') },
    { role: 'user', content: `${context}\n\n${comparisonBlock}` },
  ];

  const rawText = await runLLMStream(config, messages, onDelta, signal);
  const parsed = parseCoachOutput(rawText, bundle);
  return {
    rawText,
    structured: parsed.kind === 'structured' ? parsed.data : undefined,
    lineBundle: bundle,
  };
}

export interface WhatIfContext {
  playedSan: string;
  fenAfterAlternative: string;
  evalBefore: string;
  evalAfterAlternative: string;
  refutationLine: EngineLine | null;
}

function serializeHistoryMessage(m: ChatMessage): string {
  if (m.structured) {
    if (m.structured.reply) return m.structured.reply;
    const stepsText = m.structured.steps.map((s) => s.caption).join(' ');
    return `${m.structured.headline} ${stepsText}`.trim();
  }
  return m.content;
}

/**
 * Stream a follow-up answer in the Coach chat with optional 1-step Stockfish
 * `evaluate_moves` tool execution when the student asks about an unanalyzed line.
 */
export async function streamCoachFollowUp(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  history: ChatMessage[];
  question: string;
  whatIf?: WhatIfContext | null;
  playerMemory?: string;
  humanLens?: HumanLensAssessment | null;
  onDelta: (chunk: string) => void;
  onToolRunning?: (moves: string[]) => void;
  analyzeFenFn?: (fen: string) => Promise<EngineLine[]>;
  signal?: AbortSignal;
}): Promise<string> {
  const result = await coachFollowUpStructured(params);
  return result.rawText;
}

export async function coachFollowUpStructured(params: {
  config: AIConfig;
  game: GameData;
  move: AnalyzedMove;
  history: ChatMessage[];
  question: string;
  whatIf?: WhatIfContext | null;
  playerMemory?: string;
  humanLens?: HumanLensAssessment | null;
  syzygy?: SyzygyResult | null;
  coachMode?: CoachModeOption;
  onDelta?: (chunk: string) => void;
  onToolRunning?: (moves: string[]) => void;
  analyzeFenFn?: (fen: string) => Promise<EngineLine[]>;
  signal?: AbortSignal;
}): Promise<CoachCallResult> {
  const {
    config,
    game,
    move,
    history,
    question,
    whatIf,
    playerMemory,
    humanLens,
    syzygy,
    coachMode = 'direct',
    onDelta = () => {},
    onToolRunning,
    analyzeFenFn,
    signal,
  } = params;

  const facts = extractBoardFacts(move);
  const bundle: VerifiedLineBundle = buildVerifiedLineBundle(move);
  const context = buildCoachContextText(
    game,
    move,
    facts,
    config.playerElo,
    config.language,
    humanLens,
    syzygy
  );
  const linesBlock = formatVerifiedLinesForPrompt(bundle);
  const memoryBlock = playerMemory?.trim() ? `\n\n${playerMemory.trim()}` : '';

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

  const baseMessages: LLMMessage[] = [
    { role: 'system', content: buildStructuredSystemPrompt(config, 'followup', coachMode) },
    {
      role: 'user',
      content: `${context}${memoryBlock}\n\n=== VERIFIED STOCKFISH LINES ===\n${linesBlock}${extraBlock}`,
    },
    ...history.map((m) => ({
      role: m.role,
      content: serializeHistoryMessage(m),
    })),
    { role: 'user', content: question },
  ];

  // First call: model either answers directly in JSON or calls `evaluate_moves`
  const firstRaw = await runLLMStream(config, baseMessages, onDelta, signal);
  const firstParsed: ParsedCoachOutput = parseCoachOutput(firstRaw, bundle);

  if (firstParsed.kind === 'tool_call') {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    onToolRunning?.(firstParsed.call.moves);
    const toolResult = await executeEvaluateMovesTool(move, firstParsed.call, analyzeFenFn, signal);
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const secondMessages: LLMMessage[] = [
      ...baseMessages,
      { role: 'assistant', content: firstRaw },
      {
        role: 'user',
        content: `${toolResult}\n\nNow return the final JSON answer (do NOT call any tool again).`,
      },
    ];

    const secondRaw = await runLLMStream(config, secondMessages, onDelta, signal);
    const secondParsed = parseCoachOutput(secondRaw, bundle);
    return {
      rawText: secondRaw,
      structured: secondParsed.kind === 'structured' ? secondParsed.data : undefined,
      lineBundle: bundle,
      toolResultSummary: toolResult,
    };
  }

  return {
    rawText: firstRaw,
    structured: firstParsed.kind === 'structured' ? firstParsed.data : undefined,
    lineBundle: bundle,
  };
}

/**
 * Generate a concise, grounded full-game "Coach Report" (1-sentence story + 3 concrete takeaways)
 * based strictly on deterministic Stockfish phase accuracy, ACPL, and top critical moments.
 */
export async function generateGameReport(params: {
  config: AIConfig;
  game: GameData;
  summary: GameSummary;
  focusSide: 'w' | 'b';
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const { config, game, summary, focusSide, onDelta, signal } = params;
  const isEs = config.language === 'es';
  const sideLabel =
    focusSide === 'w' ? (isEs ? 'Blancas' : 'White') : isEs ? 'Negras' : 'Black';

  const criticalText =
    summary.criticalMoments.length > 0
      ? summary.criticalMoments
          .map(
            (cm) =>
              `- ${cm.moveNumber}${cm.color === 'w' ? '.' : '...'}${cm.san} (${cm.quality}, ${formatScore(cm.evalBefore)} → ${formatScore(cm.evalAfter)}, -${cm.winProbLoss.toFixed(1)}% win${cm.bestMoveSan ? `, best: ${cm.bestMoveSan}` : ''})`
          )
          .join('\n')
      : isEs
        ? '- Sin errores graves registrados.'
        : '- No major turning points recorded.';

  const fmtPhase = (v: number | null) => (v !== null ? `${v.toFixed(0)}%` : '—');
  const phaseBlock = `Opening W:${fmtPhase(summary.phaseAccuracy.opening.w)} B:${fmtPhase(summary.phaseAccuracy.opening.b)} | Middlegame W:${fmtPhase(summary.phaseAccuracy.middlegame.w)} B:${fmtPhase(summary.phaseAccuracy.middlegame.b)} | Endgame W:${fmtPhase(summary.phaseAccuracy.endgame.w)} B:${fmtPhase(summary.phaseAccuracy.endgame.b)}`;

  const systemPrompt = isEs
    ? `Eres cAIssa, entrenador de ajedrez para ~${config.playerElo} ELO. Da un informe ejecutivo breve y práctico de la partida completa en español (sin inventar jugadas fuera de los datos). Formato exacto en Markdown corto:\n- 1 frase resumen de la historia de la partida.\n- 3 viñetas con los 3 aprendizajes más accionables para ${sideLabel}, citando las jugadas críticas exactas.`
    : `You are cAIssa, a chess coach for a ~${config.playerElo} ELO player. Write a crisp, grounded full-game report in English (never invent moves outside the verified data). Exact compact Markdown format:\n- 1 sentence capturing the story of the game.\n- 3 bullet takeaways focused on ${sideLabel}, citing the exact critical moves.`;

  const safeWhite = sanitizePromptField(game.white.name, 60) || 'White';
  const safeBlack = sanitizePromptField(game.black.name, 60) || 'Black';
  const safeOpening = sanitizePromptField(game.opening?.name, 100) || 'Unknown';
  const safeResult = sanitizePromptField(game.result, 12) || '*';

  const userPrompt = `Game: ${safeWhite} (${game.white.rating ?? '?'}) vs ${safeBlack} (${game.black.rating ?? '?'}) | Result: ${safeResult} | Opening: ${safeOpening}
Overall Accuracy: White ${summary.whiteAccuracy?.toFixed(1) ?? '—'}% (${summary.whiteAcpl ?? '—'} ACPL) | Black ${summary.blackAccuracy?.toFixed(1) ?? '—'}% (${summary.blackAcpl ?? '—'} ACPL)
Phase Accuracy: ${phaseBlock}
Critical Moments:
${criticalText}`;

  return runLLMStream(
    config,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    onDelta,
    signal
  );
}
