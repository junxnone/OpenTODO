import { t as tr } from "../i18n";
import { isPlaceholder, type Todo } from "./todo";

export interface PlannedReminder {
  /** Notification id (stable per issue, so rescheduling replaces instead of duplicating). */
  id: number;
  number: number;
  at: Date;
  title: string;
  body: string;
}

/** Android keeps a limited number of scheduled alarms; only the soonest ones are scheduled. */
export const MAX_REMINDERS = 60;

/** Stable positive 31-bit id for an issue. */
export function reminderId(issueNumber: number): number {
  return issueNumber & 0x7fffffff;
}

/**
 * A reminder whose time has just passed is still "wanted": its alarm may be firing right now
 * (or has just fired and its notification is on screen). Treating it as unwanted would cancel
 * the alarm a moment before it fires, or remove the notification the user is about to read.
 */
export const GRACE_MS = 5 * 60 * 1000;

/**
 * Reminders the app currently wants: open, existing todos with a reminder that is in the future
 * or only just passed (see `GRACE_MS`). Only the future ones are actually scheduled.
 */
export function planReminders(todos: Todo[], now: Date = new Date(), limit: number = MAX_REMINDERS): PlannedReminder[] {
  const out: PlannedReminder[] = [];
  for (const t of todos) {
    if (!t.remind || t.done || t.dropped || t.trashed || isPlaceholder(t)) continue;
    const at = new Date(t.remind);
    if (Number.isNaN(at.getTime()) || at.getTime() <= now.getTime() - GRACE_MS) continue;
    out.push({
      id: reminderId(t.number),
      number: t.number,
      at,
      title: t.title,
      body: t.due ? tr("截止 {d} · #{n}", { d: t.due.slice(0, 10), n: t.number }) : tr("待办提醒 · #{n}", { n: t.number }),
    });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, limit);
}

export interface ReminderDiff {
  toSchedule: PlannedReminder[];
  toCancel: number[];
}

/**
 * Works out what has to change on the device.
 * @param scheduled what we scheduled earlier: notification id -> ISO time we used
 * @param pendingIds ids the OS currently has pending (the source of truth for "still there")
 */
export function diffReminders(
  planned: PlannedReminder[],
  scheduled: Record<string, string>,
  pendingIds: ReadonlySet<number>,
  now: Date = new Date(),
): ReminderDiff {
  const wanted = new Set(planned.map((p) => p.id));

  // Only reminders still in the future are (re)scheduled. One whose time has passed already
  // fired: scheduling it again would fire it a second time.
  const toSchedule = planned.filter(
    (p) => p.at.getTime() > now.getTime() && (scheduled[String(p.id)] !== p.at.toISOString() || !pendingIds.has(p.id)),
  );

  // Cancel what is no longer wanted (completed, deleted, cleared or moved) — but only if there is
  // still something to cancel: an alarm that is pending, or one we scheduled for a time that has
  // not come yet. A reminder that already fired is left alone, so its notification stays visible.
  const known = new Set<number>([...Object.keys(scheduled).map(Number), ...pendingIds]);
  const toCancel = [...known].filter((id) => {
    if (wanted.has(id)) return false;
    if (pendingIds.has(id)) return true;
    const at = scheduled[String(id)];
    return at !== undefined && new Date(at).getTime() > now.getTime();
  });
  return { toSchedule, toCancel };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local time as an ISO 8601 string *with* the UTC offset, e.g. `2026-12-31T09:00:00+08:00`. */
export function toLocalIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** Stored reminder -> value for `<input type="datetime-local">` (local `YYYY-MM-DDTHH:mm`). */
export function remindToInput(remind: string | undefined): string {
  if (!remind) return "";
  const d = new Date(remind);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** `<input type="datetime-local">` value -> stored reminder (with offset), or undefined when empty. */
export function inputToRemind(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value); // no offset in the string: parsed as local time
  return Number.isNaN(d.getTime()) ? undefined : toLocalIso(d);
}

/** Default reminder for a due date: 09:00 local that day. */
export function defaultRemindFor(due: string, start?: string): string {
  return start ? start.slice(0, 16) : `${due.slice(0, 10)}T09:00`;
}

/** Short label for a row, e.g. `12/31 09:00`. */
export function remindLabel(remind: string): string {
  const d = new Date(remind);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
