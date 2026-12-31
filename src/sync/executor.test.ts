import { describe, expect, it, vi } from "vitest";
import type { GhIssue } from "../github/client";
import { outboxStore } from "../storage/outbox";
import { executeOp, type ExecDeps } from "./executor";
import { placeholdersFromOps, type Op } from "./ops";

const repo = { owner: "me", name: "todos" };

function issue(n: number, over: Partial<GhIssue> = {}): GhIssue {
  return {
    id: 1000 + n,
    number: n,
    title: `t${n}`,
    body: null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: "2026-12-30T00:00:00Z",
    html_url: "",
    ...over,
  };
}

function deps(over: Partial<ExecDeps> = {}) {
  const client = {
    createIssue: vi.fn(async () => issue(10)),
    updateIssue: vi.fn(async () => issue(3, { state: "closed" })),
    linkSubIssue: vi.fn(async () => {}),
  };
  const d = {
    client,
    repo,
    checkpoint: vi.fn(),
    onCreated: vi.fn(),
    onUpdated: vi.fn(),
    queueSize: () => 1,
    ...over,
  } as ExecDeps & { client: typeof client; checkpoint: ReturnType<typeof vi.fn>; onCreated: ReturnType<typeof vi.fn>; onUpdated: ReturnType<typeof vi.fn> };
  return d;
}

describe("executeOp", () => {
  it("create: creates the issue and reports it for the placeholder", async () => {
    const d = deps();
    await executeOp({ id: "1", label: "x", kind: "create", temp: -5, title: "hi", labels: ["p1"], body: "b" }, d);
    expect(d.client.createIssue).toHaveBeenCalledWith(repo, { title: "hi", body: "b", labels: ["p1"] });
    expect(d.onCreated).toHaveBeenCalledWith(-5, expect.objectContaining({ number: 10 }));
  });

  it("create: omits empty labels", async () => {
    const d = deps();
    await executeOp({ id: "1", label: "x", kind: "create", temp: -5, title: "hi", labels: [] }, d);
    expect(d.client.createIssue).toHaveBeenCalledWith(repo, { title: "hi", body: undefined, labels: undefined });
  });

  it("update: sends the patch and marks the response as last only when nothing is queued behind", async () => {
    const d1 = deps({ queueSize: () => 1 });
    await executeOp({ id: "1", label: "x", kind: "update", number: 3, patch: { state: "closed" } }, d1);
    expect(d1.client.updateIssue).toHaveBeenCalledWith(repo, 3, { state: "closed" });
    expect(d1.onUpdated).toHaveBeenCalledWith(expect.objectContaining({ number: 3 }), true);

    const d2 = deps({ queueSize: () => 3 });
    await executeOp({ id: "1", label: "x", kind: "update", number: 3, patch: {} }, d2);
    expect(d2.onUpdated).toHaveBeenCalledWith(expect.anything(), false);
  });

  it("update: propagates failures so the queue can pause", async () => {
    const d = deps();
    d.client.updateIssue.mockRejectedValueOnce(new Error("offline"));
    await expect(executeOp({ id: "1", label: "x", kind: "update", number: 3, patch: {} }, d)).rejects.toThrow("offline");
    expect(d.onUpdated).not.toHaveBeenCalled();
  });

  it("subtask: creates, checkpoints, links, then reports with the parent url", async () => {
    const d = deps();
    const op: Op = { id: "1", label: "x", kind: "subtask", temp: -7, parentNumber: 1, title: "child" };
    await executeOp(op, d);
    expect(d.client.createIssue).toHaveBeenCalledTimes(1);
    expect(d.checkpoint).toHaveBeenCalledTimes(1);
    expect(d.client.linkSubIssue).toHaveBeenCalledWith(repo, 1, 1010);
    expect(d.onCreated).toHaveBeenCalledWith(
      -7,
      expect.objectContaining({ number: 10, parent_issue_url: "https://api.github.com/repos/me/todos/issues/1" }),
    );
    expect(op.kind === "subtask" && op.created?.number).toBe(10);
  });

  it("subtask: a failed link is retried WITHOUT creating a duplicate issue", async () => {
    const d = deps();
    d.client.linkSubIssue.mockRejectedValueOnce(new Error("rate limited"));
    const op: Op = { id: "1", label: "x", kind: "subtask", temp: -7, parentNumber: 1, title: "child" };

    await expect(executeOp(op, d)).rejects.toThrow("rate limited");
    await executeOp(op, d); // retry with the same (mutated) operation

    expect(d.client.createIssue).toHaveBeenCalledTimes(1);
    expect(d.client.linkSubIssue).toHaveBeenCalledTimes(2);
    expect(d.onCreated).toHaveBeenCalledTimes(1);
  });

  it("subtask: resumes after a restart using the persisted `created` issue", async () => {
    const d = deps();
    const op: Op = { id: "1", label: "x", kind: "subtask", temp: -7, parentNumber: 1, title: "child", created: issue(42) };
    await executeOp(op, d);
    expect(d.client.createIssue).not.toHaveBeenCalled();
    expect(d.client.linkSubIssue).toHaveBeenCalledWith(repo, 1, 1042);
  });

  it("subtask: refuses to link an issue that came back without an id", async () => {
    const d = deps();
    d.client.createIssue.mockResolvedValueOnce({ ...issue(10), id: undefined });
    const op: Op = { id: "1", label: "x", kind: "subtask", temp: -7, parentNumber: 1, title: "child" };
    await expect(executeOp(op, d)).rejects.toThrow(/id/);
    expect(d.client.linkSubIssue).not.toHaveBeenCalled();
  });
});

