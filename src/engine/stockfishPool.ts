import type { EngineLine } from '../types/chess';
import { StockfishEngine } from './stockfish';

export interface PoolAnalyzeOptions {
  depth?: number;
  multipv?: number;
  signal?: AbortSignal;
}

interface QueuedTask {
  fen: string;
  options: PoolAnalyzeOptions;
  resolve: (lines: EngineLine[]) => void;
  reject: (err: unknown) => void;
}

/**
 * Isolated multi-worker pool of Stockfish WASM instances for fast batch scanning.
 * Never collides with the main live board Stockfish singleton and releases every
 * worker cleanly on `terminateAll()` to keep browser memory flat.
 */
export class StockfishPool {
  private readonly workers: StockfishEngine[];
  private readonly idle: StockfishEngine[];
  private readonly queue: QueuedTask[] = [];
  private disposed = false;

  constructor(size?: number, workerFactory?: () => Worker) {
    const hardware =
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 4;
    const poolSize = Math.max(1, Math.min(3, size ?? Math.min(2, Math.max(1, hardware - 1))));
    this.workers = Array.from({ length: poolSize }, () => new StockfishEngine(workerFactory));
    this.idle = [...this.workers];
  }

  get size(): number {
    return this.workers.length;
  }

  analyzePosition(fen: string, options: PoolAnalyzeOptions = {}): Promise<EngineLine[]> {
    if (this.disposed) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }
    if (options.signal?.aborted) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }

    return new Promise<EngineLine[]>((resolve, reject) => {
      const wrappedTask: QueuedTask = {
        fen,
        options,
        resolve: (lines) => {
          options.signal?.removeEventListener('abort', onAbort);
          resolve(lines);
        },
        reject: (err) => {
          options.signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      };

      const onAbort = () => {
        const idx = this.queue.indexOf(wrappedTask);
        if (idx >= 0) {
          this.queue.splice(idx, 1);
          reject(new DOMException('Aborted', 'AbortError'));
        }
      };

      if (options.signal) {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }

      this.queue.push(wrappedTask);
      this.pump();
    });
  }

  private pump(): void {
    if (this.disposed) return;
    while (this.idle.length > 0 && this.queue.length > 0) {
      const worker = this.idle.shift()!;
      const task = this.queue.shift()!;
      if (task.options.signal?.aborted) {
        this.idle.push(worker);
        task.reject(new DOMException('Aborted', 'AbortError'));
        continue;
      }

      worker
        .analyzePosition(task.fen, task.options)
        .then((lines) => {
          task.resolve(lines);
        })
        .catch((err) => {
          task.reject(err);
        })
        .finally(() => {
          if (!this.disposed) {
            this.idle.push(worker);
            this.pump();
          }
        });
    }
  }

  terminateAll(): void {
    this.disposed = true;
    while (this.queue.length > 0) {
      const t = this.queue.shift()!;
      t.reject(new DOMException('Aborted', 'AbortError'));
    }
    for (const w of this.workers) {
      w.terminate();
    }
    this.idle.length = 0;
  }
}
