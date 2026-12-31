import { describe, expect, it } from "vitest";
import type { GhIssue } from "../github/client";
import { parseBody, serializeBody } from "./metadata";
import {
  defaultRemindFor,
  diffReminders,
  inputToRemind,
  planReminders,
  reminderId,
  remindLabel,
  remindToInput,
  toLocalIso,
} from "./reminders";
import { issueToTodo, placeholderTodo } from "./todo";

const NOW = new Date(2026, 11, 30, 10, 0, 0); // 2026-12-30 10:00 local

function todo(n: number, remind?: string, over: Partial<GhIssue> = {}, due?: string) {
  const meta = [due && `due: ${due}`, remind && `remind: ${remind}`].filter(Boolean).join("\n");
  return issueToTodo({
    number: n,
    title: `t${n}`,
    body: meta ? `<!--todogh\n${meta}\n-->\n` : null,
    state: "open",
    state_reason: null,
    labels: [],
    assignees: [],
    updated_at: "2026-12-30T00:00:00Z",
    html_url: "",
    ...over,
  });
}

describe("remind metadata", () => {
  it("round-trips through the body", () => {
    const body = serializeBody({ due: "2026-12-31", remind: "2026-12-31T09:00:00+08:00" }, "notes");
    const parsed = parseBody(body);
    expect(parsed.meta.remind).toBe("2026-12-31T09:00:00+08:00");
    expect(parsed.meta.due).toBe("2026-12-31");
    expect(parsed.text).toBe("notes");
  });

  it("rejects a reminder without a time of day or with garbage", () => {
    expect(parseBody("<!--todogh\nremind: 2026-12-31\n-->\n").meta.remind).toBeUndefined();
    expect(parseBody("<!--todogh\nremind: tomorrow\n-->\n").meta.remind).toBeUndefined();
    expect(parseBody("<!--todogh\nremind: 2026-13-45T09:00\n-->\n").meta.remind).toBeUndefined();
  });

  it("accepts a local time without an offset", () => {
    expect(parseBody("<!--todogh\nremind: 2026-12-31T09:00\n-->\n").meta.remind).toBe("2026-12-31T09:00");
  });
});

describe("time conversion", () => {
  it("toLocalIso keeps the wall-clock time and adds the offset", () => {
    const iso = toLocalIso(new Date(2026, 11, 31, 9, 5));
    expect(iso).toMatch(/^2026-12-31T09:05:00[+-]\d{2}:\d{2}$/);
    expect(new Date(iso).getTime()).toBe(new Date(2026, 11, 31, 9, 5).getTime());
  });

  it("input <-> stored value round-trips in local time", () => {
    const stored = inputToRemind("2026-12-31T09:30")!;
    expect(remindToInput(stored)).toBe("2026-12-31T09:30");
  });

  it("empty and invalid values", () => {
    expect(inputToRemind("")).toBeUndefined();
    expect(remindToInput(undefined)).toBe("");
    expect(remindToInput("garbage")).toBe("");
  });

  it("defaults to 09:00 on the due day and labels compactly", () => {
    expect(defaultRemindFor("2027-01-05")).toBe("2027-01-05T09:00");
    expect(defaultRemindFor("2027-01-05T15:00:00+08:00")).toBe("2027-01-05T09:00");
    expect(remindLabel(new Date(2026, 11, 31, 9, 5).toISOString())).toBe("12/31 09:05");
  });
});

describe("planReminders", () => {
  it("keeps only open, existing todos whose reminder is in the future, soonest first", () => {
    const todos = [
      todo(1, "2026-12-31T09:00"),
      todo(2, "2026-12-30T09:00"), // already past
      todo(3, "2026-12-30T12:00"),
      todo(4), // none
      todo(5, "2026-12-31T09:00", { state: "closed", state_reason: "completed" }),
      todo(6, "2026-12-31T09:00", { labels: [{ name: "trash" }] }),
      placeholderTodo(-1, "new"),
    ];
    const plan = planReminders(todos, NOW);
    expect(plan.map((p) => p.number)).toEqual([3, 1]);
    expect(plan[0]).toMatchObject({ id: 3, title: "t3", body: "待办提醒 · #3" });
  });

  it("mentions the due date in the body", () => {
    const plan = planReminders([todo(1, "2026-12-31T09:00", {}, "2027-01-01")], NOW);
    expect(plan[0].body).toBe("截止 2027-01-01 · #1");
  });

  it("limits to the soonest N", () => {
    const todos = [1, 2, 3, 4].map((n) => todo(n, `2027-01-0${n}T09:00`));
    expect(planReminders(todos, NOW, 2).map((p) => p.number)).toEqual([1, 2]);
  });

  it("derives a stable positive id", () => {
    expect(reminderId(7)).toBe(7);
    expect(reminderId(2 ** 31 + 5)).toBe(5);
  });
});

