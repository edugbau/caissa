import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildCliInvocation,
  buildCliPrompt,
  createLocalCliHandlers,
  parseAgyModelsOutput,
  parseCliStreamEvent,
  type LocalCliId,
} from '../../server/localCliPlugin';
import { buildSafeCliEnv, isPrivateLanAddress } from '../../server/requestSecurity';

function createMockReq(
  method: string,
  body?: unknown,
  opts: {
    remoteAddress?: string;
    headers?: Record<string, string>;
    rawBody?: string;
  } = {}
): IncomingMessage {
  const emitter = new EventEmitter() as IncomingMessage;
  emitter.method = method;
  emitter.headers = {
    host: '127.0.0.1:5173',
    ...(body !== undefined || opts.rawBody !== undefined
      ? { 'content-type': 'application/json' }
      : {}),
    ...(opts.headers ?? {}),
  };
  (emitter as unknown as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: opts.remoteAddress ?? '127.0.0.1',
  };
  (emitter as unknown as { destroy: () => void }).destroy = () => {};
  if (opts.rawBody !== undefined) {
    queueMicrotask(() => {
      emitter.emit('data', Buffer.from(opts.rawBody!, 'utf8'));
      emitter.emit('end');
    });
  } else if (body !== undefined) {
    queueMicrotask(() => {
      emitter.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
      emitter.emit('end');
    });
  }
  return emitter;
}

function createMockRes(): {
  res: ServerResponse;
  done: Promise<{ status: number; headers: Record<string, string>; body: string }>;
} {
  const headers: Record<string, string> = {};
  let body = '';
  let resolveDone!: (val: {
    status: number;
    headers: Record<string, string>;
    body: string;
  }) => void;
  const done = new Promise<{ status: number; headers: Record<string, string>; body: string }>(
    (resolve) => {
      resolveDone = resolve;
    }
  );

  const resEmitter = new EventEmitter();
  const mockObj = Object.assign(resEmitter, {
    statusCode: 200,
    writableEnded: false,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    write(chunk: string | Buffer) {
      body += chunk.toString();
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) body += chunk.toString();
      mockObj.writableEnded = true;
      resEmitter.emit('close');
      resolveDone({ status: mockObj.statusCode, headers, body });
      return mockObj;
    },
  });
  const res = mockObj as unknown as ServerResponse;

  return { res, done };
}

function parseSsePayload(raw: string): Array<{ delta?: string; error?: string; done?: boolean }> {
  const events: Array<{ delta?: string; error?: string; done?: boolean }> = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (payload === '[DONE]') {
      events.push({ done: true });
    } else {
      events.push(JSON.parse(payload) as { delta?: string; error?: string });
    }
  }
  return events;
}

