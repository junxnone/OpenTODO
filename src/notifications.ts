import { invoke } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { diffReminders, planReminders } from "./domain/reminders";
import type { Todo } from "./domain/todo";
import { getLang } from "./i18n";

/**
 * Local reminders.
 *
 * They are scheduled by a small native Android module (`ReminderPlugin.kt`) that uses the system
 * alarm-clock API. That kind of alarm is exact and is not postponed by the battery-saving rules
 * some phones (ColorOS) apply to ordinary alarms once the app is in the background. The module
 * keeps its own copy and re-registers the reminders after a reboot or an app update.
 *
 * `@tauri-apps/plugin-notification` is only used for the notification permission (Android 13+).
 *
 * Limits worth knowing: swiping the app away in the app switcher makes some phones force-stop it,
 * which removes every alarm the app owns until it is opened again (it re-registers on start and
 * whenever it comes back to the foreground); and a reminder set on another device is only
 * scheduled here after this device has synced and the app has been opened.
 */
const KEY = "todogh.reminders";
/** Language the scheduled notification texts were written in (they are stored natively). */
const LANG_KEY = "todogh.reminders.lang";

interface NativeReminder {
  id: number;
  /** Trigger time, epoch milliseconds. */
  at: number;
  title: string;
  body: string;
}

const nativeSchedule = (reminders: NativeReminder[]) => invoke("plugin:reminders|schedule", { reminders });
const nativeCancel = (ids: number[]) => invoke("plugin:reminders|cancel", { ids });
const nativePending = async () => (await invoke<{ ids: number[] }>("plugin:reminders|pending")).ids;

function loadScheduled(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Asks for the notification permission when needed (Android 13+). Never throws. */
export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    if (await isPermissionGranted()) return true;
    return (await requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/** What the last sync did, shown in the menu so a silent failure is visible. */
export interface ReminderStatus {
  /** Wall-clock time of the sync (epoch ms), 0 = none yet. */
  at: number;
  state: "ok" | "no-permission" | "error" | "unsupported";
  /** Reminders the app wants and that are registered after the sync. */
  scheduled: number;
  error?: string;
}

let status: ReminderStatus = { at: 0, state: "ok", scheduled: 0 };
export const reminderStatus = (): ReminderStatus => status;

async function doSync(todos: Todo[], now: Date): Promise<void> {
  if (!(await isPermissionGranted())) {
    status = { at: Date.now(), state: "no-permission", scheduled: 0 };
    return;
  }

  const planned = planReminders(todos, now);
  const pendingIds = new Set(await nativePending());
  const { toSchedule: diffed, toCancel } = diffReminders(planned, loadScheduled(), pendingIds, now);
  // The title/body texts are baked into the native alarms: after a language switch every future
  // reminder is scheduled again (same id, so it replaces the old one).
  const langChanged = localStorage.getItem(LANG_KEY) !== getLang();
  const toSchedule = langChanged ? planned.filter((p) => p.at.getTime() > now.getTime()) : diffed;

  if (toCancel.length > 0) await nativeCancel(toCancel);
  if (toSchedule.length > 0) {
    await nativeSchedule(toSchedule.map((p) => ({ id: p.id, at: p.at.getTime(), title: p.title, body: p.body })));
  }
  localStorage.setItem(LANG_KEY, getLang());
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(planned.map((p) => [String(p.id), p.at.toISOString()]))));
  status = { at: Date.now(), state: "ok", scheduled: planned.filter((p) => p.at.getTime() > now.getTime()).length };
}

let chain: Promise<void> = Promise.resolve();

/**
 * Brings the scheduled reminders in line with the todos. Calls are serialized so two overlapping
 * syncs can't schedule the same reminder twice. Reminders are best-effort: a failure never reaches
 * the caller, but it is recorded in `reminderStatus()` (and the console) instead of vanishing.
 */
export function syncReminders(todos: Todo[], now: Date = new Date()): Promise<void> {
  chain = chain
    .then(() => doSync(todos, now))
    .catch((e: unknown) => {
      const error = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
      console.error("[reminders] sync failed:", error);
      // On desktop there is no native module: not an error worth showing.
      status = { at: Date.now(), state: /not found|unsupported/i.test(error) ? "unsupported" : "error", scheduled: 0, error };
    });
  return chain;
}
