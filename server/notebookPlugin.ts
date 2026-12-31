import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import type { MistakeEntry } from '../src/notebook/types';

export interface NotebookMiddlewareDeps {
  /** Override base directory (defaults to `~/.caissa/notebook` or `CAISSA_NOTEBOOK_DIR`). */
  baseDir?: string;
}

export function getDefaultNotebookDir(): string {
  const envDir = process.env.CAISSA_NOTEBOOK_DIR?.trim();
  if (envDir) return path.resolve(envDir);
  return path.join(os.homedir(), '.caissa', 'notebook');
}

function sanitizeSlug(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'entry';
}

function yamlEscape(val: string): string {
  const cleaned = val.replace(/\r?\n/g, ' ').trim();
  if (/[:#"'[\]{},&*?|>!%@`]/.test(cleaned) || cleaned === '') {
    return JSON.stringify(cleaned);
  }
  return cleaned;
}

export function mistakeEntryFilename(entry: MistakeEntry): string {
  const datePart = (entry.createdAt || new Date().toISOString()).slice(0, 10);
  const slug = sanitizeSlug(`${datePart}-${entry.gameId}-p${entry.ply}-${entry.playedSan}`);
  return `${slug}.md`;
}

/**
 * Render an individual MistakeEntry as clean Markdown with YAML frontmatter.
 * Stored exclusively in cAIssa's own `~/.caissa/notebook/mistakes/` directory.
 */
export function renderMistakeMarkdown(entry: MistakeEntry): string {
  const tagsYaml =
    entry.tags.length > 0
      ? `[${entry.tags.map((t) => JSON.stringify(t)).join(', ')}]`
      : '[]';

  const lines = [
    '---',
    `id: ${yamlEscape(entry.id)}`,
    `date: ${yamlEscape(entry.createdAt)}`,
    `game: ${yamlEscape(entry.gameTitle)}`,
    entry.opening ? `opening: ${yamlEscape(entry.opening)}` : null,
    `phase: ${entry.phase}`,
    `side: ${entry.side === 'w' ? 'white' : 'black'}`,
    `move: ${yamlEscape(`${entry.moveNumber}${entry.side === 'w' ? '.' : '...'}${entry.playedSan}`)}`,
    `best_move: ${yamlEscape(entry.bestMoveSan)}`,
    `quality: ${entry.quality}`,
    `win_loss_pct: ${Number(entry.winProbLoss.toFixed(1))}`,
    `tags: ${tagsYaml}`,
    `practice_solved: ${entry.practiceSolved}`,
    `practice_attempts: ${entry.practiceAttempts}`,
    entry.nextReviewAt ? `next_review: ${yamlEscape(entry.nextReviewAt)}` : null,
    '---',
    '',
    `# ${entry.moveNumber}${entry.side === 'w' ? '.' : '...'} ${entry.playedSan} → Better: ${entry.bestMoveSan}`,
    '',
    entry.headline ? `> ${entry.headline}` : null,
    '',
    `- **Game:** ${entry.gameTitle}${entry.opening ? ` (${entry.opening})` : ''}`,
    `- **Evaluation:** ${entry.evalBefore} → ${entry.evalAfter} (−${entry.winProbLoss.toFixed(1)}% win)`,
    `- **FEN (before move):** \`${entry.fenBefore}\``,
    `- **FEN (after move):** \`${entry.fenAfter}\``,
    entry.betterPlanCaption ? `- **Better plan:** ${entry.betterPlanCaption}` : null,
    entry.hint ? `- **Drill hint:** ${entry.hint}` : null,
    '',
  ];

  return lines.filter((l) => l !== null).join('\n');
}

/**
 * Render an aggregate `patterns.md` summary so the user can also browse their
 * recurring mistakes in any Markdown reader without touching their personal vault.
 */
export function renderPatternsSummaryMarkdown(entries: MistakeEntry[]): string {
  const counts = new Map<string, { count: number; totalLoss: number; attempts: number; solved: number }>();
  for (const e of entries) {
    for (const rawTag of e.tags) {
      const tag = rawTag.trim();
      if (!tag) continue;
      const cur = counts.get(tag) ?? { count: 0, totalLoss: 0, attempts: 0, solved: 0 };
      cur.count += 1;
      cur.totalLoss += e.winProbLoss;
      cur.attempts += e.practiceAttempts;
      cur.solved += e.practiceSolved;
      counts.set(tag, cur);
    }
  }

  const sorted = Array.from(counts.entries()).sort((a, b) => b[1].count - a[1].count);
  const lines = [
    '# cAIssa Mistake & Pattern Summary',
    '',
    `Logged mistakes: **${entries.length}**`,
    '',
    '| Pattern | Occurrences | Avg Win% Loss | Drill Accuracy |',
    '| --- | ---: | ---: | ---: |',
  ];

  if (sorted.length === 0) {
    lines.push('| _(none yet)_ | 0 | — | — |');
  } else {
    for (const [tag, stat] of sorted) {
      const avg = (stat.totalLoss / stat.count).toFixed(1);
      const acc =
        stat.attempts > 0 ? `${Math.round((stat.solved / stat.attempts) * 100)}%` : '—';
      lines.push(`| ${tag.replace(/\|/g, '\\|')} | ${stat.count} | −${avg}% | ${acc} |`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

function ensureNotebookDirs(baseDir: string) {
  fs.mkdirSync(path.join(baseDir, 'mistakes'), { recursive: true });
}

function indexFilePath(baseDir: string): string {
  return path.join(baseDir, 'index.json');
}

export function readNotebookIndex(baseDir: string): MistakeEntry[] {
  const file = indexFilePath(baseDir);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (Array.isArray(parsed)) return parsed as MistakeEntry[];
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)) {
      return (parsed as { entries: MistakeEntry[] }).entries;
    }
  } catch {
    return [];
  }
  return [];
}

function writeNotebookIndexAndSummary(baseDir: string, entries: MistakeEntry[]) {
  ensureNotebookDirs(baseDir);
  fs.writeFileSync(
    indexFilePath(baseDir),
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), entries }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(baseDir, 'patterns.md'),
    renderPatternsSummaryMarkdown(entries),
    'utf8'
  );
}

