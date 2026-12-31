import { fmt } from "./quickadd";
import type { Todo } from "./todo";

export type DueFilter = "all" | "overdue" | "today" | "week";

/** Local calendar day of a due value (date or ISO datetime). */
export function dueDay(due: string | undefined): string | undefined {
  return due ? due.slice(0, 10) : undefined;
}

export function matchesDue(t: Todo, f: DueFilter, now: Date = new Date()): boolean {
  if (f === "all") return true;
  const day = dueDay(t.due);
  if (!day) return false;
  const today = fmt(now);
  if (f === "overdue") return day < today;
  if (f === "today") return day === today;
  const end = fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  return day >= today && day <= end;
}

/** Counts of open todos per due bucket (done/dropped items are not counted). */
export function dueCounts(todos: Todo[], now: Date = new Date()): Record<Exclude<DueFilter, "all">, number> {
  const open = todos.filter((t) => !t.done && !t.dropped);
  return {
    overdue: open.filter((t) => matchesDue(t, "overdue", now)).length,
    today: open.filter((t) => matchesDue(t, "today", now)).length,
    week: open.filter((t) => matchesDue(t, "week", now)).length,
  };
}

export function isOverdue(t: Todo, now: Date = new Date()): boolean {
  return !t.done && !t.dropped && matchesDue(t, "overdue", now);
}

const p2 = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DDTHH:MM" for `now`: the default start time in the editor. */
export function nowInput(now: Date = new Date()): string {
  return `${fmt(now)}T${p2(now.getHours())}:${p2(now.getMinutes())}`;
}

/** Today 23:59 as "YYYY-MM-DDTHH:MM": the default due time in the editor. */
export function endOfDayInput(now: Date = new Date()): string {
  return `${fmt(now)}T23:59`;
}
