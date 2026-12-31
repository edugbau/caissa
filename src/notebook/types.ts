import type { MoveQuality, Side } from '../types/chess';

export interface MistakeEntry {
  /** Deterministic key (`${gameId}:${ply}`) */
  id: string;
  createdAt: string;
  gameId: string;
  gameTitle: string;
  opening?: string;
  phase: 'opening' | 'middlegame' | 'endgame';
  ply: number;
  moveNumber: number;
  side: Side;
  playedSan: string;
  playedUci: string;
  bestMoveSan: string;
  bestMoveUci: string;
  /** Optional multi-move Stockfish PV (up to 5 plies) for 2-3 move tactical drills */
  bestLineUci?: string[];
  bestLineSan?: string[];
  /** Optional category used by No-Hint drills (never shown before solving) */
  drillKind?: 'tactic' | 'defense' | 'quiet';
  fenBefore: string;
  fenAfter: string;
  quality: MoveQuality;
  winProbLoss: number;
  evalBefore: string;
  evalAfter: string;
  headline: string;
  tags: string[];
  betterPlanCaption?: string;
  hint?: string;
  practiceAttempts: number;
  practiceSolved: number;
  /** Consecutive correct solves (resets to 0 on miss for honest spaced repetition) */
  practiceStreak?: number;
  lastPracticedAt?: string;
  nextReviewAt?: string;
}

export interface PatternStat {
  tag: string;
  count: number;
  avgWinLoss: number;
  solvedRate: number | null;
  lastSeenAt: string;
}

export interface NotebookSnapshot {
  storageMode: 'filesystem' | 'browser';
  notebookPath?: string;
  entries: MistakeEntry[];
}
