import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import { issueToTodo, sortTodos, visibleTodos } from "./todo";

function gh(over: Partial<GhIssue> = {}): GhIssue {
  return {
    number: 1,
    title: "t",
    body: null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: "2026-12-30T00:00:00Z",
    html_url: "u",
    ...over,
  };
}

describe("issueToTodo", () => {
  it("maps labels into lists, priority, trash and keeps unknown labels", () => {
    const t = issueToTodo(
      gh({ labels: [{ name: "list:work" }, { name: "p1" }, { name: "p3" }, { name: "bug" }, { name: "trash" }] }),
    );
    expect(t.lists).toEqual(["work"]);
    expect(t.priority).toBe(1);
    expect(t.trashed).toBe(true);
    expect(t.otherLabels).toEqual(["bug"]);
  });

  it("distinguishes done from dropped", () => {
    expect(issueToTodo(gh({ state: "closed", state_reason: "completed" })).done).toBe(true);
    const d = issueToTodo(gh({ state: "closed", state_reason: "not_planned" }));
    expect(d.done).toBe(false);
    expect(d.dropped).toBe(true);
  });

  it("reads due from metadata and strips it from the text", () => {
    const t = issueToTodo(gh({ body: "<!--todogh\ndue: 2026-12-31\n-->\n\nnotes" }));
    expect(t.due).toBe("2026-12-31");
    expect(t.text).toBe("notes");
  });

  it("keeps assignees from other people", () => {
    expect(issueToTodo(gh({ assignees: [{ login: "alice" }] })).assignees).toEqual(["alice"]);
  });
});

describe("sort / visibility", () => {
  it("hides trashed items", () => {
    const a = issueToTodo(gh({ number: 1 }));
    const b = issueToTodo(gh({ number: 2, labels: [{ name: "trash" }] }));
    expect(visibleTodos([a, b]).map((t) => t.number)).toEqual([1]);
  });

  it("orders open before done, then priority, then due", () => {
    const done = issueToTodo(gh({ number: 1, state: "closed", state_reason: "completed" }));
    const p2 = issueToTodo(gh({ number: 2, labels: [{ name: "p2" }] }));
    const p0 = issueToTodo(gh({ number: 3, labels: [{ name: "p0" }] }));
    const dueSoon = issueToTodo(gh({ number: 4, body: "<!--todogh\ndue: 2026-12-31\n-->\n" }));
    const dueLate = issueToTodo(gh({ number: 5, body: "<!--todogh\ndue: 2027-06-01\n-->\n" }));
    expect(sortTodos([done, dueLate, p2, dueSoon, p0]).map((t) => t.number)).toEqual([3, 2, 4, 5, 1]);
  });
});

import { isPlaceholder, placeholderTodo, todoToIssue, withPatch, withState } from "./todo";

describe("optimistic helpers", () => {
  const base = () =>
    issueToTodo(
      gh({
        number: 5,
        labels: [{ name: "p1" }, { name: "list:work" }, { name: "bug" }],
        assignees: [{ login: "alice" }],
        body: "<!--todogh\ndue: 2026-12-31\nfoo: bar\nv: 1\n-->\n\nnotes",
      }),
    );

  it("todoToIssue round-trips", () => {
    const t = base();
    expect(issueToTodo(todoToIssue(t))).toEqual(t);
  });

  it("withState closes as completed and reopens", () => {
    const closed = withState(base(), "closed", "completed");
    expect(closed.done).toBe(true);
    expect(closed.assignees).toEqual(["alice"]);
    expect(withState(closed, "open", "reopened").done).toBe(false);
  });

  it("withPatch applies title, labels and body", () => {
    const t = withPatch(base(), { title: "new", labels: ["p0"], body: "<!--todogh\ndue: 2027-01-01\nv: 1\n-->\n\nx" });
    expect(t.title).toBe("new");
    expect(t.priority).toBe(0);
    expect(t.due).toBe("2027-01-01");
    expect(t.text).toBe("x");
  });

  it("placeholders have negative numbers", () => {
    const p = placeholderTodo(-1, "hi", ["list:home"]);
    expect(isPlaceholder(p)).toBe(true);
    expect(p.lists).toEqual(["home"]);
    expect(isPlaceholder(base())).toBe(false);
  });
});

import { mergeServer } from "./todo";

describe("mergeServer", () => {
  const at = (n: number, updated_at: string, over: Partial<GhIssue> = {}) =>
    issueToTodo(gh({ number: n, updated_at, ...over }));

  it("keeps a newer local copy when the server snapshot is stale", () => {
    const local = [at(4, "2026-12-30T08:51:45Z", { state: "closed", state_reason: "completed" })];
    const staleServer = [at(4, "2026-12-30T08:35:38Z")]; // still open, older
    expect(mergeServer(local, staleServer)[0].done).toBe(true);
  });

  it("takes the server copy when it is newer or equal", () => {
    const local = [at(4, "2026-12-30T08:00:00Z")];
    const server = [at(4, "2026-12-30T09:00:00Z", { title: "edited elsewhere" })];
    expect(mergeServer(local, server)[0].title).toBe("edited elsewhere");
    const same = [at(4, "2026-12-30T08:00:00Z", { title: "same-time" })];
    expect(mergeServer(local, same)[0].title).toBe("same-time");
  });

  it("adds new server issues and drops ones the server no longer has", () => {
    const local = [at(1, "2026-12-30T08:00:00Z"), at(2, "2026-12-30T08:00:00Z")];
    const server = [at(2, "2026-12-30T08:00:00Z"), at(3, "2026-12-30T08:00:00Z")];
    expect(mergeServer(local, server).map((t) => t.number)).toEqual([2, 3]);
  });

  it("keeps unsynced placeholders", () => {
    const local = [placeholderTodo(-5, "pending")];
    expect(mergeServer(local, [at(1, "2026-12-30T08:00:00Z")]).map((t) => t.number)).toEqual([-5, 1]);
  });
});

describe("mergeServer: stale list snapshots", () => {
  const at = (n: number, updated_at: string) => issueToTodo(gh({ number: n, updated_at }));

  it("keeps a just-created issue that the stale list does not return yet", () => {
    const local = [at(5, "2026-12-30T09:01:10Z"), at(1, "2026-12-30T08:00:00Z")];
    const staleServer = [at(1, "2026-12-30T08:00:00Z"), at(2, "2026-12-30T08:35:38Z")];
    const numbers = mergeServer(local, staleServer).map((t) => t.number);
    expect(numbers).toContain(5);
    expect(numbers).toContain(2);
  });

  it("drops a local issue once the server snapshot is newer than it", () => {
    const local = [at(5, "2026-12-30T09:00:00Z")];
    const fresh = [at(1, "2026-12-30T09:30:00Z")]; // newer activity, but no #5
    expect(mergeServer(local, fresh).map((t) => t.number)).toEqual([1]);
  });
});
