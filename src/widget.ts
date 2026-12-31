import { invoke } from "@tauri-apps/api/core";
import type { Todo } from "./domain/todo";
import { isIndexTodo } from "./domain/todo";
import { getLang } from "./i18n";

/**
 * Pushes what the Android home-screen week widget needs: the todos that have a due date
 * (finished ones too, flagged `x`, so the widget can optionally show them).
 * The widget computes the week, lunar dates and "today" itself, so it stays right without the
 * app running. Best-effort; on desktop there is no widget and the call just fails quietly.
 */
const MAX = 400;
let last = "";

export async function syncWidget(todos: Todo[]): Promise<void> {
  const rows = todos
    .filter((t) => !t.trashed && !isIndexTodo(t) && t.due && t.number > 0)
    .slice(0, MAX)
    .map((t) => ({ n: t.number, d: (t.due as string).slice(0, 10), t: t.title, p: t.priority ?? -1, x: t.done || t.dropped ? 1 : 0 }));
  const data = JSON.stringify(rows);
  const lang = getLang();
  // The language is part of the cache key: switching it must re-push so the widget re-labels.
  const key = `${lang}\n${data}`;
  if (key === last) return;
  try {
    await invoke("plugin:reminders|widget", { data, lang });
    last = key;
  } catch {
    // no native widget here (desktop) or not ready yet: ignore
  }
}

/** Things done on the widget while the app was closed: todos ticked off, and todos typed in. */
export interface WidgetActions {
  /** A todo the user tapped on the widget: open it for editing. */
  open?: number;
  done: number[];
  create: { t: string; d: string }[];
}

/** Takes (and clears) the widget's pending actions. Empty where there is no widget. */
export async function takeWidgetActions(): Promise<WidgetActions> {
  try {
    const raw = await invoke<{ data: string }>("plugin:reminders|widgetActions");
    const parsed = JSON.parse(raw.data) as Partial<WidgetActions>;
    return { open: parsed.open, done: parsed.done ?? [], create: parsed.create ?? [] };
  } catch {
    return { done: [], create: [] };
  }
}
