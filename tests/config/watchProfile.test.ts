import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WATCH_PROFILE,
  loadWatchProfile,
  saveWatchProfile,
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
});