describe("placeholdersFromOps", () => {
  it("rebuilds placeholders for pending creates and subtasks only", () => {
    const ops: Op[] = [
      { id: "1", label: "a", kind: "create", temp: -1, title: "new", labels: ["list:work", "p1"], body: "<!--todogh\ndue: 2027-01-05\n-->\n" },
      { id: "2", label: "b", kind: "update", number: 3, patch: {} },
      { id: "3", label: "c", kind: "subtask", temp: -2, parentNumber: 9, title: "kid" },
    ];
    const ph = placeholdersFromOps(ops, repo);
    expect(ph.map((t) => t.number)).toEqual([-1, -2]);
    expect(ph[0]).toMatchObject({ title: "new", priority: 1, lists: ["work"], due: "2027-01-05" });
    expect(ph[1].parent).toEqual({ owner: "me", name: "todos", number: 9 });
  });
});

describe("outboxStore", () => {
  function fakeStorage(initial: Record<string, string> = {}) {
    const m = new Map(Object.entries(initial));
    return {
      m,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  }
  const op: Op = { id: "1", label: "a", kind: "update", number: 3, patch: { title: "x" } };

  it("round-trips operations, per repository", () => {
    const s = fakeStorage();
    outboxStore(repo, s).save([op]);
    expect(outboxStore(repo, s).load()).toEqual([op]);
    expect(outboxStore({ owner: "me", name: "other" }, s).load()).toEqual([]);
  });

  it("removes the entry when the queue is empty", () => {
    const s = fakeStorage();
    const store = outboxStore(repo, s);
    store.save([op]);
    store.save([]);
    expect(s.m.size).toBe(0);
  });

  it("drops corrupt or foreign data instead of crashing", () => {
    const key = "todogh.outbox.me/todos";
    expect(outboxStore(repo, fakeStorage({ [key]: "not json" })).load()).toEqual([]);
    expect(outboxStore(repo, fakeStorage({ [key]: '{"a":1}' })).load()).toEqual([]);
    expect(outboxStore(repo, fakeStorage({ [key]: JSON.stringify([op, { kind: "weird" }, 5, null]) })).load()).toEqual([op]);
  });

  it("survives a storage that throws", () => {
    const bad = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {},
    };
    const store = outboxStore(repo, bad);
    expect(store.load()).toEqual([]);
    expect(() => store.save([op])).not.toThrow();
  });
});

describe("create with closeAfter (housekeeping issues)", () => {
  const op = (): Op => ({
    id: "1", label: "x", kind: "create", temp: -3, title: "idx", labels: ["todogh:index"], closeAfter: true,
  });

  it("creates then closes, reporting the closed issue", async () => {
    const d = deps();
    d.client.updateIssue.mockResolvedValueOnce(issue(10, { state: "closed" }));
    await executeOp(op(), d);
    expect(d.client.createIssue).toHaveBeenCalledTimes(1);
    expect(d.client.updateIssue).toHaveBeenCalledWith(repo, 10, { state: "closed", state_reason: "completed" });
    expect(d.onCreated).toHaveBeenCalledWith(-3, expect.objectContaining({ number: 10, state: "closed" }));
  });

  it("a failed close is retried WITHOUT creating a second issue", async () => {
    const d = deps();
    d.client.updateIssue.mockRejectedValueOnce(new Error("rate limited"));
    d.client.updateIssue.mockResolvedValueOnce(issue(10, { state: "closed" }));
    const o = op();
    await expect(executeOp(o, d)).rejects.toThrow("rate limited");
    await executeOp(o, d);
    expect(d.client.createIssue).toHaveBeenCalledTimes(1);
    expect(d.client.updateIssue).toHaveBeenCalledTimes(2);
    expect(d.onCreated).toHaveBeenCalledTimes(1);
  });

  it("a plain create does not touch the issue afterwards", async () => {
    const d = deps();
    await executeOp({ id: "1", label: "x", kind: "create", temp: -1, title: "t" }, d);
    expect(d.client.updateIssue).not.toHaveBeenCalled();
  });
});
