import type { ScanPlatform } from '../engine/batchScanner';

export interface WatchProfile {
  platform: ScanPlatform;
  username: string;
  autoWatch: boolean;
}

const WATCH_PROFILE_STORAGE_KEY = 'caissa:watch-profile:v1';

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
