import { describe, expect, it } from "vitest";
import { SyncQueue, type QueueStore } from "./queue";

interface Job {
  label: string;
  run: () => Promise<void>;
}
const exec = (j: Job) => j.run();
const mk = (formatError?: (e: unknown) => string) => new SyncQueue<Job>({ execute: exec, formatError });

const tick = () => new Promise((r) => setTimeout(r, 0));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("SyncQueue", () => {
  it("runs jobs sequentially in order", async () => {
    const q = mk();
    const order: string[] = [];
    const a = deferred();
    q.enqueue({ label: "a", run: async () => { order.push("a-start"); await a.promise; order.push("a-end"); } });
    q.enqueue({ label: "b", run: async () => { order.push("b"); } });
    await tick();
    expect(order).toEqual(["a-start"]);
    expect(q.getState().pending).toBe(2);
    a.resolve();
    await tick();
    await tick();
    expect(order).toEqual(["a-start", "a-end", "b"]);
    expect(q.getState()).toMatchObject({ pending: 0, running: false, failed: null, completed: 2 });
  });

  it("pauses on failure and resumes with retry", async () => {
    const q = mk();
    let attempts = 0;
    const ran: string[] = [];
    q.enqueue({
      label: "flaky",
      run: async () => {
        attempts++;
        if (attempts === 1) throw new Error("boom");
        ran.push("flaky");
      },
    });
    q.enqueue({ label: "next", run: async () => { ran.push("next"); } });
    await tick();
    expect(q.getState().failed).toEqual({ label: "flaky", error: "boom" });
    expect(ran).toEqual([]);

    q.retry();
    await tick();
    await tick();
    expect(ran).toEqual(["flaky", "next"]);
    expect(q.getState().failed).toBeNull();
  });

  it("discard clears the failed job and everything behind it", async () => {
    const q = mk();
    const ran: string[] = [];
    q.enqueue({ label: "bad", run: async () => { throw new Error("x"); } });
    q.enqueue({ label: "later", run: async () => { ran.push("later"); } });
    await tick();
    q.discard();
    await tick();
    expect(ran).toEqual([]);
    expect(q.getState()).toMatchObject({ pending: 0, failed: null });
  });

  it("notifies subscribers and uses the error formatter", async () => {
    const q = mk(() => "格式化后的错误");
    let calls = 0;
    q.subscribe(() => calls++);
    q.enqueue({ label: "x", run: async () => { throw new Error("raw"); } });
    await tick();
    expect(calls).toBeGreaterThan(0);
    expect(q.getState().failed?.error).toBe("格式化后的错误");
  });

  it("size counts the running job so the last job can be detected", async () => {
    const q = mk();
    const sizes: number[] = [];
    // Like real jobs: check the size after the awaited network call returns.
    const job = () => async () => {
      await tick();
      sizes.push(q.size);
    };
    q.enqueue({ label: "1", run: job() });
    q.enqueue({ label: "2", run: job() });
    await new Promise((r) => setTimeout(r, 20));
    expect(sizes).toEqual([2, 1]);
  });
});

describe("SyncQueue persistence", () => {
  interface Op {
    label: string;
    n: number;
  }
  function memStore(initial: Op[] = []): QueueStore<Op> & { saved: Op[][] } {
    const saved: Op[][] = [];
    let current = initial;
    return {
      saved,
      load: () => current,
      save: (ops) => {
        current = [...ops];
        saved.push([...ops]);
      },
    };
  }

  it("writes the queue to the store as operations are added and finished", async () => {
    const store = memStore();
    const q = new SyncQueue<Op>({ execute: async () => {}, store });
    q.enqueue({ label: "a", n: 1 });
    await tick();
    await tick();
    expect(store.saved[0]).toEqual([{ label: "a", n: 1 }]); // after enqueue
    expect(store.saved[store.saved.length - 1]).toEqual([]); // after success
  });

  it("keeps a failed operation in the store so it survives a restart", async () => {
    const store = memStore();
    const q = new SyncQueue<Op>({
      execute: async () => {
        throw new Error("offline");
      },
      store,
    });
    q.enqueue({ label: "a", n: 1 });
    await tick();
    expect(store.load()).toEqual([{ label: "a", n: 1 }]);
    expect(q.getState().failed?.error).toBe("offline");
  });

  it("resumes operations left by a previous session", async () => {
    const store = memStore([{ label: "left-over", n: 7 }]);
    const done: number[] = [];
    const q = new SyncQueue<Op>({
      execute: async (op) => {
        done.push(op.n);
      },
      store,
    });
    expect(q.size).toBe(1);
    expect(done).toEqual([]); // nothing runs until resume()
    q.resume();
    expect(q.pendingOps()).toEqual([{ label: "left-over", n: 7 }]);
    await tick();
    await tick();
    expect(done).toEqual([7]);
    expect(store.load()).toEqual([]);
  });

  it("discard clears the store too", async () => {
    const store = memStore();
    const q = new SyncQueue<Op>({
      execute: async () => {
        throw new Error("x");
      },
      store,
    });
    q.enqueue({ label: "a", n: 1 });
    await tick();
    q.discard();
    expect(store.load()).toEqual([]);
  });

  it("update() persists progress made inside an operation", async () => {
    const store = memStore();
    const gate = deferred();
    const q = new SyncQueue<Op & { created?: number }>({
      execute: async (op) => {
        op.created = 99;
        q.update();
        await gate.promise;
      },
      store: store as unknown as QueueStore<Op & { created?: number }>,
    });
    q.enqueue({ label: "a", n: 1 });
    await tick();
    expect(store.load()).toEqual([{ label: "a", n: 1, created: 99 }]);
    gate.resolve();
    await tick();
  });
});
