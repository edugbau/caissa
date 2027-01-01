import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import type { MistakeEntry } from '../src/notebook/types';
import {
  HttpBodyError,
  readBoundedJsonBody,
  verifyLocalApiRequest,
} from './requestSecurity.ts';

export interface NotebookMiddlewareDeps {
  /** Override base directory (defaults to `~/.caissa/notebook` or `CAISSA_NOTEBOOK_DIR`). */
  baseDir?: string;
  allowLan?: boolean;
}

const VALID_PHASES = new Set(['opening', 'middlegame', 'endgame']);
const VALID_QUALITIES = new Set([
  'book',
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]);
const YAML_KEYWORDS = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', '~']);
const MAX_NOTEBOOK_ENTRIES = 2000;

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
  const cleaned = val.replace(/[\r\n\0]+/g, ' ').trim();
  if (
    cleaned === '' ||
    YAML_KEYWORDS.has(cleaned.toLowerCase()) ||
    /^[-?:]/.test(cleaned) ||
    /[:#"'[\]{},&*?|>!%@`\\]/.test(cleaned)
  ) {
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
    `phase: ${yamlEscape(entry.phase)}`,
    `side: ${entry.side === 'w' ? 'white' : 'black'}`,
    `move: ${yamlEscape(`${entry.moveNumber}${entry.side === 'w' ? '.' : '...'}${entry.playedSan}`)}`,
    `best_move: ${yamlEscape(entry.bestMoveSan)}`,
    `quality: ${yamlEscape(entry.quality)}`,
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

function writeFileAtomic(targetPath: string, content: string) {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

function writeNotebookIndexAndSummary(baseDir: string, entries: MistakeEntry[]) {
  ensureNotebookDirs(baseDir);
  writeFileAtomic(
    indexFilePath(baseDir),
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), entries }, null, 2)
  );
  writeFileAtomic(path.join(baseDir, 'patterns.md'), renderPatternsSummaryMarkdown(entries));
}

function writeMistakeFile(baseDir: string, entry: MistakeEntry) {
  ensureNotebookDirs(baseDir);
  const file = path.join(baseDir, 'mistakes', mistakeEntryFilename(entry));
  writeFileAtomic(file, renderMistakeMarkdown(entry));
}

function removeMistakeFile(baseDir: string, entry: MistakeEntry) {
  const file = path.join(baseDir, 'mistakes', mistakeEntryFilename(entry));
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore
  }
}

