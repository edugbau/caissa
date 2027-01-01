import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import {
  buildSafeCliEnv,
  HttpBodyError,
  isValidModelId,
  readBoundedJsonBody,
  verifyLocalApiRequest,
} from './requestSecurity.ts';

export type LocalCliId = 'agy' | 'claude' | 'codex' | 'gemini';

export interface LocalCliModelOption {
  id: string;
  label: string;
  group?: string;
}

interface LocalCliChatBody {
  cli?: LocalCliId;
  model?: string;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
}

const VALID_CLIS = new Set<LocalCliId>(['agy', 'claude', 'codex', 'gemini']);

function getSearchPaths(): string[] {
  const envPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  const extra = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
  ];
  return Array.from(new Set([...envPath, ...extra]));
}

export function resolveCliBinary(cli: LocalCliId, extraDirs: string[] = []): string | null {
  for (const dir of [...extraDirs, ...getSearchPaths()]) {
    const candidate = path.join(dir, cli);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const stat = fs.statSync(candidate);
      if (stat.isFile()) return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Strip ANSI escape sequences and spinner carriage-return lines from `agy models` output,
 * returning structured `{ id, label, group }` entries.
 */
export function parseAgyModelsOutput(raw: string): LocalCliModelOption[] {
  // Remove ANSI escape codes
  const noAnsi = raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  const results: LocalCliModelOption[] = [];
  const seen = new Set<string>();

  for (const rawLine of noAnsi.split('\n')) {
    // Handle carriage-return spinner updates on the same line: keep only segment after last \r
    const segment = rawLine.includes('\r') ? rawLine.slice(rawLine.lastIndexOf('\r') + 1) : rawLine;
    const line = segment.trim();
    if (!line) continue;
    if (line.startsWith('Fetching ') || line.startsWith('Error:')) continue;

    // Expected format: "<model-id>\t<Human Readable Label>" (pipe/non-TTY)
    // or "<model-id>   <Human Readable Label>" (TTY aligned columns)
    const match = line.match(/^([a-z0-9][a-z0-9._-]{2,})(?:\t+|\s{2,})(.+)$/);
    if (!match) continue;

    const id = match[1].trim();
    const label = match[2].trim();
    if (seen.has(id)) continue;
    seen.add(id);

    const group = inferModelGroup(label);
    results.push({ id, label, group });
  }

  return results;
}

function inferModelGroup(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes('orchestrator')) return 'Orchestrator';
  if (lower.includes('helium')) return 'Gemini Helium';
  if (lower.includes('neon')) return 'Gemini Neon';
  if (lower.includes('carbon')) return 'Gemini Carbon';
  if (lower.includes('hydrogen')) return 'Gemini Hydrogen';
  if (lower.includes('claude')) return 'Claude';
  return 'Other';
}

let agyModelsCache: { fetchedAt: number; models: LocalCliModelOption[] } | null = null;
let agyModelsInFlight: Promise<LocalCliModelOption[]> | null = null;
const MODELS_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_MODELS_STDOUT_BYTES = 256_000;

function killChildWithEscalation(child: ReturnType<typeof spawn>, graceMs = 5000) {
  if (child.killed || child.exitCode !== null) return;
  try {
    child.kill('SIGTERM');
  } catch {
    return;
  }
  const killTimer = setTimeout(() => {
    if (child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }, graceMs);
  killTimer.unref?.();
  child.once('exit', () => clearTimeout(killTimer));
}

export function discoverAgyModels(
  binaryPath: string,
  forceRefresh = false
): Promise<LocalCliModelOption[]> {
  if (
    !forceRefresh &&
    agyModelsCache &&
    Date.now() - agyModelsCache.fetchedAt < MODELS_CACHE_TTL_MS
  ) {
    return Promise.resolve(agyModelsCache.models);
  }

  if (agyModelsInFlight) {
    return agyModelsInFlight;
  }

  agyModelsInFlight = new Promise<LocalCliModelOption[]>((resolve) => {
    const child = spawn(binaryPath, ['models'], {
      shell: false,
      cwd: os.tmpdir(),
      env: buildSafeCliEnv(getSearchPaths().join(path.delimiter)),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let out = '';
    const timer = setTimeout(() => {
      killChildWithEscalation(child, 2000);
    }, 6000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (out.length < MAX_MODELS_STDOUT_BYTES) {
        out += chunk.slice(0, MAX_MODELS_STDOUT_BYTES - out.length);
      }
    });

    const finish = (models: LocalCliModelOption[]) => {
      clearTimeout(timer);
      agyModelsInFlight = null;
      resolve(models);
    };

    child.on('error', () => {
      finish([]);
    });

    child.on('close', (code) => {
      if (code === 0) {
        const parsed = parseAgyModelsOutput(out);
        if (parsed.length > 0) {
          agyModelsCache = { fetchedAt: Date.now(), models: parsed };
        }
        finish(parsed);
      } else {
        finish([]);
      }
    });
  });

  return agyModelsInFlight;
}

export function buildCliPrompt(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): string {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content.trim())
    .filter(Boolean)
    .join('\n\n');

  const turns = messages.filter((m) => m.role !== 'system');
  const sections: string[] = [];

  if (system) {
    sections.push(`INSTRUCTIONS:\n${system}`);
  }

  if (turns.length === 1) {
    sections.push(turns[0].content);
  } else if (turns.length > 1) {
    const convo = turns
      .map((m) => `${m.role === 'user' ? 'USER' : 'COACH'}:\n${m.content}`)
      .join('\n\n---\n\n');
    sections.push(`CONVERSATION:\n${convo}\n\nRespond as COACH to the latest USER message.`);
  }

  return sections.join('\n\n====================================\n\n');
}

export function buildCliInvocation(
  cli: LocalCliId,
  binaryPath: string,
  prompt: string,
  model?: string
): { bin: string; args: string[]; stdinText: string | null } {
  const cleanModel = model && model.trim() && model.trim() !== 'default' ? model.trim() : null;

  if (cli === 'agy') {
    const args = ['--disable-slash-commands', '--output-format', 'stream-json'];
    if (cleanModel) args.push('--model', cleanModel);
    args.push('-p', prompt);
    return { bin: binaryPath, args, stdinText: null };
  }

  if (cli === 'claude') {
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
    ];
    if (cleanModel) args.push('--model', cleanModel);
    return { bin: binaryPath, args, stdinText: prompt };
  }

  if (cli === 'codex') {
    const args = ['exec', '--json', '--skip-git-repo-check'];
    if (cleanModel) args.push('-m', cleanModel);
    args.push('-');
    return { bin: binaryPath, args, stdinText: prompt };
  }

  const args = ['-p', prompt];
  if (cleanModel) args.push('-m', cleanModel);
  return { bin: binaryPath, args, stdinText: null };
}

export interface ParsedCliStreamEvent {
  delta?: string;
  finalFallback?: string;
  error?: string;
}

/**
 * Parse a single NDJSON stdout event emitted by `agy --output-format stream-json`,
 * `claude --output-format stream-json --verbose --include-partial-messages`, or
 * `codex exec --json`.
 */
export function parseCliStreamEvent(cli: LocalCliId, raw: unknown): ParsedCliStreamEvent {
  if (!raw || typeof raw !== 'object') return {};
  const evt = raw as Record<string, unknown>;

  if (cli === 'agy') {
    const stepUpdate = evt.step_update as { text_delta?: string } | undefined;
    if (evt.event === 'step_update' && typeof stepUpdate?.text_delta === 'string') {
      return stepUpdate.text_delta ? { delta: stepUpdate.text_delta } : {};
    }
    const result = evt.result as { response?: string; error?: string } | undefined;
    if (evt.event === 'result' && result) {
      if (typeof result.error === 'string' && result.error) return { error: result.error };
      if (typeof result.response === 'string' && result.response) {
        return { finalFallback: result.response };
      }
    }
    return {};
  }

  if (cli === 'claude') {
    // Claude Code stream-json with --include-partial-messages wraps Anthropic SSE events inside
    // `{ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } }`
    // or emits top-level `{ type: "content_block_delta", delta: { text } }`.
    const inner =
      evt.type === 'stream_event' && evt.event && typeof evt.event === 'object'
        ? (evt.event as Record<string, unknown>)
        : evt;

    if (inner.type === 'content_block_delta') {
      const deltaObj = inner.delta as { type?: string; text?: string } | undefined;
      if (typeof deltaObj?.text === 'string' && deltaObj.text) {
        return { delta: deltaObj.text };
      }
    }

    if (evt.type === 'assistant' && evt.message && typeof evt.message === 'object') {
      const content = (evt.message as { content?: Array<{ type?: string; text?: string }> }).content;
      if (Array.isArray(content)) {
        const text = content
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('');
        if (text) return { finalFallback: text };
      }
    }

    if (evt.type === 'result') {
      if (evt.is_error && typeof evt.result === 'string' && evt.result) {
        return { error: evt.result };
      }
      if (typeof evt.result === 'string' && evt.result) {
        return { finalFallback: evt.result };
      }
    }
    return {};
  }

  if (cli === 'codex') {
    // Codex `exec --json` emits JSONL events such as:
    // - `{ type: "response.output_text.delta", delta: "..." }` / `{ type: "agent_message.delta", delta: "..." }`
    // - `{ type: "item.completed", item: { type: "agent_message", text: "..." } }`
    // - `{ type: "error", message: "..." }` / `{ type: "turn.failed", error: { message } }`
    const type = typeof evt.type === 'string' ? evt.type : '';
    if (
      (type.endsWith('.delta') || type === 'message_delta' || type === 'text_delta') &&
      typeof evt.delta === 'string' &&
      evt.delta
    ) {
      return { delta: evt.delta };
    }
    if (type === 'item.completed' || type === 'item.updated') {
      const item = evt.item as { type?: string; text?: string; content?: Array<{ text?: string }> } | undefined;
      if (item?.type === 'agent_message' || item?.type === 'message') {
        if (typeof item.text === 'string' && item.text) {
          return { finalFallback: item.text };
        }
        if (Array.isArray(item.content)) {
          const text = item.content.map((c) => c.text ?? '').join('');
          if (text) return { finalFallback: text };
        }
      }
    }
    if (type === 'error' && typeof evt.message === 'string' && evt.message) {
      return { error: evt.message };
    }
    if (type === 'turn.failed') {
      const errObj = evt.error as { message?: string } | string | undefined;
      const msg = typeof errObj === 'string' ? errObj : errObj?.message;
      if (msg) return { error: msg };
    }
    return {};
  }

  return {};
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export interface LocalCliMiddlewareDeps {
  resolveBinary?: (cli: LocalCliId) => string | null;
  discoverAgyModelsFn?: (binaryPath: string, forceRefresh?: boolean) => Promise<LocalCliModelOption[]>;
  timeoutMs?: number;
  maxConcurrentChats?: number;
  allowLan?: boolean;
}

export function createLocalCliHandlers(deps: LocalCliMiddlewareDeps = {}) {
  const resolveBin = deps.resolveBinary ?? ((cli: LocalCliId) => resolveCliBinary(cli));
  const discoverAgy = deps.discoverAgyModelsFn ?? discoverAgyModels;
  const timeoutMs = deps.timeoutMs ?? 90_000;
  const maxConcurrentChats = deps.maxConcurrentChats ?? 2;
  let activeChats = 0;

  const handleStatus = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'GET') return next();
    if (!verifyLocalApiRequest(req, res, { allowLan: deps.allowLan })) return;

    const forceRefresh = Boolean(req.url && req.url.includes('refresh=1'));
    const agyPath = resolveBin('agy');
    const claudePath = resolveBin('claude');
    const codexPath = resolveBin('codex');
    const geminiPath = resolveBin('gemini');

    const agyModels = agyPath ? await discoverAgy(agyPath, forceRefresh) : [];

    sendJson(res, 200, {
      bridgeAvailable: true,
      clis: {
        agy: { installed: Boolean(agyPath), models: agyModels },
        claude: { installed: Boolean(claudePath), models: [] },
        codex: { installed: Boolean(codexPath), models: [] },
        gemini: { installed: Boolean(geminiPath), models: [] },
      },
    });
  };

  const handleChat = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'POST') return next();
    if (!verifyLocalApiRequest(req, res, { requireJsonBody: true, allowLan: deps.allowLan })) {
      return;
    }

    void (async () => {
      let body: LocalCliChatBody;
      try {
        body = await readBoundedJsonBody<LocalCliChatBody>(req, 512_000);
      } catch (err) {
        const status = err instanceof HttpBodyError ? err.status : 400;
        sendJson(res, status, {
          error: err instanceof Error ? err.message : 'Bad request',
        });
        return;
      }

      const cli = body.cli;
      if (!cli || !VALID_CLIS.has(cli)) {
        sendJson(res, 400, { error: 'Invalid CLI. Choose agy, claude, codex, or gemini.' });
        return;
      }

      if (typeof body.model === 'string' && !isValidModelId(body.model)) {
        sendJson(res, 400, { error: 'Invalid model identifier.' });
        return;
      }

      const binaryPath = resolveBin(cli);
      if (!binaryPath) {
        const installHints: Record<LocalCliId, string> = {
          agy: 'agy login',
          claude: 'npm i -g @anthropic-ai/claude-code && claude login',
          codex: 'npm i -g @openai/codex && codex login',
          gemini: 'npm i -g @google/gemini-cli && gemini',
        };
        sendJson(res, 404, {
          error: `CLI "${cli}" not found on this host. Install & authenticate it first: ${installHints[cli]}`,
        });
        return;
      }

      const messages = Array.isArray(body.messages) ? body.messages : [];
      if (messages.length === 0) {
        sendJson(res, 400, { error: 'No messages provided.' });
        return;
      }

      if (activeChats >= maxConcurrentChats) {
        sendJson(res, 429, { error: 'Too many active CLI requests. Wait for the current response to finish.' });
        return;
      }

      activeChats += 1;
      let slotReleased = false;
      const releaseSlot = () => {
        if (!slotReleased) {
          slotReleased = true;
          activeChats = Math.max(0, activeChats - 1);
        }
      };

      const prompt = buildCliPrompt(messages);
      const { bin, args, stdinText } = buildCliInvocation(cli, binaryPath, prompt, body.model);

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      const sendEvent = (obj: unknown) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(obj)}\n\n`);
        }
      };

      const child = spawn(bin, args, {
        shell: false,
        cwd: os.tmpdir(),
        env: buildSafeCliEnv(getSearchPaths().join(path.delimiter)),
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdoutReceived = false;
      let streamLineBuf = '';
      let emittedAnyDelta = false;
      let stderrBuf = '';

      const timeout = setTimeout(() => {
        killChildWithEscalation(child, 5000);
      }, timeoutMs);

      res.on('close', () => {
        clearTimeout(timeout);
        if (!res.writableEnded) {
          killChildWithEscalation(child, 3000);
          releaseSlot();
        }
      });

      const handleStructuredCliLine = (rawLine: string, hadNewline: boolean) => {
        const line = rawLine.trim();
        if (!line) return;
        if (!line.startsWith('{')) {
          // Backwards-compatible fallback for plain-text output (preserve original newline only)
          stdoutReceived = true;
          emittedAnyDelta = true;
          sendEvent({ delta: hadNewline ? `${rawLine}\n` : rawLine });
          return;
        }
        try {
          const parsed = parseCliStreamEvent(cli, JSON.parse(line));
          if (parsed.error) {
            sendEvent({ error: parsed.error });
          } else if (parsed.delta) {
            stdoutReceived = true;
            emittedAnyDelta = true;
            sendEvent({ delta: parsed.delta });
          } else if (parsed.finalFallback && !emittedAnyDelta) {
            stdoutReceived = true;
            emittedAnyDelta = true;
            sendEvent({ delta: parsed.finalFallback });
          }
        } catch {
          // Not valid JSON event; pass through if non-empty
          stdoutReceived = true;
          emittedAnyDelta = true;
          sendEvent({ delta: hadNewline ? `${rawLine}\n` : rawLine });
        }
      };

      const usesNdjsonStream = cli === 'agy' || cli === 'claude' || cli === 'codex';

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        if (!chunk) return;
        if (usesNdjsonStream) {
          streamLineBuf += chunk;
          const lines = streamLineBuf.split('\n');
          streamLineBuf = lines.pop() ?? '';
          for (const line of lines) {
            handleStructuredCliLine(line, true);
          }
          return;
        }
        stdoutReceived = true;
        sendEvent({ delta: chunk });
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        if (stderrBuf.length < 4000) {
          stderrBuf += chunk;
        }
      });

      child.on('error', (err) => {
        clearTimeout(timeout);
        releaseSlot();
        sendEvent({ error: `Failed to spawn ${cli}: ${err.message}` });
        if (!res.writableEnded) {
          res.write('data: [DONE]\n\n');
          res.end();
        }
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        releaseSlot();
        if (usesNdjsonStream && streamLineBuf.trim()) {
          handleStructuredCliLine(streamLineBuf, false);
          streamLineBuf = '';
        }
        if (code !== 0) {
          const cleanErr = stderrBuf.trim().slice(0, 500);
          if (!stdoutReceived || cleanErr) {
            sendEvent({
              error:
                cleanErr ||
                `CLI "${cli}" exited with code ${code}. Make sure you are logged in (e.g. "${cli} login" or "${cli}").`,
            });
          }
        }
        if (!res.writableEnded) {
          res.write('data: [DONE]\n\n');
          res.end();
        }
      });

      if (stdinText !== null) {
        child.stdin.write(stdinText);
      }
      child.stdin.end();
    })();
  };

  return { handleStatus, handleChat };
}

function attachLocalCliMiddleware(middlewares: Connect.Server) {
  const { handleStatus, handleChat } = createLocalCliHandlers();
  middlewares.use('/api/local-cli/status', (req, res, next) => {
    void handleStatus(req, res, next);
  });
  middlewares.use('/api/local-cli/chat', (req, res, next) => {
    handleChat(req, res, next);
  });
}

export function localCliPlugin(): Plugin {
  return {
    name: 'caissa-local-cli-bridge',
    configureServer(server) {
      attachLocalCliMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachLocalCliMiddleware(server.middlewares);
    },
  };
}
