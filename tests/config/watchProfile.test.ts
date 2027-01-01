import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WATCH_PROFILE,
  evaluateAutoWatchPoll,
  loadWatchBaseline,
  loadWatchProfile,
  saveWatchBaseline,
  saveWatchProfile,
  type WatchBaseline,
  type WatchProfile,
} from '../../src/config/watchProfile';

describe('config/watchProfile', () => {
  const store = new Map<string, string>();
  const origLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: origLocalStorage,
    });
  });

  it('persists and loads WatchProfile safely with fallback defaults', () => {
    expect(loadWatchProfile()).toEqual(DEFAULT_WATCH_PROFILE);

    saveWatchProfile({
      platform: 'chesscom',
      username: '  Hikaru  ',
      autoWatch: true,
    });
    expect(loadWatchProfile()).toEqual({
      platform: 'chesscom',
      username: 'Hikaru',
      autoWatch: true,
    });

    store.set('caissa:watch-profile:v1', '{broken json');
    expect(loadWatchProfile()).toEqual(DEFAULT_WATCH_PROFILE);
  });

  it('persists and loads WatchBaseline safely', () => {
    expect(loadWatchBaseline()).toBeNull();

    saveWatchBaseline({
      platform: 'lichess',
      username: '  DrNykterstein  ',
      lastSeenGameId: 'abc12345',
      lastSeenCreatedAt: 1700000000000,
    });
    expect(loadWatchBaseline()).toEqual({
      platform: 'lichess',
      username: 'drnykterstein',
      lastSeenGameId: 'abc12345',
      lastSeenCreatedAt: 1700000000000,
    });

    saveWatchBaseline(null);
    expect(loadWatchBaseline()).toBeNull();
  });

  it('seeds baseline silently on first poll without hijacking the open game', () => {
    const profile: WatchProfile = { platform: 'chesscom', username: 'edu', autoWatch: true };
    const decision = evaluateAutoWatchPoll({
      profile,
      baseline: null,
      fetchedGameId: 'cc-100',
      fetchedCreatedAt: 1700000100000,
      currentGameId: 'cc-95',
      currentGameSource: 'chesscom',
      isIdleInReview: true,
    });

    expect(decision.action).toBe('seed');
    expect(decision.nextBaseline.lastSeenGameId).toBe('cc-100');
  });

  it('never jumps to the latest game while reviewing an older game if no new game was played', () => {
    const profile: WatchProfile = { platform: 'chesscom', username: 'edu', autoWatch: true };
    const baseline: WatchBaseline = {
      platform: 'chesscom',
      username: 'edu',
      lastSeenGameId: 'cc-100',
      lastSeenCreatedAt: 1700000100000,
    };

    // User opened an older game (cc-95) and polls run every 25s returning cc-100
    const decision = evaluateAutoWatchPoll({
      profile,
      baseline,
      fetchedGameId: 'cc-100',
      fetchedCreatedAt: 1700000100000,
      currentGameId: 'cc-95',
      currentGameSource: 'chesscom',
      isIdleInReview: true,
    });

    expect(decision.action).toBe('ignore');
    expect(decision.nextBaseline.lastSeenGameId).toBe('cc-100');
  });

  it('notifies instead of hijacking if a new game finishes while reviewing an older game', () => {
    const profile: WatchProfile = { platform: 'chesscom', username: 'edu', autoWatch: true };
    const baseline: WatchBaseline = {
      platform: 'chesscom',
      username: 'edu',
      lastSeenGameId: 'cc-100',
      lastSeenCreatedAt: 1700000100000,
    };

    const decision = evaluateAutoWatchPoll({
      profile,
      baseline,
      fetchedGameId: 'cc-101',
      fetchedCreatedAt: 1700000500000,
      currentGameId: 'cc-95',
      currentGameSource: 'chesscom',
      isIdleInReview: true,
    });

    expect(decision.action).toBe('notify');
    expect(decision.nextBaseline.lastSeenGameId).toBe('cc-101');
  });

  it('auto-loads a brand new game when user was idle on the previous latest game or sample', () => {
    const profile: WatchProfile = { platform: 'lichess', username: 'edu', autoWatch: true };
    const baseline: WatchBaseline = {
      platform: 'lichess',
      username: 'edu',
      lastSeenGameId: 'game-100',
      lastSeenCreatedAt: 1700000100000,
    };

    // Idle on previous latest game -> auto-load new game
    const d1 = evaluateAutoWatchPoll({
      profile,
      baseline,
      fetchedGameId: 'game-101',
      fetchedCreatedAt: 1700000500000,
      currentGameId: 'game-100',
      currentGameSource: 'lichess',
      isIdleInReview: true,
    });
    expect(d1.action).toBe('autoload');
    expect(d1.nextBaseline.lastSeenGameId).toBe('game-101');

    // Busy in drill / Coach streaming -> notify instead of interrupting
    const d2 = evaluateAutoWatchPoll({
      profile,
      baseline,
      fetchedGameId: 'game-101',
      fetchedCreatedAt: 1700000500000,
      currentGameId: 'game-100',
      currentGameSource: 'lichess',
      isIdleInReview: false,
    });
    expect(d2.action).toBe('notify');

    // Older timestamp returned (e.g., deleted/reordered) -> ignore
    const d3 = evaluateAutoWatchPoll({
      profile,
      baseline,
      fetchedGameId: 'game-99',
      fetchedCreatedAt: 1700000050000,
      currentGameId: 'game-100',
      currentGameSource: 'lichess',
      isIdleInReview: true,
    });
    expect(d3.action).toBe('ignore');
  });
});
