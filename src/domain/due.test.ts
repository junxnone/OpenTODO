import { describe, expect, it } from "vitest";
import { dueCounts, dueDay, isOverdue, matchesDue } from "./due";
import type { GhIssue } from "../github/client";
import { issueToTodo } from "./todo";

const NOW = new Date(2026, 11, 30, 23, 59, 0); // 2026-12-30, late evening

function todo(due?: string, over: Partial<GhIssue> = {}) {
  return issueToTodo({
    number: 1,
    title: "t",
    body: due ? `<!--todogh\ndue: ${due}\n-->\n` : null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: "2026-12-30T00:00:00Z",
    html_url: "",
    ...over,
  });
}

describe("due filters", () => {
  it("dueDay strips the time part", () => {
    expect(dueDay("2026-12-31T15:00:00+08:00")).toBe("2026-12-31");
    expect(dueDay(undefined)).toBeUndefined();
  });

  it("buckets by local calendar day", () => {
    expect(matchesDue(todo("2026-12-29"), "overdue", NOW)).toBe(true);
    expect(matchesDue(todo("2026-12-30"), "overdue", NOW)).toBe(false);
    expect(matchesDue(todo("2026-12-30"), "today", NOW)).toBe(true);
    expect(matchesDue(todo("2026-12-30T08:00:00+08:00"), "today", NOW)).toBe(true);
    expect(matchesDue(todo("2027-01-06"), "week", NOW)).toBe(true);
    expect(matchesDue(todo("2027-01-07"), "week", NOW)).toBe(false);
    expect(matchesDue(todo("2026-12-29"), "week", NOW)).toBe(false);
  });

  it("todos without a due date only match 'all'", () => {
    const t = todo();
    expect(matchesDue(t, "all", NOW)).toBe(true);
    expect(matchesDue(t, "today", NOW)).toBe(false);
    expect(matchesDue(t, "overdue", NOW)).toBe(false);
  });

  it("counts only open todos", () => {
    const todos = [
      todo("2026-12-29"),
      todo("2026-12-29", { state: "closed", state_reason: "completed" }),
      todo("2026-12-30"),
      todo("2027-01-02"),
      todo(),
    ];
    expect(dueCounts(todos, NOW)).toEqual({ overdue: 1, today: 1, week: 2 });
  });

  it("isOverdue ignores finished todos", () => {
    expect(isOverdue(todo("2026-12-29"), NOW)).toBe(true);
    expect(isOverdue(todo("2026-12-29", { state: "closed", state_reason: "completed" }), NOW)).toBe(false);
  });
});

import { endOfDayInput, nowInput } from "./due";

describe("editor defaults", () => {
  it("start defaults to now, due to today 23:59", () => {
    const d = new Date(2026, 11, 31, 14, 5, 30);
    expect(nowInput(d)).toBe("2026-12-31T14:05");
    expect(endOfDayInput(d)).toBe("2026-12-31T23:59");
  });
});
