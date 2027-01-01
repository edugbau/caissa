export type Side = 'w' | 'b';

/**
 * Engine score always normalized from White's perspective:
 * positive = White advantage, negative = Black advantage.
 */
export type Score =
  | { type: 'cp'; value: number }
  | { type: 'mate'; value: number; winner?: Side };

export type MoveQuality =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'miss';

export interface EngineLine {
  multipv: number;
  score: Score;
  depth: number;
  pvUci: string[];
  pvSan: string[];
}

export interface AnalyzedMove {
  ply: number;
  moveNumber: number;
  color: Side;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: Score | null;
  evalAfter: Score | null;
  /** Win probability (0..100) from the mover's perspective BEFORE the move */
  winProbBefore: number | null;
  /** Win probability (0..100) from the mover's perspective AFTER the move */
  winProbAfter: number | null;
  /** Expected win% lost by playing this move (0..100) */
  winProbLoss: number | null;
  quality: MoveQuality | null;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  topLinesBefore: EngineLine[];
  refutationLine: EngineLine | null;
  clock: string | null;
  lichessComment: string | null;
}

export interface PlayerInfo {
  name: string;
  rating?: number;
}

export interface GameData {
  id: string;
  source: 'lichess' | 'chesscom' | 'pgn' | 'fen' | 'sample';
  url?: string;
  white: PlayerInfo;
  black: PlayerInfo;
  result: string;
  opening?: {
    eco?: string;
    name: string;
  };
  speed?: string;
  createdAt?: number;
  pgn: string;
  initialFen: string;
  moves: AnalyzedMove[];
}

export interface LichessGameSummary {
  id: string;
  url: string;
  speed: string;
  rated: boolean;
  createdAt: number;
  white: PlayerInfo;
  black: PlayerInfo;
  winner?: 'white' | 'black';
  status: string;
  opening?: { eco?: string; name: string };
  hasAnalysis: boolean;
  platform?: 'lichess' | 'chesscom';
  /** Embedded PGN when already provided by the platform API (e.g. Chess.com archives) */
  pgn?: string;
}

export type LocalCliId = 'agy' | 'claude' | 'codex' | 'gemini';

export type AIProviderId =
  | 'local-cli'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'ollama'
  | 'custom';

export interface AIConfig {
  provider: AIProviderId;
  localCli: LocalCliId;
  apiKey: string;
  model: string;
  baseUrl: string;
  playerElo: number;
  language: 'es' | 'en';
}

import type { StructuredCoachResponse, VerifiedLineBundle } from '../ai/coachSchema';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Semantic turn kind so Retry regenerates only this turn without wiping the thread */
  kind?: 'explain' | 'question' | 'compare';
  /** Stored candidate pair so Retry can re-run a Compare turn cleanly */
  compareMeta?: {
    candidateA: { san: string; uci: string };
    candidateB: { san: string; uci: string };
  };
  /** Compact summary badges of verified local tools executed for this turn */
  toolsUsed?: string[];
  structured?: StructuredCoachResponse;
  /** Immutable Stockfish line snapshot bound to `structured.steps` at generation time */
  lineBundle?: VerifiedLineBundle;
  createdAt: number;
}

export interface MoveClassificationMeta {
  id: MoveQuality;
  label: string;
  shortLabel: string;
  glyph: string;
  color: string;
  /** High-contrast foreground color for glyphs placed inside the badge */
  badgeFg: string;
  /** WCAG AA text color (>= 4.5:1) on light surfaces */
  textOnLight: string;
  /** WCAG AA text color (>= 4.5:1) on dark surfaces */
  textOnDark: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
}