export function computeNextReviewIso(
  practiceStreak: number,
  solved: boolean,
  now = new Date()
): string {
  const days = !solved
    ? 0
    : practiceStreak <= 1
      ? 1
      : practiceStreak === 2
        ? 3
        : practiceStreak === 3
          ? 7
          : 14;
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\0\r]+/g, '').trim().slice(0, maxLen);
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeMistakeEntry(raw: unknown): MistakeEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const id = clampStr(e.id, 120);
  const fenBefore = clampStr(e.fenBefore, 140);
  const bestMoveUci = clampStr(e.bestMoveUci, 8);
  const playedSan = clampStr(e.playedSan, 16);
  const bestMoveSan = clampStr(e.bestMoveSan, 16);

  if (!id || !fenBefore || bestMoveUci.length < 4 || !playedSan || !bestMoveSan) {
    return null;
  }

  const phaseRaw = clampStr(e.phase, 20, 'middlegame');
  const phase = (VALID_PHASES.has(phaseRaw) ? phaseRaw : 'middlegame') as MistakeEntry['phase'];
  const qualityRaw = clampStr(e.quality, 20, 'mistake');
  const quality = (
    VALID_QUALITIES.has(qualityRaw) ? qualityRaw : 'mistake'
  ) as MistakeEntry['quality'];
  const side: 'w' | 'b' = e.side === 'b' ? 'b' : 'w';
  const tags = Array.isArray(e.tags)
    ? Array.from(
        new Set(
          e.tags
            .filter((t): t is string => typeof t === 'string')
            .map((t) => clampStr(t, 40))
            .filter(Boolean)
        )
      ).slice(0, 12)
    : [];

  return {
    id,
    createdAt: clampStr(e.createdAt, 40) || new Date().toISOString(),
    gameId: clampStr(e.gameId, 100, 'game'),
    gameTitle: clampStr(e.gameTitle, 160, 'Chess game'),
    opening: clampStr(e.opening, 120) || undefined,
    ply: Math.round(clampFinite(e.ply, 1, 1000, 1)),
    moveNumber: Math.round(clampFinite(e.moveNumber, 1, 500, 1)),
    side,
    phase,
    fenBefore,
    fenAfter: clampStr(e.fenAfter, 140, fenBefore),
    playedSan,
    playedUci: clampStr(e.playedUci, 8, bestMoveUci),
    bestMoveSan,
    bestMoveUci,
    quality,
    evalBefore: clampStr(e.evalBefore, 20, '0.0'),
    evalAfter: clampStr(e.evalAfter, 20, '0.0'),
    winProbLoss: clampFinite(e.winProbLoss, 0, 100, 0),
    tags,
    headline: clampStr(e.headline, 320),
    betterPlanCaption: clampStr(e.betterPlanCaption, 400) || undefined,
    hint: clampStr(e.hint, 280) || undefined,
    practiceAttempts: Math.round(clampFinite(e.practiceAttempts, 0, 100_000, 0)),
    practiceSolved: Math.round(clampFinite(e.practiceSolved, 0, 100_000, 0)),
    practiceStreak:
      typeof e.practiceStreak === 'number'
        ? Math.round(clampFinite(e.practiceStreak, 0, 100_000, 0))
        : undefined,
    lastPracticedAt: clampStr(e.lastPracticedAt, 40) || undefined,
    nextReviewAt: clampStr(e.nextReviewAt, 40) || undefined,
  };
}

