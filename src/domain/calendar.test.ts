import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import {
  addMonths,
  calTitle,
  dayKey,
  groupByDay,
  monthCounts,
  monthGrid,
  openCount,
  parseDay,
  sameDay,
  shift,
  startOfWeek,
  weekDays,
} from "./calendar";
import { issueToTodo } from "./todo";

// Wednesday, 2026-12-30 (local).
const D = new Date(2026, 11, 30);
const key = (d: Date) => dayKey(d);

function todo(n: number, due?: string, over: Partial<GhIssue> = {}) {
  return issueToTodo({
    number: n,
    title: `t${n}`,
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

describe("date helpers", () => {
  it("parseDay builds a local date", () => {
    const d = parseDay("2026-12-30");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 30]);
  });

  it("weeks start on Monday", () => {
    expect(key(startOfWeek(D))).toBe("2026-12-28");
    expect(key(startOfWeek(new Date(2027, 0, 3)))).toBe("2026-12-28"); // Sunday belongs to the week before
    expect(key(startOfWeek(new Date(2026, 11, 28)))).toBe("2026-12-28"); // Monday is its own start
    expect(weekDays(D).map(key)).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
  });

  it("addMonths clamps the day of month", () => {
    expect(key(addMonths(new Date(2027, 0, 31), 1))).toBe("2027-02-28");
    expect(key(addMonths(new Date(2028, 0, 31), 1))).toBe("2028-02-29");
    expect(key(addMonths(new Date(2026, 11, 15), 1))).toBe("2027-01-15");
    expect(key(addMonths(new Date(2026, 0, 15), -1))).toBe("2025-12-15");
  });

  it("shift moves by one unit of the view", () => {
    expect(key(shift(D, "day", 1))).toBe("2026-12-31");
    expect(key(shift(D, "week", -1))).toBe("2026-12-23");
    expect(key(shift(D, "month", 1))).toBe("2027-01-30");
    expect(key(shift(new Date(2028, 1, 29), "year", 1))).toBe("2029-02-28");
  });

  it("sameDay ignores the time of day", () => {
    expect(sameDay(new Date(2026, 11, 30, 1), new Date(2026, 11, 30, 23))).toBe(true);
    expect(sameDay(D, new Date(2026, 11, 31))).toBe(false);
  });
});

describe("monthGrid", () => {
  it("covers December 2026 with Monday-first weeks", () => {
    const grid = monthGrid(D);
    expect(grid).toHaveLength(5);
    expect(grid.every((row) => row.length === 7)).toBe(true);
    expect(key(grid[0][0])).toBe("2026-11-30"); // Dec 1 2026 is a Tuesday
    expect(key(grid[4][6])).toBe("2027-01-03");
  });

  it("uses 6 rows when the month needs them", () => {
    // 2026-08: Aug 1 is a Saturday and Aug 31 a Monday -> 6 weeks.
    expect(monthGrid(new Date(2026, 7, 10))).toHaveLength(6);
  });

  it("uses 4 rows for a Monday-start 28-day February", () => {
    // 2027-02: Feb 1 is a Monday, 28 days.
    expect(monthGrid(new Date(2027, 1, 10))).toHaveLength(4);
  });
});

describe("titles", () => {
  it("formats each view", () => {
    expect(calTitle(D, "day")).toBe("2026年12月30日 周三");
    // The week strip shows the days itself, so the heading is the month of the selected day.
    expect(calTitle(D, "week")).toBe("2026年12月");
    expect(calTitle(new Date(2027, 0, 1), "week")).toBe("2027年1月");
    expect(calTitle(D, "month")).toBe("2026年12月");
    expect(calTitle(D, "year")).toBe("2026年");
  });
});

describe("grouping todos by due day", () => {
  const todos = [
    todo(1, "2026-12-30"),
    todo(2, "2026-12-30T15:00:00+08:00"),
    todo(3, "2026-12-31"),
    todo(4), // no due date
    todo(5, "2026-12-30", { labels: [{ name: "trash" }], state: "closed", state_reason: "not_planned" }),
    todo(6, "2027-01-02"),
    todo(7, "2026-12-30", { state: "closed", state_reason: "completed" }),
  ];

  it("groups by the local day of the due date and skips todos without one or trashed", () => {
    const g = groupByDay(todos);
    expect([...g.keys()].sort()).toEqual(["2026-12-30", "2026-12-31", "2027-01-02"]);
    expect(g.get("2026-12-30")!.map((t) => t.number).sort()).toEqual([1, 2, 7]);
  });

  it("orders each day automatically (open first)", () => {
    const g = groupByDay(todos);
    expect(g.get("2026-12-30")![g.get("2026-12-30")!.length - 1].number).toBe(7);
  });

  it("counts only open todos", () => {
    const g = groupByDay(todos);
    expect(openCount(g, "2026-12-30")).toBe(2);
    expect(openCount(g, "2030-01-01")).toBe(0);
  });

  it("counts open todos per month of a year", () => {
    const counts = monthCounts(groupByDay(todos), 2026);
    expect(counts[11]).toBe(3); // 1, 2 (Dec 30) and 3 (Dec 31)
    expect(counts.reduce((a, b) => a + b, 0)).toBe(3);
    expect(monthCounts(groupByDay(todos), 2027)[0]).toBe(1);
  });
});
