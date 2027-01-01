import type { ScanPlatform } from '../engine/batchScanner';
import type { GameData } from '../types/chess';

export interface WatchProfile {
  platform: ScanPlatform;
  username: string;
  autoWatch: boolean;
}

export interface WatchBaseline {
  platform: ScanPlatform;
  username: string;
  lastSeenGameId: string;
  lastSeenCreatedAt?: number;
}

export type AutoWatchDecision =
  | { action: 'seed'; nextBaseline: WatchBaseline }
  | { action: 'ignore'; nextBaseline: WatchBaseline }
  | { action: 'notify'; nextBaseline: WatchBaseline }
  | { action: 'autoload'; nextBaseline: WatchBaseline };

const WATCH_PROFILE_STORAGE_KEY = 'caissa:watch-profile:v1';
const WATCH_BASELINE_STORAGE_KEY = 'caissa:watch-baseline:v1';

export const DEFAULT_WATCH_PROFILE: WatchProfile = {
  platform: 'lichess',
  username: '',
  autoWatch: false,
};

export function loadWatchProfile(): WatchProfile {
  try {
    const raw = localStorage.getItem(WATCH_PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WATCH_PROFILE };
    const parsed = JSON.parse(raw) as Partial<WatchProfile>;
    return {
      platform: parsed.platform === 'chesscom' ? 'chesscom' : 'lichess',
      username: typeof parsed.username === 'string' ? parsed.username.trim().slice(0, 60) : '',
      autoWatch: Boolean(parsed.autoWatch),
    };
  } catch {
    return { ...DEFAULT_WATCH_PROFILE };
  }
}

export function saveWatchProfile(profile: WatchProfile): void {
  try {
    localStorage.setItem(
      WATCH_PROFILE_STORAGE_KEY,
      JSON.stringify({
        platform: profile.platform === 'chesscom' ? 'chesscom' : 'lichess',
        username: profile.username.trim().slice(0, 60),
        autoWatch: Boolean(profile.autoWatch),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadWatchBaseline(): WatchBaseline | null {
  try {
    const raw = localStorage.getItem(WATCH_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WatchBaseline>;
    if (
      (parsed.platform !== 'lichess' && parsed.platform !== 'chesscom') ||
      typeof parsed.username !== 'string' ||
      !parsed.username.trim() ||
      typeof parsed.lastSeenGameId !== 'string' ||
      !parsed.lastSeenGameId.trim()
    ) {
      return null;
    }
    return {
      platform: parsed.platform,
      username: parsed.username.trim().toLowerCase(),
      lastSeenGameId: parsed.lastSeenGameId.trim(),
      lastSeenCreatedAt:
        typeof parsed.lastSeenCreatedAt === 'number' && Number.isFinite(parsed.lastSeenCreatedAt)
          ? parsed.lastSeenCreatedAt
          : undefined,
    };
  } catch {
    return null;
  }
}

export function saveWatchBaseline(baseline: WatchBaseline | null): void {
  try {
    if (!baseline) {
      localStorage.removeItem(WATCH_BASELINE_STORAGE_KEY);
      return;
    }
    localStorage.setItem(
      WATCH_BASELINE_STORAGE_KEY,
      JSON.stringify({
        platform: baseline.platform,
        username: baseline.username.trim().toLowerCase(),
        lastSeenGameId: baseline.lastSeenGameId.trim(),
        ...(baseline.lastSeenCreatedAt !== undefined
          ? { lastSeenCreatedAt: baseline.lastSeenCreatedAt }
          : {}),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function isSameWatchedAccount(
  baseline: WatchBaseline | null,
  profile: WatchProfile
): boolean {
  if (!baseline) return false;
  return (
    baseline.platform === profile.platform &&
    baseline.username.toLowerCase() === profile.username.trim().toLowerCase()
  );
}

/**
 * Decide how a silent Auto-Watch poll should react to the watched account's latest game.
 *
 * Crucially, the baseline tracks the *watched account's* latest known game ID rather than
 * whatever older game the user currently has open in Review — so reviewing an older game
 * (or reloading the page while reviewing one) never triggers a false jump to the latest game.
 */
export function evaluateAutoWatchPoll(params: {
  profile: WatchProfile;
  baseline: WatchBaseline | null;
  fetchedGameId: string;
  fetchedCreatedAt?: number;
  currentGameId: string;
  currentGameSource: GameData['source'];
  isIdleInReview: boolean;
}): AutoWatchDecision {
  const {
    profile,
    baseline,
    fetchedGameId,
    fetchedCreatedAt,
    currentGameId,
    currentGameSource,
    isIdleInReview,
  } = params;

  const cleanUser = profile.username.trim().toLowerCase();
  const nextBaseline: WatchBaseline = {
    platform: profile.platform,
    username: cleanUser,
    lastSeenGameId: fetchedGameId,
    lastSeenCreatedAt: fetchedCreatedAt,
  };

  // First silent check for this watched account: record the baseline silently without hijacking
  if (!isSameWatchedAccount(baseline, profile) || !baseline) {
    return { action: 'seed', nextBaseline };
  }

  // Same latest game as already seen for this account: nothing new was played
  if (fetchedGameId === baseline.lastSeenGameId) {
    return { action: 'ignore', nextBaseline: baseline };
  }

  // Guard against API reordering / deleted games returning an older timestamp
  if (
    fetchedCreatedAt !== undefined &&
    baseline.lastSeenCreatedAt !== undefined &&
    fetchedCreatedAt < baseline.lastSeenCreatedAt
  ) {
    return { action: 'ignore', nextBaseline: baseline };
  }

  // User already has this exact new game loaded manually
  if (fetchedGameId === currentGameId) {
    return { action: 'ignore', nextBaseline };
  }

  // Only auto-switch if user is idle in Review AND was on the previous latest game (or sample).
  // If they intentionally opened an older game/PGN/FEN, show a non-intrusive "New game" pill instead.
  const canAutoReplaceCurrentGame =
    currentGameId === baseline.lastSeenGameId || currentGameSource === 'sample';

  if (isIdleInReview && canAutoReplaceCurrentGame) {
    return { action: 'autoload', nextBaseline };
  }

  return { action: 'notify', nextBaseline };
}
