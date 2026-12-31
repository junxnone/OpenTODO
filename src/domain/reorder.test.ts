import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import { findIndexTodo, indexBody, INDEX_LABEL, orderIdsOf } from "./orderIndex";
import { moveInOrder, sortManual } from "./reorder";
import { issueToTodo, isIndexTodo, placeholderTodo, visibleTodos } from "./todo";

function t(n: number, over: Partial<GhIssue> = {}) {
  return issueToTodo({
    number: n,
    title: `t${n}`,
    body: null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: `2026-12-30T00:00:${String(n).padStart(2, "0")}Z`,
    html_url: "",
    ...over,
  });
}

const nums = (l: ReturnType<typeof t>[]) => l.map((x) => x.number);

describe("sortManual", () => {
  it("lists unlisted todos first (automatic order), then listed ones in list order, finished last", () => {
    const todos = [t(1), t(2), t(3), t(4, { state: "closed", state_reason: "completed" }), t(5)];
    // 5 and 3 are unlisted: newest first (5 has the later updated_at); listed: 2 then 1.
    expect(nums(sortManual(todos, [2, 1, 4]))).toEqual([5, 3, 2, 1, 4]);
  });

  it("ignores numbers in the list that no longer exist", () => {
    expect(nums(sortManual([t(1), t(2)], [99, 2, 1]))).toEqual([2, 1]);
  });

  it("with an empty list it is just the automatic order", () => {
    const todos = [t(1, { labels: [{ name: "p3" }] }), t(2, { labels: [{ name: "p0" }] })];
    expect(nums(sortManual(todos, []))).toEqual([2, 1]);
  });
});

describe("moveInOrder", () => {
  const full = [1, 2, 3, 4, 5];

  it("moves an item up to a position", () => {
    expect(moveInOrder(full, full, 4, 1)).toEqual([1, 4, 2, 3, 5]);
  });

  it("moves an item to the top and to the bottom", () => {
    expect(moveInOrder(full, full, 3, 0)).toEqual([3, 1, 2, 4, 5]);
    expect(moveInOrder(full, full, 1, 4)).toEqual([2, 3, 4, 5, 1]);
  });

  it("is a no-op when dropped where it already is", () => {
    expect(moveInOrder(full, full, 3, 2)).toEqual(full);
  });

  it("keeps items hidden by a filter where they were", () => {
    // 2 and 4 are hidden. Shown: 1, 3, 5. Drag 5 to the top of the shown list.
    expect(moveInOrder(full, [1, 3, 5], 5, 0)).toEqual([5, 1, 2, 3, 4]);
    // Drag 1 to the bottom of the shown list: goes right after 5.
    expect(moveInOrder(full, [1, 3, 5], 1, 2)).toEqual([2, 3, 4, 5, 1]);
    // Drag 5 between 1 and 3: goes just before 3, hidden 2 stays between 1 and 3's old neighbours.
    expect(moveInOrder(full, [1, 3, 5], 5, 1)).toEqual([1, 2, 5, 3, 4]);
  });

  it("adds shown items that were not in the stored list yet", () => {
    // Stored order only knows 1 and 2; 3 is new and shown on top.
    expect(moveInOrder([1, 2], [3, 1, 2], 2, 0)).toEqual([2, 3, 1]);
  });

  it("clamps an out-of-range target and survives a single item", () => {
    expect(moveInOrder(full, full, 1, 99)).toEqual([2, 3, 4, 5, 1]);
    expect(moveInOrder([7], [7], 7, 0)).toEqual([7]);
  });

  it("always yields every item exactly once, and the moved item lands where asked (200 random drags)", () => {
    let order = [1, 2, 3, 4, 5, 6];
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) {
      // A random filter: show about 2/3 of the items.
      const shown = order.filter(() => rnd() < 0.67);
      if (shown.length === 0) continue;
      const moved = shown[Math.floor(rnd() * shown.length)];
      const target = Math.floor(rnd() * shown.length);
      const next = moveInOrder(order, shown, moved, target);

      expect([...next].sort((a, b) => a - b)).toEqual([...order].sort((a, b) => a - b));
      // Within the shown items the result is exactly the requested arrangement.
      const expectedShown = shown.filter((n) => n !== moved);
      expectedShown.splice(target, 0, moved);
      expect(next.filter((n) => shown.includes(n))).toEqual(expectedShown);
      // Hidden items keep their relative order.
      const hidden = order.filter((n) => !shown.includes(n));
      expect(next.filter((n) => hidden.includes(n))).toEqual(hidden);
      order = next;
    }
  });
});

describe("index issue", () => {
  it("round-trips the order through the body", () => {
    const issue = t(9, { labels: [{ name: INDEX_LABEL }], body: indexBody([3, 1, 2]) });
    expect(orderIdsOf(issue)).toEqual([3, 1, 2]);
  });

  it("an empty order produces a body with no ids", () => {
    const issue = t(9, { labels: [{ name: INDEX_LABEL }], body: indexBody([]) });
    expect(orderIdsOf(issue)).toEqual([]);
  });

  it("ignores garbage, duplicates and non-positive entries", () => {
    const issue = t(9, { labels: [{ name: INDEX_LABEL }], body: "<!--todogh\nids: 3, x, 3, -1, 0, 2.5, 7\n-->\n" });
    expect(orderIdsOf(issue)).toEqual([3, 7]);
  });

  it("is hidden from the todo views", () => {
    const index = t(9, { labels: [{ name: INDEX_LABEL }] });
    expect(isIndexTodo(index)).toBe(true);
    expect(nums(visibleTodos([t(1), index, t(2)]))).toEqual([1, 2]);
  });

  it("picks the lowest-numbered real index if two devices both created one", () => {
    const a = t(12, { labels: [{ name: INDEX_LABEL }] });
    const b = t(9, { labels: [{ name: INDEX_LABEL }] });
    const pending = placeholderTodo(-5, "idx", [INDEX_LABEL]);
    expect(findIndexTodo([a, t(1), b, pending])?.number).toBe(9);
    expect(findIndexTodo([pending, a])?.number).toBe(12); // a real one beats a placeholder
    expect(findIndexTodo([pending])?.number).toBe(-5);
    expect(findIndexTodo([t(1)])).toBeUndefined();
  });
});