describe('Local CLI Vite middleware integration (mock CLI executables)', () => {
  let tmpDir: string;
  let mockAgyPath: string;
  let mockClaudePath: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caissa-cli-test-'));

    // Executable mock `agy` CLI that simulates real `agy models`, valid `-p` execution,
    // and rejects invalid `--model` values exactly like real `agy`!
    mockAgyPath = path.join(tmpDir, 'agy');
    fs.writeFileSync(
      mockAgyPath,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'models') {
  process.stdout.write('\\r⠋ Fetching available models...\\rgemini-helium-low             Gemini Helium (Low)\\n');
  process.stdout.write('gemini-4-neon-high            Gemini Neon (High)\\n');
  process.stdout.write('claude-sonnet-5-5-medium      Claude Sonnet 5.5 (Medium)\\n');
  process.exit(0);
}
const modelIdx = args.indexOf('--model');
const model = modelIdx >= 0 ? args[modelIdx + 1] : 'default';
const validModels = new Set(['default', 'gemini-helium-low', 'gemini-4-neon-high', 'claude-sonnet-5-5-medium']);
if (!validModels.has(model)) {
  process.stderr.write('error: invalid model selection (--model "' + model + '"): model ' + model + ' is not recognized\\n');
  process.exit(1);
}
const pIdx = args.indexOf('-p');
const prompt = pIdx >= 0 ? args[pIdx + 1] : '';
const fmtIdx = args.indexOf('--output-format');
const fmt = fmtIdx >= 0 ? args[fmtIdx + 1] : 'text';
if (fmt === 'stream-json') {
  process.stdout.write(JSON.stringify({ event: 'init', init: { model } }) + '\\n');
  process.stdout.write(JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Mock agy [' + model + ']: ' } }) + '\\n');
  setTimeout(() => {
    process.stdout.write(JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Prompt had ' + (prompt.includes('Nxe4') ? 'Nxe4' : 'other') } }) + '\\n');
    process.stdout.write(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'Mock agy [' + model + ']: Prompt had ' + (prompt.includes('Nxe4') ? 'Nxe4' : 'other') } }) + '\\n');
    process.exit(0);
  }, 15);
} else {
  process.stdout.write('Mock agy [' + model + ']: ');
  setTimeout(() => {
    process.stdout.write('Prompt had ' + (prompt.includes('Nxe4') ? 'Nxe4' : 'other'));
    process.exit(0);
  }, 15);
}
`,
      { mode: 0o755 }
    );

    // Executable mock `claude` CLI reading prompt from stdin
    mockClaudePath = path.join(tmpDir, 'claude');
    fs.writeFileSync(
      mockClaudePath,
      `#!/usr/bin/env node
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { data += c; });
process.stdin.on('end', () => {
  process.stdout.write('Mock claude received: ' + (data.includes('Bxf7+') ? 'Bxf7+' : 'unknown'));
});
`,
      { mode: 0o755 }
    );
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('parses real `agy models` output with spinner carriage returns and ANSI escapes', () => {
    const raw =
      '\r\x1b[36m⠋\x1b[0m Fetching available models...\r⠙ Fetching available models...\rgemini-4-neon-high            Gemini Neon (High)\n' +
      'gemini-helium-low             Gemini Helium (Low)\n' +
      'claude-sonnet-5-5-medium      Claude Sonnet 5.5 (Medium)\n' +
      'gemini-pro-orchestrator-neon  Orchestrator (Neon)\n';

    const models = parseAgyModelsOutput(raw);
    expect(models).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', group: 'Gemini Neon' },
      { id: 'gemini-helium-low', label: 'Gemini Helium (Low)', group: 'Gemini Helium' },
      { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)', group: 'Claude' },
      { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', group: 'Orchestrator' },
    ]);
  });

  it('parses non-TTY tab-delimited `agy models` output returned when spawned with piped stdio', () => {
    const raw =
      'gemini-4-neon-high\tGemini Neon (High)\n' +
      'gemini-helium-low\tGemini Helium (Low)\n' +
      'claude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)\n';

    const models = parseAgyModelsOutput(raw);
    expect(models).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', group: 'Gemini Neon' },
      { id: 'gemini-helium-low', label: 'Gemini Helium (Low)', group: 'Gemini Helium' },
      { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)', group: 'Claude' },
    ]);
  });

  it('discovers installed CLIs and live models on GET /api/local-cli/status', async () => {
    const handlers = createLocalCliHandlers({
      resolveBinary: (cli: LocalCliId) =>
        cli === 'agy' ? mockAgyPath : cli === 'claude' ? mockClaudePath : null,
    });

    const req = createMockReq('GET');
    const { res, done } = createMockRes();
    await handlers.handleStatus(req, res, () => {});
    const result = await done;

    expect(result.status).toBe(200);
    const json = JSON.parse(result.body);
    expect(json.bridgeAvailable).toBe(true);
    expect(json.clis.agy.installed).toBe(true);
    expect(json.clis.agy.models.map((m: { id: string }) => m.id)).toEqual([
      'gemini-helium-low',
      'gemini-4-neon-high',
      'claude-sonnet-5-5-medium',
    ]);
    expect(json.clis.claude.installed).toBe(true);
    expect(json.clis.codex.installed).toBe(false);
    expect(json.clis.gemini.installed).toBe(false);
  });

  it('streams multi-chunk SSE output from mock agy CLI with a valid model ID', async () => {
    const handlers = createLocalCliHandlers({
      resolveBinary: (cli: LocalCliId) => (cli === 'agy' ? mockAgyPath : null),
    });

    const req = createMockReq('POST', {
      cli: 'agy',
      model: 'gemini-helium-low',
      messages: [
        { role: 'system', content: 'You are cAIssa' },
        { role: 'user', content: 'Explain 7...Nxe4' },
      ],
    });
    const { res, done } = createMockRes();
    handlers.handleChat(req, res, () => {});
    const result = await done;

    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toContain('text/event-stream');

    const events = parseSsePayload(result.body);
    const fullText = events.map((e) => e.delta ?? '').join('');
    expect(fullText).toBe('Mock agy [gemini-helium-low]: Prompt had Nxe4');
    expect(events.some((e) => e.error)).toBe(false);
    expect(events[events.length - 1].done).toBe(true);
  });

  it('emits an SSE error event when agy rejects an invalid model name like "helium"', async () => {
    const handlers = createLocalCliHandlers({
      resolveBinary: (cli: LocalCliId) => (cli === 'agy' ? mockAgyPath : null),
    });

    const req = createMockReq('POST', {
      cli: 'agy',
      model: 'helium',
      messages: [{ role: 'user', content: 'Explain 7...Nxe4' }],
    });
    const { res, done } = createMockRes();
    handlers.handleChat(req, res, () => {});
    const result = await done;

    const events = parseSsePayload(result.body);
    const errEvent = events.find((e) => e.error);
    expect(errEvent?.error).toContain('invalid model selection');
    expect(errEvent?.error).toContain('helium');
  });

  it('pipes stdin properly for claude CLI and returns 404 with install hint for missing codex', async () => {
    const handlers = createLocalCliHandlers({
      resolveBinary: (cli: LocalCliId) => (cli === 'claude' ? mockClaudePath : null),
    });

    // Claude stdin check
    const req1 = createMockReq('POST', {
      cli: 'claude',
      model: 'default',
      messages: [{ role: 'user', content: 'Check Bxf7+' }],
    });
    const { res: res1, done: done1 } = createMockRes();
    handlers.handleChat(req1, res1, () => {});
    const result1 = await done1;
    const text1 = parseSsePayload(result1.body)
      .map((e) => e.delta ?? '')
      .join('');
    expect(text1).toBe('Mock claude received: Bxf7+');

    // Missing codex -> 404 with install hint
    const req2 = createMockReq('POST', {
      cli: 'codex',
      model: 'default',
      messages: [{ role: 'user', content: 'Hi' }],
    });
    const { res: res2, done: done2 } = createMockRes();
    handlers.handleChat(req2, res2, () => {});
    const result2 = await done2;
    expect(result2.status).toBe(404);
    expect(result2.body).toContain('@openai/codex');
  });

  it('omits --model when model is "default" across all 4 CLIs', () => {
    for (const cli of ['agy', 'claude', 'codex', 'gemini'] as LocalCliId[]) {
      const inv = buildCliInvocation(cli, `/bin/${cli}`, 'hello', 'default');
      expect(inv.args).not.toContain('--model');
      expect(inv.args).not.toContain('-m');
    }
  });

  it('blocks non-loopback LAN clients, cross-site CSRF, non-JSON Content-Type, flag-injected models, and oversize bodies', async () => {
    const handlers = createLocalCliHandlers({
      resolveBinary: (cli: LocalCliId) => (cli === 'agy' ? mockAgyPath : null),
    });

    // 1. Non-loopback remoteAddress -> 403
    const lanRes = createMockRes();
    await handlers.handleStatus(
      createMockReq('GET', undefined, { remoteAddress: '192.168.1.42' }),
      lanRes.res,
      () => {}
    );
    expect((await lanRes.done).status).toBe(403);

    // 2. Cross-site Sec-Fetch-Site -> 403
    const csrfRes = createMockRes();
    handlers.handleChat(
      createMockReq(
        'POST',
        { cli: 'agy', model: 'default', messages: [{ role: 'user', content: 'hi' }] },
        { headers: { 'sec-fetch-site': 'cross-site' } }
      ),
      csrfRes.res,
      () => {}
    );
    expect((await csrfRes.done).status).toBe(403);

    // 3. text/plain Content-Type (simple CORS CSRF bypass attempt) -> 415
    const mimeRes = createMockRes();
    handlers.handleChat(
      createMockReq(
        'POST',
        { cli: 'agy', model: 'default', messages: [{ role: 'user', content: 'hi' }] },
        { headers: { 'content-type': 'text/plain' } }
      ),
      mimeRes.res,
      () => {}
    );
    expect((await mimeRes.done).status).toBe(415);

    // 4. Flag-injected model starting with '-' -> 400
    const flagRes = createMockRes();
    handlers.handleChat(
      createMockReq('POST', {
        cli: 'agy',
        model: '--dangerously-skip-permissions',
        messages: [{ role: 'user', content: 'hi' }],
      }),
      flagRes.res,
      () => {}
    );
    expect((await flagRes.done).status).toBe(400);

    // 5. Oversize request body (>512 KB) -> 413
    const bigRes = createMockRes();
    handlers.handleChat(
      createMockReq('POST', undefined, { rawBody: 'x'.repeat(520_000) }),
      bigRes.res,
      () => {}
    );
    expect((await bigRes.done).status).toBe(413);

    // 6. Status never leaks raw host binary path
    const statusRes = createMockRes();
    await handlers.handleStatus(createMockReq('GET'), statusRes.res, () => {});
    const statusJson = JSON.parse((await statusRes.done).body);
    expect(statusJson.clis.agy.path).toBeUndefined();
  });

  it('builds safe non-interactive invocations for all 4 official CLIs', () => {
    const prompt = buildCliPrompt([
      { role: 'system', content: 'You are cAIssa.' },
      { role: 'user', content: 'Explain 7...Nxe4' },
    ]);
    expect(prompt).toContain('You are cAIssa.');
    expect(prompt).toContain('Explain 7...Nxe4');

    const agy = buildCliInvocation('agy', '/home/user/.local/bin/agy', prompt, 'gemini-helium-low');
    expect(agy.args).toEqual([
      '--disable-slash-commands',
      '--output-format',
      'stream-json',
      '--model',
      'gemini-helium-low',
      '-p',
      prompt,
    ]);
    expect(agy.stdinText).toBeNull();

    const claude = buildCliInvocation('claude', '/usr/bin/claude', prompt, 'sonnet');
    expect(claude.args).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--model',
      'sonnet',
    ]);
    expect(claude.stdinText).toBe(prompt);

    const codex = buildCliInvocation('codex', '/usr/bin/codex', prompt, 'default');
    expect(codex.args).toEqual(['exec', '--json', '--skip-git-repo-check', '-']);
    expect(codex.stdinText).toBe(prompt);

    const gemini = buildCliInvocation('gemini', '/usr/bin/gemini', prompt, 'gemini-2.5-flash');
    expect(gemini.args).toEqual(['-p', prompt, '-m', 'gemini-2.5-flash']);
    expect(gemini.stdinText).toBeNull();
  });

  it('parses streaming NDJSON events cleanly for agy, claude, and codex CLIs', () => {
    // agy delta & fallback
    expect(
      parseCliStreamEvent('agy', { event: 'step_update', step_update: { text_delta: 'Hello' } })
    ).toEqual({ delta: 'Hello' });

    // claude --include-partial-messages stream_event + result fallback
    expect(
      parseCliStreamEvent('claude', {
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Fork!' } },
      })
    ).toEqual({ delta: 'Fork!' });
    expect(parseCliStreamEvent('claude', { type: 'result', result: 'Full reply' })).toEqual({
      finalFallback: 'Full reply',
    });

    // codex exec --json delta, item.completed fallback, and turn.failed error
    expect(
      parseCliStreamEvent('codex', { type: 'response.output_text.delta', delta: 'Check' })
    ).toEqual({ delta: 'Check' });
    expect(
      parseCliStreamEvent('codex', {
        type: 'item.completed',
        item: { type: 'agent_message', text: 'Final answer' },
      })
    ).toEqual({ finalFallback: 'Final answer' });
    expect(
      parseCliStreamEvent('codex', { type: 'turn.failed', error: { message: 'Auth expired' } })
    ).toEqual({ error: 'Auth expired' });
  });

  it('allows private LAN IPs when CAISSA_ALLOW_LAN_API=1 while always rejecting public IPs', async () => {
    expect(isPrivateLanAddress('127.0.0.1')).toBe(true);
    expect(isPrivateLanAddress('::ffff:192.168.1.42')).toBe(true);
    expect(isPrivateLanAddress('10.0.0.15')).toBe(true);
    expect(isPrivateLanAddress('172.16.4.2')).toBe(true);
    expect(isPrivateLanAddress('100.64.1.9')).toBe(true);
    expect(isPrivateLanAddress('fd12:3456:789a::1')).toBe(true);
    expect(isPrivateLanAddress('8.8.8.8')).toBe(false);
    expect(isPrivateLanAddress('203.0.113.5')).toBe(false);
    expect(isPrivateLanAddress('172.32.0.1')).toBe(false);

    const prev = process.env.CAISSA_ALLOW_LAN_API;
    process.env.CAISSA_ALLOW_LAN_API = '1';
    try {
      const handlers = createLocalCliHandlers({
        resolveBinary: (cli: LocalCliId) => (cli === 'agy' ? mockAgyPath : null),
      });

      const lanRes = createMockRes();
      await handlers.handleStatus(
        createMockReq('GET', undefined, {
          remoteAddress: '192.168.1.42',
          headers: { host: '192.168.1.10:5173' },
        }),
        lanRes.res,
        () => {}
      );
      expect((await lanRes.done).status).toBe(200);

      const publicRes = createMockRes();
      await handlers.handleStatus(
        createMockReq('GET', undefined, {
          remoteAddress: '203.0.113.5',
          headers: { host: '192.168.1.10:5173' },
        }),
        publicRes.res,
        () => {}
      );
      expect((await publicRes.done).status).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.CAISSA_ALLOW_LAN_API;
      else process.env.CAISSA_ALLOW_LAN_API = prev;
    }
  });

  it('auto-enables AGY_CLI_FORCE_FILE_TOKEN_STORAGE when file token exists while stripping unrelated secrets', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'caissa-agy-home-'));
    try {
      // Without token file: stays unset, DBUS passed through, unrelated secrets stripped
      const envWithoutFile = buildSafeCliEnv('/usr/bin', {
        homeDir: fakeHome,
        baseEnv: {
          HOME: fakeHome,
          DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
          AWS_SECRET_ACCESS_KEY: 'super-secret',
        },
      });
      expect(envWithoutFile.AGY_CLI_FORCE_FILE_TOKEN_STORAGE).toBeUndefined();
      expect(envWithoutFile.DBUS_SESSION_BUS_ADDRESS).toBe('unix:path=/run/user/1000/bus');
      expect(envWithoutFile.AWS_SECRET_ACCESS_KEY).toBeUndefined();

      // With non-empty file token: auto-enables file storage for headless servers
      const agyDir = path.join(fakeHome, '.gemini', 'antigravity-cli');
      fs.mkdirSync(agyDir, { recursive: true });
      fs.writeFileSync(path.join(agyDir, 'antigravity-oauth-token-unified'), 'token-bytes');

      const envWithFile = buildSafeCliEnv('/usr/bin', {
        homeDir: fakeHome,
        baseEnv: { HOME: fakeHome },
      });
      expect(envWithFile.AGY_CLI_FORCE_FILE_TOKEN_STORAGE).toBe('1');

      // Explicit user override ('0') is respected
      const envExplicitOff = buildSafeCliEnv('/usr/bin', {
        homeDir: fakeHome,
        baseEnv: { HOME: fakeHome, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '0' },
      });
      expect(envExplicitOff.AGY_CLI_FORCE_FILE_TOKEN_STORAGE).toBe('0');
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});
