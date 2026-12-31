import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIConfig } from '../../src/types/chess';
import {
  buildExplanationCacheKey,
  coachFollowUpStructured,
  compareCandidateMovesStructured,
  explainMoveStructured,
  fetchLocalCliStatus,
  streamCoachFollowUp,
  streamMoveExplanation,
  validateAIConfig,
} from '../../src/ai/aiCoach';
import {
  API_PROVIDER_MODEL_CATALOG,
  buildModelFamilies,
  findFamilyAndEffort,
  getLocalCliModels,
  getSupportedEfforts,
  LOCAL_CLI_MODEL_CATALOG,
  resolveModelForFamily,
} from '../../src/ai/modelCatalog';
import { parsePgnToGameData, SAMPLE_CLUB_GAME_PGN } from '../../src/engine/lichess';

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AI Provider adapters (mocked fetch)', () => {
  const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
  const move = game.moves[13]; // 7...Nxe4
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } });
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('streams OpenAI-compatible SSE across split chunks with Bearer auth', async () => {
    // Split an SSE JSON frame across two chunks to test buffering
    fetchMock.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Great "}}]}\n\n',
        'data: {"choices":[{"delta":{"con',
        'tent":"tactic!"}}]}\n\ndata: [DONE]\n\n',
      ])
    );

    const config: AIConfig = {
      provider: 'openai',
      localCli: 'agy',
      apiKey: 'sk-test-123',
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
      playerElo: 1200,
      language: 'en',
    };

    const deltas: string[] = [];
    const full = await streamMoveExplanation({
      config,
      game,
      move,
      onDelta: (d) => deltas.push(d),
    });

    expect(full).toBe('Great tactic!');
    expect(deltas).toEqual(['Great ', 'tactic!']);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test-123');
    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.model).toBe('gpt-4o-mini');
    expect(sentBody.stream).toBe(true);
    expect(sentBody.messages[1].content).toContain('Nxe4');
  });

  it('sends OpenRouter headers and omits Authorization for Ollama without API key', async () => {
    fetchMock.mockResolvedValueOnce(
      makeSseResponse(['data: {"choices":[{"delta":{"content":"OR ok"}}]}\n\ndata: [DONE]\n\n'])
    );
    await streamMoveExplanation({
      config: {
        provider: 'openrouter',
        localCli: 'agy',
        apiKey: 'sk-or-test',
        model: 'google/gemini-2.5-flash',
        baseUrl: 'https://openrouter.ai/api/v1',
        playerElo: 1400,
        language: 'en',
      },
      game,
      move,
      onDelta: () => {},
    });
    const orHeaders = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(orHeaders['HTTP-Referer']).toBe('http://localhost:5173');
    expect(orHeaders['X-Title']).toBe('cAIssa Chess Coach');

    fetchMock.mockResolvedValueOnce(
      makeSseResponse(['data: {"choices":[{"delta":{"content":"Ollama ok"}}]}\n\ndata: [DONE]\n\n'])
    );
    await streamMoveExplanation({
      config: {
        provider: 'ollama',
        localCli: 'agy',
        apiKey: '',
        model: 'qwen2.5:14b',
        baseUrl: 'http://localhost:11434/v1',
        playerElo: 1200,
        language: 'es',
      },
      game,
      move,
      onDelta: () => {},
    });
    const ollamaHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>;
    expect(ollamaHeaders.Authorization).toBeUndefined();
  });

  it('streams Anthropic Messages API with required headers and extracted system prompt', async () => {
    fetchMock.mockResolvedValueOnce(
      makeSseResponse([
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Watch "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"f7!"}}\n\n',
      ])
    );

    const config: AIConfig = {
      provider: 'anthropic',
      localCli: 'agy',
      apiKey: 'sk-ant-test',
      model: 'claude-3-5-haiku-latest',
      baseUrl: 'https://api.anthropic.com/v1',
      playerElo: 1500,
      language: 'en',
    };

    const out = await streamMoveExplanation({
      config,
      game,
      move,
      onDelta: () => {},
    });

    expect(out).toBe('Watch f7!');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = init?.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant-test');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');

    const sentBody = JSON.parse(String(init?.body));
    expect(typeof sentBody.system).toBe('string');
    expect(sentBody.system).toContain('1500 ELO');
    expect(sentBody.messages.every((m: { role: string }) => m.role !== 'system')).toBe(true);
  });

  it('surfaces HTTP 401 and 429 provider errors cleanly', async () => {
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ error: { message: 'Incorrect API key provided' } }, 401)
    );

    await expect(
      streamMoveExplanation({
        config: {
          provider: 'openai',
          localCli: 'agy',
          apiKey: 'bad-key',
          model: 'gpt-4o-mini',
          baseUrl: 'https://api.openai.com/v1',
          playerElo: 1200,
          language: 'en',
        },
        game,
        move,
        onDelta: () => {},
      })
    ).rejects.toThrow(/401.*Incorrect API key/);

    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ error: { message: 'Quota exceeded' } }, 429)
    );

    await expect(
      streamMoveExplanation({
        config: {
          provider: 'gemini',
          localCli: 'agy',
          apiKey: 'AIza-test',
          model: 'gemini-2.5-flash',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          playerElo: 1200,
          language: 'en',
        },
        game,
        move,
        onDelta: () => {},
      })
    ).rejects.toThrow(/429.*Quota exceeded/);
  });

  it('streams Local CLI responses and surfaces mid-stream invalid model errors', async () => {
    // 1. Happy path
    fetchMock.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"delta":"Bxf7+ wins "}\n\n',
        'data: {"delta":"a piece."}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    const agyConfig: AIConfig = {
      provider: 'local-cli',
      localCli: 'agy',
      apiKey: '',
      model: 'gemini-helium-low',
      baseUrl: '/api/local-cli',
      playerElo: 1200,
      language: 'en',
    };
    expect(validateAIConfig(agyConfig)).toBeNull();

    const text = await streamMoveExplanation({
      config: agyConfig,
      game,
      move,
      onDelta: () => {},
    });
    expect(text).toBe('Bxf7+ wins a piece.');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/local-cli/chat');
    const body = JSON.parse(String(init?.body));
    expect(body.cli).toBe('agy');
    expect(body.model).toBe('gemini-helium-low');

    // 2. Mid-stream invalid model error (regression for the exact agy error!)
    fetchMock.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"error":"error: invalid model selection (--model \\"helium\\"): model helium is not recognized"}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    await expect(
      streamMoveExplanation({
        config: { ...agyConfig, model: 'helium' },
        game,
        move,
        onDelta: () => {},
      })
    ).rejects.toThrow(/invalid model selection/);
  });

  it('includes What-If exploration context in follow-up coach prompts', async () => {
    fetchMock.mockResolvedValueOnce(
      makeSseResponse(['data: {"delta":"Good alternative!"}\n\ndata: [DONE]\n\n'])
    );

    await streamCoachFollowUp({
      config: {
        provider: 'local-cli',
        localCli: 'claude',
        apiKey: '',
        model: 'default',
        baseUrl: '/api/local-cli',
        playerElo: 1200,
        language: 'en',
      },
      game,
      move,
      history: [{ id: '1', role: 'assistant', content: 'Initial review', createdAt: 1 }],
      question: 'What if I played Bxd2+?',
      whatIf: {
        playedSan: 'Bxd2+',
        fenAfterAlternative: move.fenBefore,
        evalBefore: '+0.1',
        evalAfterAlternative: '+0.1',
        refutationLine: {
          multipv: 1,
          score: { type: 'cp', value: 10 },
          depth: 14,
          pvUci: ['b1d2'],
          pvSan: ['Nbxd2'],
        },
      },
      onDelta: () => {},
    });

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(sentBody.cli).toBe('claude');
    expect(sentBody.messages[1].content).toContain('Bxd2+');
    expect(sentBody.messages[1].content).toContain('Nbxd2');
  });

  it('executes the 1-step Stockfish evaluate_moves tool loop during follow-up chat', async () => {
    // 1st LLM response requests Stockfish evaluation of an unanalyzed alternative move
    fetchMock.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"delta":"{\\"tool\\":\\"evaluate_moves\\",\\"from\\":\\"before\\",\\"moves\\":[\\"Bxd2+\\"]}"}\n\n',
        'data: [DONE]\n\n',
      ])
    );
    // 2nd LLM response returns the grounded structured JSON answer with arrows
    fetchMock.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"delta":"{\\"reply\\":\\"7...Bxd2+ stays equal because White has no f7 fork.\\",\\"arrows\\":[[\\"b4\\",\\"d2\\",\\"green\\"]],\\"squares\\":[[\\"f7\\",\\"green\\"]],\\"followUps\\":[\\"What after 8.Nbxd2?\\"]}"}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    const toolEvents: string[][] = [];
    const result = await coachFollowUpStructured({
      config: {
        provider: 'local-cli',
        localCli: 'agy',
        apiKey: '',
        model: 'gemini-helium-low',
        baseUrl: '/api/local-cli',
        playerElo: 1200,
        language: 'en',
      },
      game,
      move,
      history: [],
      question: 'What if I play 7...Bxd2+ instead?',
      onToolRunning: (moves) => toolEvents.push(moves),
      analyzeFenFn: async () => [
        {
          multipv: 1,
          score: { type: 'cp', value: 12 },
          depth: 13,
          pvUci: ['b1d2', 'd7d5'],
          pvSan: ['Nbxd2', 'd5'],
        },
      ],
    });

    expect(toolEvents).toEqual([['Bxd2+']]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Second call must include the Stockfish-verified tool result
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const lastUserMsg = secondBody.messages[secondBody.messages.length - 1].content;
    expect(lastUserMsg).toContain('TOOL RESULT (evaluate_moves verified by Stockfish 19)');
    expect(lastUserMsg).toContain('Nbxd2');

    expect(result.structured?.reply).toContain('7...Bxd2+');
    expect(result.structured?.arrows).toEqual([{ from: 'b4', to: 'd2', color: 'green' }]);
    expect(result.structured?.squares).toEqual([{ square: 'f7', color: 'green' }]);
  });

  it('handles /api/local-cli/status gracefully when bridge is unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Network error'));
    const status = await fetchLocalCliStatus();
    expect(status.bridgeAvailable).toBe(false);
    expect(status.clis.agy.installed).toBe(false);
  });
});

