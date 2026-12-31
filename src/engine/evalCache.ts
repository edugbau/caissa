import type { EngineLine } from '../types/chess';

const DB_NAME = 'caissa-eval-cache-v1';
const STORE_NAME = 'evals';
const DB_VERSION = 1;
const MAX_MEMORY_ENTRIES = 4000;
const MAX_IDB_ENTRIES = 10000;

interface CachedEvalRecord {
  fenKey: string;
  depth: number;
  multipv: number;
  lines: EngineLine[];
  updatedAt: number;
}

const memoryCache = new Map<string, CachedEvalRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let writesSincePrune = 0;

/**
 * Strip halfmove clock and fullmove number so transpositions and identical
 * board states share cached Stockfish evaluations cleanly.
 */
export function normalizeFenForCache(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length >= 4) {
    return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
  }
  return fen.trim();
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'fenKey' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function putMemory(record: CachedEvalRecord): void {
  if (memoryCache.has(record.fenKey)) {
    memoryCache.delete(record.fenKey);
  }
  memoryCache.set(record.fenKey, record);
  if (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) memoryCache.delete(oldestKey);
  }
}

function satisfiesRequest(
  record: CachedEvalRecord | undefined,
  minDepth: number,
  minMultiPv: number
): boolean {
  if (!record || record.lines.length === 0) return false;
  return record.depth >= minDepth && record.multipv >= minMultiPv;
}

function isBetterOrEqualRecord(
  existing: CachedEvalRecord | undefined,
  depth: number,
  multipv: number
): boolean {
  if (!existing) return false;
  return existing.depth >= depth && existing.multipv >= multipv;
}

async function pruneOldIdbEntries(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const countReq = store.count();
    await new Promise<void>((resolve) => {
      countReq.onsuccess = () => {
        const total = countReq.result;
        const toDelete = total - MAX_IDB_ENTRIES;
        if (toDelete <= 0) {
          resolve();
          return;
        }
        const index = store.index('updatedAt');
        let deleted = 0;
        const cursorReq = index.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor || deleted >= toDelete) {
            resolve();
            return;
          }
          cursor.delete();
          deleted++;
          cursor.continue();
        };
        cursorReq.onerror = () => resolve();
      };
      countReq.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota / private mode errors
  }
}

/**
 * Retrieve cached Stockfish lines for a position if an evaluation with at least
 * `minDepth` and `minMultiPv` already exists in memory or IndexedDB.
 */
export async function getCachedEngineLines(
  fen: string,
  minDepth: number,
  minMultiPv = 1
): Promise<EngineLine[] | null> {
  const fenKey = normalizeFenForCache(fen);
  const mem = memoryCache.get(fenKey);
  if (satisfiesRequest(mem, minDepth, minMultiPv)) {
    return mem!.lines.slice(0, minMultiPv);
  }

  const db = await openCacheDb();
  if (!db) return null;

  try {
    const record = await new Promise<CachedEvalRecord | undefined>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(fenKey);
      req.onsuccess = () => resolve(req.result as CachedEvalRecord | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (record && record.lines.length > 0) {
      putMemory(record);
      if (satisfiesRequest(record, minDepth, minMultiPv)) {
        return record.lines.slice(0, minMultiPv);
      }
    }
  } catch {
    // ignore IDB read failures
  }
  return null;
}

/**
 * Store Stockfish lines in memory + IndexedDB, never overwriting a deeper/wider entry.
 */
export async function setCachedEngineLines(
  fen: string,
  depth: number,
  multipv: number,
  lines: EngineLine[]
): Promise<void> {
  if (lines.length === 0 || depth <= 0) return;
  const fenKey = normalizeFenForCache(fen);
  const actualDepth = Math.max(depth, lines[0]?.depth ?? 0);
  const existingMem = memoryCache.get(fenKey);
  if (isBetterOrEqualRecord(existingMem, actualDepth, multipv)) {
    return;
  }

  const record: CachedEvalRecord = {
    fenKey,
    depth: actualDepth,
    multipv,
    lines,
    updatedAt: Date.now(),
  };
  putMemory(record);

  const db = await openCacheDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(fenKey);
      getReq.onsuccess = () => {
        const existingDb = getReq.result as CachedEvalRecord | undefined;
        if (isBetterOrEqualRecord(existingDb, actualDepth, multipv)) {
          putMemory(existingDb!);
          resolve();
          return;
        }
        const putReq = store.put(record);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => resolve();
      };
      getReq.onerror = () => resolve();
    });

    writesSincePrune++;
    if (writesSincePrune >= 200) {
      writesSincePrune = 0;
      void pruneOldIdbEntries(db);
    }
  } catch {
    // ignore IDB write failures
  }
}

/** Clear in-memory eval cache (used in unit tests). */
export function clearEvalCacheMemory(): void {
  memoryCache.clear();
}
