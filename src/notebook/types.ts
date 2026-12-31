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
