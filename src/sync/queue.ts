/**
 * Sequential write queue. Local state is updated optimistically by the caller;
 * operations push those changes to GitHub one at a time, in order.
 *
 * - Sequential: keeps per-issue ordering and stays under GitHub's secondary
 *   rate limits.
 * - On failure the queue pauses (later operations may depend on the failed one)
 *   until the user retries or discards.
 * - Optionally persistent: operations are plain data (no closures) so they can be
 *   written to a store and resumed after the app is killed or restarted.
 */

export interface QueueStore<T> {
  load(): T[];
  save(ops: T[]): void;
}

export interface QueueOptions<T> {
  /** Performs one operation. Throwing pauses the queue. */
  execute: (op: T) => Promise<void>;
  store?: QueueStore<T>;
  formatError?: (e: unknown) => string;
}

export interface QueueState {
  /** Operations not yet finished, including the running one. */
  pending: number;
  running: boolean;
  failed: { label: string; error: string } | null;
  /** Bumped whenever an operation completes successfully. */
  completed: number;
}

export class SyncQueue<T extends { label: string }> {
  private ops: T[];
  private running = false;
  private failedOp: { op: T; error: string } | null = null;
  private completed = 0;
  private listeners = new Set<() => void>();
  private snapshot: QueueState;
  private opts: QueueOptions<T>;

  constructor(opts: QueueOptions<T>) {
    this.opts = opts;
    this.ops = opts.store ? [...opts.store.load()] : [];
    this.snapshot = { pending: this.ops.length, running: false, failed: null, completed: 0 };
  }

  /**
   * Starts processing operations left over from a previous session. Call once after
   * construction (kept explicit so a discarded duplicate instance never runs anything).
   */
  resume(): void {
    void this.pump();
  }

  /** Number of operations not finished yet (running one included). */
  get size(): number {
    return this.ops.length;
  }

  /** Snapshot of the queued operations (e.g. to rebuild placeholders after a restart). */
  pendingOps(): readonly T[] {
    return this.ops;
  }

  enqueue(op: T): void {
    this.ops.push(op);
    this.persist();
    this.emit();
    void this.pump();
  }

  /**
   * Persists progress an operation recorded on itself while running (the operation
   * object is shared with the queue), e.g. "issue already created".
   */
  update(): void {
    this.persist();
  }

  /** Re-runs the failed operation and continues with the rest. */
  retry(): void {
    if (!this.failedOp) return;
    this.failedOp = null;
    this.emit();
    void this.pump();
  }

  /** Drops the failed operation and everything queued behind it. */
  discard(): void {
    this.ops = [];
    this.failedOp = null;
    this.persist();
    this.emit();
  }

  getState = (): QueueState => this.snapshot;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private async pump(): Promise<void> {
    if (this.running || this.failedOp) return;
    this.running = true;
    this.emit();
    while (this.ops.length > 0 && !this.failedOp) {
      const op = this.ops[0];
      try {
        await this.opts.execute(op);
        this.ops.shift();
        this.completed++;
        this.persist();
      } catch (e) {
        const format = this.opts.formatError ?? ((x: unknown) => (x instanceof Error ? x.message : String(x)));
        this.failedOp = { op, error: format(e) };
      }
      this.emit();
    }
    this.running = false;
    this.emit();
  }

  private persist(): void {
    this.opts.store?.save(this.ops);
  }

  private emit(): void {
    this.snapshot = {
      pending: this.ops.length,
      running: this.running,
      failed: this.failedOp ? { label: this.failedOp.op.label, error: this.failedOp.error } : null,
      completed: this.completed,
    };
    for (const l of this.listeners) l();
  }
}
