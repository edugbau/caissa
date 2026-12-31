import type { AnalyzedMove, GameData } from '../types/chess';
import type { StructuredCoachResponse } from '../ai/coachSchema';
import { extractBoardFacts, sanitizePromptField } from '../engine/boardFacts';
import { formatScore } from '../engine/classification';
import type { MistakeEntry, NotebookSnapshot, PatternStat } from './types';

const BROWSER_STORAGE_KEY = 'caissa:notebook:v1';

function readBrowserEntries(): MistakeEntry[] {
  try {
    const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MistakeEntry[]) : [];
  } catch {
    return [];
  }
}

function writeBrowserEntries(entries: MistakeEntry[]): void {
  try {
    localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

function computeNextReviewBrowser(practiceStreak: number, solved: boolean, now = new Date()): string {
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

export function makeMistakeId(gameId: string, ply: number): string {
  return `${gameId}:${ply}`;
}

export function isMistakeDueForReview(entry: MistakeEntry, now = new Date()): boolean {
  if (entry.practiceAttempts === 0 || entry.practiceSolved === 0) return true;
  if (!entry.nextReviewAt) return true;
  const reviewTs = Date.parse(entry.nextReviewAt);
  return Number.isNaN(reviewTs) || reviewTs <= now.getTime();
}

export function inferFallbackTags(move: AnalyzedMove, facts: ReturnType<typeof extractBoardFacts>): string[] {
  const tags: string[] = [];
  if (facts.hangingPiecesAfter.some((h) => h.color === move.color)) {
    tags.push('Hanging piece');
  }
  if (move.quality === 'miss') {
    tags.push('Missed tactic');
  }
  if (facts.phase === 'opening') {
    tags.push('Opening slip');
  } else if (facts.phase === 'endgame') {
    tags.push('Endgame technique');
  } else if (tags.length === 0) {
    tags.push('Tactical oversight');
  }
  return tags.slice(0, 3);
}

/**
 * Construct a MistakeEntry from an analyzed move (enriched with Stockfish best move)
 * and optional structured Coach output. Returns null if the move has no known best move.
 */
export function buildMistakeEntryFromMove(
  game: GameData,
  move: AnalyzedMove,
  structured?: StructuredCoachResponse
): MistakeEntry | null {
  const bestMoveUci = move.bestMoveUci ?? move.topLinesBefore[0]?.pvUci[0] ?? null;
  const bestMoveSan = move.bestMoveSan ?? move.topLinesBefore[0]?.pvSan[0] ?? null;
  if (!bestMoveUci || !bestMoveSan || bestMoveUci === move.uci) return null;

  const facts = extractBoardFacts(move);
  const tags =
    structured && structured.tags.length > 0
      ? structured.tags
      : inferFallbackTags(move, facts);

  const headline =
    structured?.headline?.trim() ||
    `${move.moveNumber}${move.color === 'w' ? '.' : '...'}${move.san} dropped advantage; ${bestMoveSan} was stronger.`;

  const bestLineUci =
    move.topLinesBefore[0]?.pvUci && move.topLinesBefore[0].pvUci.length >= 3
      ? move.topLinesBefore[0].pvUci.slice(0, 5)
      : undefined;
  const bestLineSan =
    bestLineUci && move.topLinesBefore[0]?.pvSan
      ? move.topLinesBefore[0].pvSan.slice(0, bestLineUci.length)
      : undefined;

  return {
    id: makeMistakeId(game.id, move.ply),
    createdAt: new Date().toISOString(),
    gameId: game.id,
    gameTitle: `${game.white.name} vs ${game.black.name}`,
    opening: game.opening
      ? `${game.opening.eco ? `${game.opening.eco} ` : ''}${game.opening.name}`
      : undefined,
    phase: facts.phase,
    ply: move.ply,
    moveNumber: move.moveNumber,
    side: move.color,
    playedSan: move.san,
    playedUci: move.uci,
    bestMoveSan,
    bestMoveUci,
    bestLineUci,
    bestLineSan,
    drillKind: move.quality === 'miss' ? 'tactic' : 'defense',
    fenBefore: move.fenBefore,
    fenAfter: move.fenAfter,
    quality: move.quality ?? 'mistake',
    winProbLoss: Number((move.winProbLoss ?? 0).toFixed(1)),
    evalBefore: formatScore(move.evalBefore),
    evalAfter: formatScore(move.evalAfter),
    headline,
    tags,
    betterPlanCaption: structured?.betterPlan?.caption,
    hint: structured?.hint,
    practiceAttempts: 0,
    practiceSolved: 0,
  };
}

/**
 * Aggregate recurring mistake tags for the Notebook dashboard & Coach memory.
 */
export function computePatternStats(entries: MistakeEntry[]): PatternStat[] {
  const byKey = new Map<
    string,
    {
      label: string;
      count: number;
      totalLoss: number;
      attempts: number;
      solved: number;
      lastSeenAt: string;
    }
  >();

  for (const entry of entries) {
    for (const rawTag of entry.tags) {
      const label = rawTag.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        existing.count += 1;
        existing.totalLoss += entry.winProbLoss;
        existing.attempts += entry.practiceAttempts;
        existing.solved += entry.practiceSolved;
        if (entry.createdAt > existing.lastSeenAt) {
          existing.lastSeenAt = entry.createdAt;
        }
      } else {
        byKey.set(key, {
          label,
          count: 1,
          totalLoss: entry.winProbLoss,
          attempts: entry.practiceAttempts,
          solved: entry.practiceSolved,
          lastSeenAt: entry.createdAt,
        });
      }
    }
  }

  return Array.from(byKey.values())
    .map((s) => ({
      tag: s.label,
      count: s.count,
      avgWinLoss: Math.round((s.totalLoss / s.count) * 10) / 10,
      solvedRate: s.attempts > 0 ? Math.round((s.solved / s.attempts) * 100) : null,
      lastSeenAt: s.lastSeenAt,
    }))
    .sort((a, b) => b.count - a.count || b.avgWinLoss - a.avgWinLoss);
}

/**
 * Build a compact, non-bloated memory block summarizing the student's recurring
 * mistake patterns from their local notebook. Returns empty string if no entries exist.
 */
export function buildPlayerPatternMemory(
  entries: MistakeEntry[],
  game: GameData,
  move: AnalyzedMove,
  language: 'en' | 'es' = 'en'
): string {
  // Exclude the current move itself so the model doesn't echo it as "past history"
  const currentId = makeMistakeId(game.id, move.ply);
  const past = entries.filter((e) => e.id !== currentId);
  if (past.length === 0) return '';

  const topPatterns = computePatternStats(past).slice(0, 4);
  const rawOpeningName = game.opening?.name;
  const openingName = sanitizePromptField(rawOpeningName, 80);
  const sameOpening = rawOpeningName
    ? past.filter((e) => e.opening?.toLowerCase().includes(rawOpeningName.toLowerCase()))
    : [];

  const patternList = topPatterns
    .map((p) => `${sanitizePromptField(p.tag, 40)} (${p.count}x, avg -${p.avgWinLoss}% win)`)
    .join('; ');
  const firstSameOpeningTags = sameOpening[0]
    ? sameOpening[0].tags.map((t) => sanitizePromptField(t, 40)).filter(Boolean).join(', ')
    : '';

  if (language === 'es') {
    const lines = [
      '=== PATRONES RECURRENTES DEL JUGADOR (CUADERNO LOCAL) ===',
      `Errores previos registrados: ${past.length}`,
      patternList ? `Patrones más frecuentes: ${patternList}` : '',
      sameOpening.length > 0 && openingName
        ? `En ${openingName}: ${sameOpening.length} error(es) previo(s) (ej. ${sameOpening[0].moveNumber}${sameOpening[0].side === 'w' ? '.' : '...'}${sameOpening[0].playedSan}: ${firstSameOpeningTags}).`
        : '',
      'Si esta jugada repite alguno de estos hábitos, menciónalo brevemente en una frase corta (no lo fuerces si no tiene relación).',
    ];
    return lines.filter(Boolean).join('\n');
  }

  const lines = [
    '=== STUDENT RECURRING MISTAKE PATTERNS (LOCAL NOTEBOOK) ===',
    `Previously logged mistakes: ${past.length}`,
    patternList ? `Most frequent patterns: ${patternList}` : '',
    sameOpening.length > 0 && openingName
      ? `In ${openingName}: ${sameOpening.length} prior mistake(s) (e.g. ${sameOpening[0].moveNumber}${sameOpening[0].side === 'w' ? '.' : '...'}${sameOpening[0].playedSan}: ${firstSameOpeningTags}).`
      : '',
    'If this move repeats one of these habits, briefly call it out in one short phrase (never force it if unrelated).',
  ];
  return lines.filter(Boolean).join('\n');
}

export async function loadNotebook(): Promise<NotebookSnapshot> {
  try {
    const res = await fetch('/api/notebook');
    if (res.ok) {
      return (await res.json()) as NotebookSnapshot;
    }
  } catch {
    // Fallback to browser localStorage when served statically
  }
  return {
    storageMode: 'browser',
    entries: readBrowserEntries(),
  };
}

export async function saveMistakeEntries(incoming: MistakeEntry[]): Promise<NotebookSnapshot> {
  if (incoming.length === 0) return loadNotebook();
  try {
    const res = await fetch('/api/notebook/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(incoming.length === 1 ? { entry: incoming[0] } : { entries: incoming }),
    });
    if (res.ok) {
      return (await res.json()) as NotebookSnapshot;
    }
  } catch {
    // fallback below
  }

  const existing = readBrowserEntries();
  const map = new Map<string, MistakeEntry>(existing.map((e) => [e.id, e]));
  for (const item of incoming) {
    const prev = map.get(item.id);
    map.set(
      item.id,
      prev
        ? {
            ...prev,
            ...item,
            createdAt: prev.createdAt,
            practiceAttempts: prev.practiceAttempts,
            practiceSolved: prev.practiceSolved,
            lastPracticedAt: prev.lastPracticedAt,
            nextReviewAt: prev.nextReviewAt,
          }
        : item
    );
  }
  const entries = Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  writeBrowserEntries(entries);
  return { storageMode: 'browser', entries };
}

export async function recordMistakePractice(
  id: string,
  solved: boolean
): Promise<NotebookSnapshot> {
  try {
    const res = await fetch(`/api/notebook/entries/${encodeURIComponent(id)}/practice`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ solved }),
    });
    if (res.ok) {
      return (await res.json()) as NotebookSnapshot;
    }
  } catch {
    // fallback below
  }

  const existing = readBrowserEntries();
  const now = new Date();
  const entries = existing.map((e) => {
    if (e.id !== id) return e;
    const nextSolved = e.practiceSolved + (solved ? 1 : 0);
    const prevStreak = e.practiceStreak ?? e.practiceSolved;
    const nextStreak = solved ? prevStreak + 1 : 0;
    return {
      ...e,
      practiceAttempts: e.practiceAttempts + 1,
      practiceSolved: nextSolved,
      practiceStreak: nextStreak,
      lastPracticedAt: now.toISOString(),
      nextReviewAt: computeNextReviewBrowser(nextStreak, solved, now),
    };
  });
  writeBrowserEntries(entries);
  return { storageMode: 'browser', entries };
}

export async function deleteMistakeEntry(id: string): Promise<NotebookSnapshot> {
  try {
    const res = await fetch(`/api/notebook/entries/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      return (await res.json()) as NotebookSnapshot;
    }
  } catch {
    // fallback below
  }

  const entries = readBrowserEntries().filter((e) => e.id !== id);
  writeBrowserEntries(entries);
  return { storageMode: 'browser', entries };
}
