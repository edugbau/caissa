import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';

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
const MODELS_CACHE_TTL_MS = 5 * 60 * 1000;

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

  return new Promise((resolve) => {
    const child = spawn(binaryPath, ['models'], {
      shell: false,
      cwd: os.tmpdir(),
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let out = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, 6000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      out += chunk;
    });

    child.on('error', () => {
      clearTimeout(timer);
      resolve([]);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        const parsed = parseAgyModelsOutput(out);
        if (parsed.length > 0) {
          agyModelsCache = { fetchedAt: Date.now(), models: parsed };
        }
        resolve(parsed);
      } else {
        resolve([]);
      }
    });
  });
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
    const args = ['-p'];
    if (cleanModel) args.push('--model', cleanModel);
    return { bin: binaryPath, args, stdinText: prompt };
  }

  if (cli === 'codex') {
    const args = ['exec', '--skip-git-repo-check'];
    if (cleanModel) args.push('-m', cleanModel);
    args.push('-');
    return { bin: binaryPath, args, stdinText: prompt };
  }

  const args = ['-p', prompt];
  if (cleanModel) args.push('-m', cleanModel);
  return { bin: binaryPath, args, stdinText: null };
}

function readJsonBody(req: IncomingMessage): Promise<LocalCliChatBody> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8');
      if (raw.length > 512_000) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as LocalCliChatBody) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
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
}

export function createLocalCliHandlers(deps: LocalCliMiddlewareDeps = {}) {
  const resolveBin = deps.resolveBinary ?? ((cli: LocalCliId) => resolveCliBinary(cli));
  const discoverAgy = deps.discoverAgyModelsFn ?? discoverAgyModels;
  const timeoutMs = deps.timeoutMs ?? 90_000;

  const handleStatus = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'GET') return next();
    const forceRefresh = Boolean(req.url && req.url.includes('refresh=1'));
    const agyPath = resolveBin('agy');
    const claudePath = resolveBin('claude');
    const codexPath = resolveBin('codex');
    const geminiPath = resolveBin('gemini');

    const agyModels = agyPath ? await discoverAgy(agyPath, forceRefresh) : [];

    sendJson(res, 200, {
      bridgeAvailable: true,
      clis: {
        agy: { installed: Boolean(agyPath), path: agyPath, models: agyModels },
        claude: { installed: Boolean(claudePath), path: claudePath, models: [] },
        codex: { installed: Boolean(codexPath), path: codexPath, models: [] },
        gemini: { installed: Boolean(geminiPath), path: geminiPath, models: [] },
      },
    });
  };

  const handleChat = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'POST') return next();

    void (async () => {
      let body: LocalCliChatBody;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Bad request',
        });
        return;
      }

      const cli = body.cli;
      if (!cli || !VALID_CLIS.has(cli)) {
        sendJson(res, 400, { error: 'Invalid CLI. Choose agy, claude, codex, or gemini.' });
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
        env: {
          ...process.env,
          PATH: getSearchPaths().join(path.delimiter),
          NO_COLOR: '1',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdoutReceived = false;
      let agyStreamBuf = '';
      let agyEmittedAnyDelta = false;
      let stderrBuf = '';

      const timeout = setTimeout(() => {
        child.kill('SIGTERM');
      }, timeoutMs);

      res.on('close', () => {
        clearTimeout(timeout);
        if (!res.writableEnded && !child.killed) {
          child.kill('SIGTERM');
        }
      });

      const handleAgyNdjsonLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;
        if (!line.startsWith('{')) {
          // Backwards-compatible fallback for plain-text output
          stdoutReceived = true;
          agyEmittedAnyDelta = true;
          sendEvent({ delta: `${rawLine}\n` });
          return;
        }
        try {
          const evt = JSON.parse(line) as {
            event?: string;
            step_update?: { text_delta?: string; step_type?: string };
            result?: { status?: string; response?: string; error?: string };
          };
          if (evt.event === 'step_update' && typeof evt.step_update?.text_delta === 'string') {
            const delta = evt.step_update.text_delta;
            if (delta) {
              stdoutReceived = true;
              agyEmittedAnyDelta = true;
              sendEvent({ delta });
            }
          } else if (evt.event === 'result' && evt.result) {
            if (evt.result.error) {
              sendEvent({ error: evt.result.error });
            } else if (!agyEmittedAnyDelta && typeof evt.result.response === 'string' && evt.result.response) {
              stdoutReceived = true;
              agyEmittedAnyDelta = true;
              sendEvent({ delta: evt.result.response });
            }
          }
        } catch {
          // Not valid JSON event; pass through if non-empty
          stdoutReceived = true;
          agyEmittedAnyDelta = true;
          sendEvent({ delta: rawLine });
        }
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        if (!chunk) return;
        if (cli === 'agy') {
          agyStreamBuf += chunk;
          const lines = agyStreamBuf.split('\n');
          agyStreamBuf = lines.pop() ?? '';
          for (const line of lines) {
            handleAgyNdjsonLine(line);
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
        sendEvent({ error: `Failed to spawn ${cli}: ${err.message}` });
        if (!res.writableEnded) {
          res.write('data: [DONE]\n\n');
          res.end();
        }
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        if (cli === 'agy' && agyStreamBuf.trim()) {
          handleAgyNdjsonLine(agyStreamBuf);
          agyStreamBuf = '';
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
