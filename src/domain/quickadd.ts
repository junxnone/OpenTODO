/**
 * Quick-add parsing: "写报告 明天 !p1 #work" -> title / due / priority / list.
 *
 * Recognised tokens (whitespace separated, whole-token matches only, so a title
 * like "周一例会" is never mistaken for a date):
 *   - dates:  今天 明天 后天 大后天 | 周X 星期X 礼拜X | 下周X | M月D日 M月D号 |
 *             D号 D日 | YYYY-MM-DD | M/D
 *             English (case-insensitive): today tomorrow tmr | mon monday … sun sunday |
 *             next-mon next-monday … (the weekday of next week)
 *   - priority: !p0..!p3 or !0..!3
 *   - list:   #name
 * The first date token wins; unrecognised tokens stay in the title.
 */

export interface QuickAdd {
  title: string;
  /** Local date, YYYY-MM-DD. */
  due?: string;
  priority?: number;
  list?: string;
}

const WEEKDAYS: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, 末: 6 };

const EN_WEEKDAYS: Record<string, number> = {
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
  sun: 7, sunday: 7,
};

export function parseQuickAdd(input: string, now: Date = new Date()): QuickAdd {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const kept: string[] = [];
  const result: QuickAdd = { title: "" };

  for (const token of input.trim().split(/\s+/).filter(Boolean)) {
    const pri = /^!p?([0-3])$/i.exec(token);
    if (pri && result.priority === undefined) {
      result.priority = Number(pri[1]);
      continue;
    }
    const list = /^#(.+)$/.exec(token);
    if (list && result.list === undefined) {
      result.list = list[1];
      continue;
    }
    if (result.due === undefined) {
      const due = parseDateToken(token, today);
      if (due) {
        result.due = due;
        continue;
      }
    }
    kept.push(token);
  }

  result.title = kept.join(" ");
  // Never swallow the whole input: if only metadata was typed, keep it as the title.
  if (!result.title) return { title: input.trim() };
  return result;
}

function parseDateToken(token: string, today: Date): string | undefined {
  const addDays = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);

  switch (token) {
    case "今天":
      return fmt(today);
    case "明天":
      return fmt(addDays(1));
    case "后天":
      return fmt(addDays(2));
    case "大后天":
      return fmt(addDays(3));
  }

  const dow = today.getDay() || 7; // Mon=1 .. Sun=7

  const lower = token.toLowerCase();
  if (lower === "today") return fmt(today);
  if (lower === "tomorrow" || lower === "tmr") return fmt(addDays(1));
  const enNext = /^next[-_]([a-z]+)$/.exec(lower);
  if (enNext && EN_WEEKDAYS[enNext[1]]) return fmt(addDays(8 - dow + (EN_WEEKDAYS[enNext[1]] - 1)));
  if (EN_WEEKDAYS[lower]) return fmt(addDays((EN_WEEKDAYS[lower] - dow + 7) % 7));

  const next = /^下(?:周|星期|礼拜)([一二三四五六日天])$/.exec(token);
  if (next) {
    const target = WEEKDAYS[next[1]];
    return fmt(addDays(8 - dow + (target - 1)));
  }

  const week = /^(?:周|星期|礼拜)([一二三四五六日天])$/.exec(token);
  if (week) {
    const target = WEEKDAYS[week[1]];
    return fmt(addDays((target - dow + 7) % 7));
  }

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const md = /^(\d{1,2})月(\d{1,2})[日号]?$/.exec(token) ?? /^(\d{1,2})\/(\d{1,2})$/.exec(token);
  if (md) {
    const m = Number(md[1]);
    const d = Number(md[2]);
    const thisYear = validDate(today.getFullYear(), m, d);
    if (!thisYear) return undefined;
    return thisYear >= fmt(today) ? thisYear : validDate(today.getFullYear() + 1, m, d);
  }

  const day = /^(\d{1,2})[日号]$/.exec(token);
  if (day) {
    const d = Number(day[1]);
    const thisMonth = validDate(today.getFullYear(), today.getMonth() + 1, d);
    if (thisMonth && thisMonth >= fmt(today)) return thisMonth;
    // Already passed (or doesn't exist this month): next month that has that day.
    for (let i = 1; i <= 12; i++) {
      const first = new Date(today.getFullYear(), today.getMonth() + i, 1);
      const v = validDate(first.getFullYear(), first.getMonth() + 1, d);
      if (v) return v;
    }
  }
  return undefined;
}

function validDate(y: number, m: number, d: number): string | undefined {
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return undefined;
  return fmt(date);
}

export function fmt(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