function safeDecodeParam(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function createNotebookHandlers(deps: NotebookMiddlewareDeps = {}) {
  const baseDir = deps.baseDir ?? getDefaultNotebookDir();
  const displayNotebookPath = deps.baseDir ? baseDir : '~/.caissa/notebook';
  let writeChain: Promise<void> = Promise.resolve();

  const withWriteLock = <T>(fn: () => T | Promise<T>): Promise<T> => {
    const task = writeChain.then(fn);
    writeChain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  };

  const handleRequest = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const urlPath = (req.url ?? '/').split('?')[0];

    // GET /api/notebook
    if (req.method === 'GET' && (urlPath === '/' || urlPath === '')) {
      if (!verifyLocalApiRequest(req, res, { allowLan: deps.allowLan })) return;
      const entries = readNotebookIndex(baseDir);
      sendJson(res, 200, {
        storageMode: 'filesystem',
        notebookPath: displayNotebookPath,
        entries,
      });
      return;
    }

    // POST /api/notebook/entries (upsert single entry or batch of entries)
    if (req.method === 'POST' && urlPath === '/entries') {
      if (!verifyLocalApiRequest(req, res, { requireJsonBody: true, allowLan: deps.allowLan })) {
        return;
      }
      void (async () => {
        try {
          const body = await readBoundedJsonBody<{ entry?: unknown; entries?: unknown[] }>(
            req,
            256_000
          );
          const incoming: MistakeEntry[] = [];
          if (body.entry) {
            const clean = sanitizeMistakeEntry(body.entry);
            if (clean) incoming.push(clean);
          } else if (Array.isArray(body.entries)) {
            for (const item of body.entries.slice(0, 100)) {
              const clean = sanitizeMistakeEntry(item);
              if (clean) incoming.push(clean);
            }
          }
          if (incoming.length === 0) {
            sendJson(res, 400, { error: 'Invalid mistake entry payload.' });
            return;
          }

          const nextEntries = await withWriteLock(() => {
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
              if (prev && mistakeEntryFilename(prev) !== mistakeEntryFilename(merged)) {
                removeMistakeFile(baseDir, prev);
              }
              map.set(merged.id, merged);
              writeMistakeFile(baseDir, merged);
            }

            const sorted = Array.from(map.values())
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
              .slice(0, MAX_NOTEBOOK_ENTRIES);
            writeNotebookIndexAndSummary(baseDir, sorted);
            return sorted;
          });

          sendJson(res, 200, {
            storageMode: 'filesystem',
            notebookPath: displayNotebookPath,
            entries: nextEntries,
          });
        } catch (err) {
          const status = err instanceof HttpBodyError ? err.status : 400;
          sendJson(res, status, { error: err instanceof Error ? err.message : 'Bad request' });
        }
      })();
      return;
    }

    // PATCH /api/notebook/entries/:id/practice
    const practiceMatch = urlPath.match(/^\/entries\/([^/]+)\/practice$/);
    if (req.method === 'PATCH' && practiceMatch) {
      if (!verifyLocalApiRequest(req, res, { requireJsonBody: true, allowLan: deps.allowLan })) {
        return;
      }
      const targetId = safeDecodeParam(practiceMatch[1]);
      if (!targetId) {
        sendJson(res, 400, { error: 'Malformed entry id.' });
        return;
      }
      void (async () => {
        try {
          const body = await readBoundedJsonBody<{ solved?: boolean }>(req, 16_000);
          const solved = Boolean(body.solved);
          const result = await withWriteLock(() => {
            const existing = readNotebookIndex(baseDir);
            const idx = existing.findIndex((e) => e.id === targetId);
            if (idx === -1) return null;

            const prev = existing[idx];
            const now = new Date();
            const nextSolved = prev.practiceSolved + (solved ? 1 : 0);
            const prevStreak = prev.practiceStreak ?? prev.practiceSolved;
            const nextStreak = solved ? prevStreak + 1 : 0;
            const updated: MistakeEntry = {
              ...prev,
              practiceAttempts: prev.practiceAttempts + 1,
              practiceSolved: nextSolved,
              practiceStreak: nextStreak,
              lastPracticedAt: now.toISOString(),
              nextReviewAt: computeNextReviewIso(nextStreak, solved, now),
            };

            const nextEntries = [...existing];
            nextEntries[idx] = updated;
            writeMistakeFile(baseDir, updated);
            writeNotebookIndexAndSummary(baseDir, nextEntries);
            return { updated, nextEntries };
          });

          if (!result) {
            sendJson(res, 404, { error: 'Mistake entry not found.' });
            return;
          }

          sendJson(res, 200, {
            storageMode: 'filesystem',
            notebookPath: displayNotebookPath,
            entry: result.updated,
            entries: result.nextEntries,
          });
        } catch (err) {
          const status = err instanceof HttpBodyError ? err.status : 400;
          sendJson(res, status, { error: err instanceof Error ? err.message : 'Bad request' });
        }
      })();
      return;
    }

    // DELETE /api/notebook/entries/:id
    const deleteMatch = urlPath.match(/^\/entries\/([^/]+)$/);
    if (req.method === 'DELETE' && deleteMatch) {
      if (!verifyLocalApiRequest(req, res, { allowLan: deps.allowLan })) return;
      const targetId = safeDecodeParam(deleteMatch[1]);
      if (!targetId) {
        sendJson(res, 400, { error: 'Malformed entry id.' });
        return;
      }
      void (async () => {
        const nextEntries = await withWriteLock(() => {
          const existing = readNotebookIndex(baseDir);
          const target = existing.find((e) => e.id === targetId);
          if (!target) return null;
          removeMistakeFile(baseDir, target);
          const remaining = existing.filter((e) => e.id !== targetId);
          writeNotebookIndexAndSummary(baseDir, remaining);
          return remaining;
        });
        if (!nextEntries) {
          sendJson(res, 404, { error: 'Mistake entry not found.' });
          return;
        }
        sendJson(res, 200, {
          storageMode: 'filesystem',
          notebookPath: displayNotebookPath,
          entries: nextEntries,
        });
      })();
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