describe("diffReminders", () => {
  const plan = () => planReminders([todo(1, "2026-12-31T09:00"), todo(2, "2027-01-01T09:00")], NOW);

  it("schedules everything on a fresh install", () => {
    const d = diffReminders(plan(), {}, new Set(), NOW);
    expect(d.toSchedule.map((p) => p.id)).toEqual([1, 2]);
    expect(d.toCancel).toEqual([]);
  });

  it("does nothing when what we scheduled is still pending with the same time", () => {
    const p = plan();
    const scheduled = Object.fromEntries(p.map((x) => [String(x.id), x.at.toISOString()]));
    const d = diffReminders(p, scheduled, new Set(p.map((x) => x.id)), NOW);
    expect(d.toSchedule).toEqual([]);
    expect(d.toCancel).toEqual([]);
  });

  it("reschedules when the time changed or the OS dropped it", () => {
    const p = plan();
    const scheduled = { "1": "2026-12-31T00:00:00.000Z", "2": p[1].at.toISOString() };
    const d = diffReminders(p, scheduled, new Set([1]), NOW); // #2 no longer pending
    expect(d.toSchedule.map((x) => x.id).sort()).toEqual([1, 2]);
  });

  it("cancels reminders that are no longer wanted (done, deleted, cleared)", () => {
    const p = planReminders([todo(1, "2026-12-31T09:00")], NOW);
    const d = diffReminders(p, { "1": p[0].at.toISOString(), "9": "2027-01-01T00:00:00.000Z" }, new Set([1, 9, 12]), NOW);
    expect(d.toCancel.sort((a, b) => a - b)).toEqual([9, 12]);
  });
});

describe("grace period: never cancel a reminder that is about to fire or just fired", () => {
  const justPast = () => planReminders([todo(1, "2026-12-30T09:59:58")], NOW); // 2 s before NOW
  const wellPast = () => planReminders([todo(1, "2026-12-30T09:40:00")], NOW); // 20 min before NOW

  it("keeps a reminder whose time passed a moment ago in the plan", () => {
    expect(justPast().map((p) => p.number)).toEqual([1]);
    expect(wellPast()).toEqual([]); // beyond the grace period: forgotten
  });

  it("does not cancel an alarm that is due in the last second", () => {
    const soon = planReminders([todo(1, "2026-12-30T10:00:00.500")], NOW);
    const d = diffReminders(soon, { "1": soon[0].at.toISOString() }, new Set([1]), NOW);
    expect(d.toCancel).toEqual([]);
    expect(d.toSchedule).toEqual([]); // already pending: leave it alone
  });

  it("does not cancel or reschedule an alarm just after its time (delivery window)", () => {
    const p = justPast();
    const d = diffReminders(p, { "1": p[0].at.toISOString() }, new Set([1]), NOW);
    expect(d.toCancel).toEqual([]);
    expect(d.toSchedule).toEqual([]);
  });

  it("never reschedules a reminder whose time has passed (it would fire twice)", () => {
    const p = justPast();
    // The OS no longer has it pending (it fired) and we remember scheduling it.
    const d = diffReminders(p, { "1": p[0].at.toISOString() }, new Set(), NOW);
    expect(d.toSchedule).toEqual([]);
    expect(d.toCancel).toEqual([]);
  });

  it("leaves an already-fired reminder's notification alone once the todo is forgotten", () => {
    // Fired, no longer planned (past the grace period), not pending: nothing to cancel.
    const d = diffReminders([], { "1": "2026-12-30T00:00:00.000Z" }, new Set(), NOW);
    expect(d.toCancel).toEqual([]);
  });

  it("still cancels a future reminder that was cleared, and a pending one whose todo was completed", () => {
    const future = "2026-12-30T11:00:00.000Z";
    expect(diffReminders([], { "1": future }, new Set(), NOW).toCancel).toEqual([1]);
    expect(diffReminders([], {}, new Set([2]), NOW).toCancel).toEqual([2]);
  });
});
