import { getLang, t } from "../i18n";
import { dueDay } from "./due";
import { fmt } from "./quickadd";
import { compareAuto, type Todo } from "./todo";

export type CalMode = "day" | "week" | "month" | "year";

// Indexed by Date#getDay(). The Chinese text is the i18n key.
const WEEKDAY_KEYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const MONTH_KEYS = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];

/** Local date from a `YYYY-MM-DD` string (never `new Date("YYYY-MM-DD")`, which is UTC). */
export function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Adds months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(d: Date, n: number): Date {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
}

/** Monday of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const dow = d.getDay() || 7; // Mon=1 .. Sun=7
  return addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), 1 - dow);
}

export function weekDays(d: Date): Date[] {
  const start = startOfWeek(d);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Weeks (Monday first) covering the month of `d`; 4 to 6 rows of 7 days. */
export function monthGrid(d: Date): Date[][] {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const rows: Date[][] = [];
  for (let start = startOfWeek(first); start <= last; start = addDays(start, 7)) {
    rows.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return rows;
}

/** Moves the cursor by one unit of the current view. */
export function shift(d: Date, mode: CalMode, delta: number): Date {
  switch (mode) {
    case "day":
      return addDays(d, delta);
    case "week":
      return addDays(d, delta * 7);
    case "month":
      return addMonths(d, delta);
    case "year":
      return addMonths(d, delta * 12);
  }
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function weekdayName(d: Date): string {
  return t(WEEKDAY_KEYS[d.getDay()]);
}

/** Column heads of a Monday-first week: "一".."日" in Chinese, "Mon".."Sun" (or "M".."S" if compact). */
export function weekHead(compact = false): string[] {
  return [1, 2, 3, 4, 5, 6, 0].map((i) => {
    const w = t(WEEKDAY_KEYS[i]);
    return getLang() === "zh" ? w.slice(1) : compact ? w.slice(0, 1) : w;
  });
}

/** Month name for `m` = 0..11 ("一月" / "January"). */
export function monthName(m: number): string {
  return t(MONTH_KEYS[m]);
}

/** Heading for the current view. */
export function calTitle(d: Date, mode: CalMode): string {
  switch (mode) {
    case "day":
      return t("{y}年{m}月{d}日 {wd}", {
        y: d.getFullYear(),
        m: d.getMonth() + 1,
        d: d.getDate(),
        wd: weekdayName(d),
        mon: monthName(d.getMonth()).slice(0, 3),
      });
    case "week": // the week strip shows the days; the heading names the month of the selected day
    case "month":
      return t("{y}年{m}月", { y: d.getFullYear(), m: d.getMonth() + 1, mon: monthName(d.getMonth()) });
    case "year":
      return t("{y}年", { y: d.getFullYear() });
  }
}

/** Todos that have a due date, grouped by local day (`YYYY-MM-DD`), each day in automatic order. */
export function groupByDay(todos: Todo[]): Map<string, Todo[]> {
  const map = new Map<string, Todo[]>();
  for (const t of todos) {
    if (t.trashed) continue;
    const day = dueDay(t.due);
    if (!day) continue;
    const list = map.get(day) ?? [];
    list.push(t);
    map.set(day, list);
  }
  for (const list of map.values()) list.sort(compareAuto);
  return map;
}

/** Open (not finished) todos due on `day`. */
export function openCount(byDay: Map<string, Todo[]>, day: string): number {
  return (byDay.get(day) ?? []).filter((t) => !t.done && !t.dropped).length;
}

/** Open todos per month for the year of `d` (index 0 = January). */
export function monthCounts(byDay: Map<string, Todo[]>, year: number): number[] {
  const counts = Array<number>(12).fill(0);
  for (const [day, list] of byDay) {
    const d = parseDay(day);
    if (d.getFullYear() !== year) continue;
    counts[d.getMonth()] += list.filter((t) => !t.done && !t.dropped).length;
  }
  return counts;
}

export { fmt as dayKey };
