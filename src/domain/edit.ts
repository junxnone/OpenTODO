import { serializeBody } from "./metadata";
import { INDEX_LABEL, LIST_PREFIX, TRASH_LABEL, type Todo } from "./todo";

export interface TodoEdit {
  title: string;
  text: string;
  /** 0..3, or undefined for none. */
  priority?: number;
  /** YYYY-MM-DD or a full ISO datetime; empty/undefined clears it. */
  due?: string;
  /** Reminder time (ISO 8601 with offset); empty/undefined clears it. */
  remind?: string;
  /** Start of the time range (YYYY-MM-DDTHH:MM); the range ends at `due`. */
  start?: string;
  lists: string[];
  /**
   * The todo's free-form labels (everything that is not a list, priority or trash label).
   * When omitted the existing ones are kept untouched.
   */
  tags?: string[];
}

export interface IssuePatch {
  title: string;
  body: string;
  labels: string[];
}

const PRIORITY_RE = /^p[0-3]$/;

/** Labels this app manages itself; they are never treated as free-form tags. */
export function isManagedLabel(name: string): boolean {
  return name.startsWith(LIST_PREFIX) || PRIORITY_RE.test(name) || name === TRASH_LABEL || name === INDEX_LABEL;
}

/**
 * Builds the GitHub patch for an edit while preserving everything this app
 * doesn't manage: unknown metadata keys and the trash label. Free-form labels are
 * kept as they are unless `edit.tags` is given.
 */
export function buildPatch(todo: Todo, edit: TodoEdit): IssuePatch {
  const lists = [...new Set(edit.lists.map((l) => l.trim()).filter(Boolean))];

  const others =
    edit.tags === undefined
      ? todo.labels.filter((n) => !isManagedLabel(n))
      : [...new Set(edit.tags.map((t) => t.trim()).filter((t) => t && !isManagedLabel(t)))];

  const labels = [...others];
  for (const l of lists) labels.push(LIST_PREFIX + l);
  if (edit.priority !== undefined) labels.push(`p${edit.priority}`);
  if (todo.trashed) labels.push(TRASH_LABEL);

  // `order` was an earlier per-todo sort key; the manual order now lives in the index issue, so
  // an edit also clears that leftover.
  const meta = {
    ...todo.meta, due: edit.due || undefined, remind: edit.remind || undefined,
    start: edit.start || undefined,
    order: undefined,
  };
  return {
    title: edit.title.trim(),
    body: serializeBody(meta, edit.text),
    labels,
  };
}

/** Which fields of a patch actually differ from the todo (to skip no-op writes). */
export function isNoop(todo: Todo, patch: IssuePatch): boolean {
  const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");
  const current = buildPatch(todo, {
    title: todo.title,
    text: todo.text,
    priority: todo.priority,
    due: todo.due,
    remind: todo.remind,
    start: todo.start,
    lists: todo.lists,
  });
  return current.title === patch.title && current.body === patch.body && same(current.labels, patch.labels);
}