function writeMistakeFile(baseDir: string, entry: MistakeEntry) {
  ensureNotebookDirs(baseDir);
  const file = path.join(baseDir, 'mistakes', mistakeEntryFilename(entry));
  fs.writeFileSync(file, renderMistakeMarkdown(entry), 'utf8');
}

function removeMistakeFile(baseDir: string, entry: MistakeEntry) {
  const file = path.join(baseDir, 'mistakes', mistakeEntryFilename(entry));
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore
  }
}

export function computeNextReviewIso(practiceSolved: number, solved: boolean, now = new Date()): string {
  const days = !solved ? 0 : practiceSolved <= 1 ? 1 : practiceSolved === 2 ? 3 : practiceSolved === 3 ? 7 : 14;
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8');
      if (raw.length > 256_000) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as T) : ({} as T));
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

function isValidMistakeEntry(raw: unknown): raw is MistakeEntry {
  if (!raw || typeof raw !== 'object') return false;
  const e = raw as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    e.id.trim().length > 0 &&
    typeof e.fenBefore === 'string' &&
    typeof e.bestMoveUci === 'string' &&
    e.bestMoveUci.length >= 4 &&
    typeof e.playedSan === 'string' &&
    typeof e.bestMoveSan === 'string'
  );
}

export function createNotebookHandlers(deps: NotebookMiddlewareDeps = {}) {
  const baseDir = deps.baseDir ?? getDefaultNotebookDir();

  const handleRequest = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const urlPath = (req.url ?? '/').split('?')[0];

    // GET /api/notebook
    if (req.method === 'GET' && (urlPath === '/' || urlPath === '')) {
      const entries = readNotebookIndex(baseDir);
      sendJson(res, 200, {
        storageMode: 'filesystem',
        notebookPath: baseDir,
        entries,
      });
      return;
    }

    // POST /api/notebook/entries (upsert single entry or batch of entries)
    if (req.method === 'POST' && urlPath === '/entries') {
      void (async () => {
        try {
          const body = await readJsonBody<{ entry?: unknown; entries?: unknown[] }>(req);
          const incoming: MistakeEntry[] = [];
          if (body.entry && isValidMistakeEntry(body.entry)) {
            incoming.push(body.entry);
          } else if (Array.isArray(body.entries)) {
            for (const item of body.entries) {
              if (isValidMistakeEntry(item)) incoming.push(item);
            }
          }
          if (incoming.length === 0) {
            sendJson(res, 400, { error: 'Invalid mistake entry payload.' });
            return;
          }

          const existing = readNotebookIndex(baseDir);
          const map = new Map<string, MistakeEntry>(existing.map((e) => [e.id, e]));

          for (const item of incoming) {
            const prev = map.get(item.id);
            const merged: MistakeEntry = prev
              ? {
                  ...prev,
                  ...item,
                  createdAt: prev.createdAt,
                  practiceAttempts: prev.practiceAttempts,
                  practiceSolved: prev.practiceSolved,
                  lastPracticedAt: prev.lastPracticedAt,
                  nextReviewAt: prev.nextReviewAt,
                }
              : {
                  ...item,
                  createdAt: item.createdAt || new Date().toISOString(),
                  practiceAttempts: item.practiceAttempts ?? 0,
                  practiceSolved: item.practiceSolved ?? 0,
                };
            map.set(merged.id, merged);
            writeMistakeFile(baseDir, merged);
          }

          const nextEntries = Array.from(map.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          );
          writeNotebookIndexAndSummary(baseDir, nextEntries);
          sendJson(res, 200, {
            storageMode: 'filesystem',
            notebookPath: baseDir,
            entries: nextEntries,
          });
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' });
        }
      })();
      return;
    }

    // PATCH /api/notebook/entries/:id/practice
    const practiceMatch = urlPath.match(/^\/entries\/([^/]+)\/practice$/);
    if (req.method === 'PATCH' && practiceMatch) {
      const targetId = decodeURIComponent(practiceMatch[1]);
      void (async () => {
        try {
          const body = await readJsonBody<{ solved?: boolean }>(req);
          const solved = Boolean(body.solved);
          const existing = readNotebookIndex(baseDir);
          const idx = existing.findIndex((e) => e.id === targetId);
          if (idx === -1) {
            sendJson(res, 404, { error: 'Mistake entry not found.' });
            return;
          }

          const prev = existing[idx];
          const now = new Date();
          const nextSolved = prev.practiceSolved + (solved ? 1 : 0);
          const updated: MistakeEntry = {
            ...prev,
            practiceAttempts: prev.practiceAttempts + 1,
            practiceSolved: nextSolved,
            lastPracticedAt: now.toISOString(),
            nextReviewAt: computeNextReviewIso(nextSolved, solved, now),
          };

          const nextEntries = [...existing];
          nextEntries[idx] = updated;
          writeMistakeFile(baseDir, updated);
          writeNotebookIndexAndSummary(baseDir, nextEntries);

          sendJson(res, 200, {
            storageMode: 'filesystem',
            notebookPath: baseDir,
            entry: updated,
            entries: nextEntries,
          });
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' });
        }
      })();
      return;
    }

    // DELETE /api/notebook/entries/:id
    const deleteMatch = urlPath.match(/^\/entries\/([^/]+)$/);
    if (req.method === 'DELETE' && deleteMatch) {
      const targetId = decodeURIComponent(deleteMatch[1]);
      const existing = readNotebookIndex(baseDir);
      const target = existing.find((e) => e.id === targetId);
      if (!target) {
        sendJson(res, 404, { error: 'Mistake entry not found.' });
        return;
      }
      removeMistakeFile(baseDir, target);
      const nextEntries = existing.filter((e) => e.id !== targetId);
      writeNotebookIndexAndSummary(baseDir, nextEntries);
      sendJson(res, 200, {
        storageMode: 'filesystem',
        notebookPath: baseDir,
        entries: nextEntries,
      });
      return;
    }

    next();
  };

  return { handleRequest, baseDir };
}

function attachNotebookMiddleware(middlewares: Connect.Server) {
  const { handleRequest } = createNotebookHandlers();
  middlewares.use('/api/notebook', handleRequest);
}

export function notebookPlugin(): Plugin {
  return {
    name: 'caissa-local-notebook',
    configureServer(server) {
      attachNotebookMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachNotebookMiddleware(server.middlewares);
    },
  };
}