describe('Model catalog integrity', () => {
  it('never suggests invalid bare shorthand agy models like "helium" or "neon"', () => {
    const agyIds = LOCAL_CLI_MODEL_CATALOG.agy.map((m) => m.id);
    expect(agyIds).not.toContain('helium');
    expect(agyIds).not.toContain('neon');
    expect(agyIds).toContain('default');
    expect(agyIds).toContain('gemini-helium-low');
    expect(agyIds).toContain('gemini-4-neon-medium');
    expect(agyIds).toContain('claude-sonnet-5-5-medium');

    // Live-discovered models should automatically prepend 'default' if missing
    const merged = getLocalCliModels('agy', [
      { id: 'gemini-helium-high', label: 'Gemini Helium (High)', group: 'Gemini Helium' },
    ]);
    expect(merged[0].id).toBe('default');
    expect(merged[1].id).toBe('gemini-helium-high');
  });

  it('separates model family from effort and prevents invalid combinations', () => {
    const families = buildModelFamilies(LOCAL_CLI_MODEL_CATALOG.agy);
    const helium = families.find((f) => f.label === 'Gemini Helium')!;
    const carbon = families.find((f) => f.label === 'Gemini Carbon')!;
    const claudeSonnet = families.find((f) => f.label === 'Claude Sonnet 5.5')!;

    expect(getSupportedEfforts(helium)).toEqual(['low', 'medium', 'high', 'xhigh']);
    expect(getSupportedEfforts(carbon)).toEqual(['low', 'medium', 'high']);
    expect(getSupportedEfforts(claudeSonnet)).toEqual(['low', 'medium', 'high']);

    // Reverse lookup from concrete ID -> family + effort
    const match = findFamilyAndEffort(families, 'gemini-helium-xhigh');
    expect(match?.family.label).toBe('Gemini Helium');
    expect(match?.effort).toBe('xhigh');

    // Switching from Helium (XHigh) -> Carbon (max High) must fall back to valid gemini-4-carbon-high
    expect(resolveModelForFamily(carbon, 'xhigh')).toBe('gemini-4-carbon-high');
    expect(resolveModelForFamily(helium, 'low')).toBe('gemini-helium-low');
  });

  it('has non-empty verified catalogs for every API provider', () => {
    for (const [provider, models] of Object.entries(API_PROVIDER_MODEL_CATALOG)) {
      expect(models.length, `${provider} should have models`).toBeGreaterThan(0);
      for (const m of models) {
        expect(m.id.trim().length).toBeGreaterThan(0);
        expect(m.label.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('separates Socratic cache keys, sends Socratic system prompt, and runs Candidate Move Comparator', async () => {
    const game = parsePgnToGameData(SAMPLE_CLUB_GAME_PGN, 'sample');
    const move = game.moves[13];
    const config: AIConfig = {
      provider: 'openai',
      apiKey: 'sk-test',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      localCli: 'agy',
      playerElo: 1200,
      language: 'en',
    };

    const directKey = buildExplanationCacheKey(game.id, move.ply, config, 'fp', 'direct');
    const socraticKey = buildExplanationCacheKey(game.id, move.ply, config, 'fp', 'socratic');
    expect(socraticKey).not.toBe(directKey);
    expect(socraticKey).toContain(':socratic');

    let capturedSystem = '';
    let capturedUser = '';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        capturedSystem = body.messages[0].content;
        capturedUser = body.messages[1].content;
        return makeSseResponse([
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  content: JSON.stringify({
                    headline: 'Notice Black’s loose knight and f7 square',
                    reply: 'Which forcing move attacks both at once?',
                    tags: ['Fork'],
                    steps: [],
                    squares: [['f7', 'yellow']],
                  }),
                },
              },
            ],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      })
    );

    const soc = await explainMoveStructured({ config, game, move, coachMode: 'socratic' });
    expect(capturedSystem).toContain('SOCRATIC COACH');
    expect(soc.structured?.squares).toEqual([{ square: 'f7', color: 'yellow' }]);

    const cmp = await compareCandidateMovesStructured({
      config,
      game,
      move,
      fenBase: move.fenBefore,
      candidateA: {
        san: 'Bxd2+',
        uci: 'b4d2',
        score: { type: 'cp', value: 10 },
        pvFormatted: '7...Bxd2+ 8.Nbxd2',
      },
      candidateB: {
        san: 'Nxe4',
        uci: 'f6e4',
        score: { type: 'cp', value: 150 },
        pvFormatted: '7...Nxe4 8.Bxb4',
      },
    });
    expect(capturedUser).toContain('Candidate A: **Bxd2+**');
    expect(capturedUser).toContain('Candidate B: **Nxe4**');
    expect(cmp.rawText).toContain('Notice');
  });
});
