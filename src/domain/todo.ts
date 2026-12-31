import type { GhIssue } from "../github/client";
import { parseBody, serializeBody, type TodoMeta } from "./metadata";

export const LIST_PREFIX = "list:";
export const TRASH_LABEL = "trash";
/**
 * Marks the one housekeeping issue that stores the manual sort order. It is a normal GitHub issue
 * (so it syncs like everything else) but the app never shows it as a todo.
 */
export const INDEX_LABEL = "todogh:index";
const PRIORITY_RE = /^p([0-3])$/;

export interface Todo {
  /** Global issue id; absent for local placeholders. */
  id?: number;
  number: number;
  title: string;
  /** Body text without the metadata block. */
  text: string;
  done: boolean;
  /** Closed as "not planned". */
  dropped: boolean;
  trashed: boolean;
  due?: string;
  /** Reminder time (ISO 8601 date-time). */
  remind?: string;
  /** Time range on the due day, "HH:MM". */
  start?: string;
  /** 0 (highest) .. 3 */
  priority?: number;
  lists: string[];
  /** All label names as on GitHub (used to write labels back without losing any). */
  labels: string[];
  /** Labels this app does not manage; kept for display and round-tripping. */
  otherLabels: string[];
  assignees: string[];
  /** Parent issue when this is a sub-issue. */
  parent?: { owner: string; name: string; number: number };
  /** Server-side sub-issue counts (covers children that are not loaded). */
  subSummary?: { total: number; completed: number };
  meta: TodoMeta;
  url: string;
  updatedAt: string;
}

/** `https://api.github.com/repos/o/r/issues/12` -> { owner, name, number }. */
export function parseParentUrl(url: string | null | undefined): Todo["parent"] {
  const m = url ? /\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/.exec(url) : null;
  return m ? { owner: m[1], name: m[2], number: Number(m[3]) } : undefined;
}

export function issueToTodo(issue: GhIssue): Todo {
  const { meta, text } = parseBody(issue.body);
  const names = issue.labels.map((l) => l.name);

  const priorities = names
    .map((n) => PRIORITY_RE.exec(n))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));

  return {
    id: issue.id,
    number: issue.number,
    title: issue.title,
    text,
    done: issue.state === "closed" && issue.state_reason !== "not_planned",
    dropped: issue.state === "closed" && issue.state_reason === "not_planned",
    trashed: names.includes(TRASH_LABEL),
    due: meta.due,
    remind: meta.remind,
    start: meta.start,
    priority: priorities.length ? Math.min(...priorities) : undefined,
    lists: names.filter((n) => n.startsWith(LIST_PREFIX)).map((n) => n.slice(LIST_PREFIX.length)),
    labels: names,
    otherLabels: names.filter(
      (n) => !n.startsWith(LIST_PREFIX) && !PRIORITY_RE.test(n) && n !== TRASH_LABEL,
    ),
    assignees: issue.assignees.map((a) => a.login),
    parent: parseParentUrl(issue.parent_issue_url),
    subSummary:
      issue.sub_issues_summary && issue.sub_issues_summary.total > 0
        ? { total: issue.sub_issues_summary.total, completed: issue.sub_issues_summary.completed }
        : undefined,
    meta,
    url: issue.html_url,
    updatedAt: issue.updated_at,
  };
}

/** Inverse of issueToTodo: rebuilds the issue shape so local changes can be re-parsed. */
export function todoToIssue(t: Todo, body?: string): GhIssue {
  return {
    id: t.id,
    number: t.number,
    title: t.title,
    body: body ?? serializeBody(t.meta, t.text),
    state: t.done || t.dropped ? "closed" : "open",
    state_reason: t.done ? "completed" : t.dropped ? "not_planned" : null,
    labels: t.labels.map((name) => ({ name })),
    assignees: t.assignees.map((login) => ({ login })),
    updated_at: t.updatedAt,
    html_url: t.url,
    parent_issue_url: t.parent
      ? `https://api.github.com/repos/${t.parent.owner}/${t.parent.name}/issues/${t.parent.number}`
      : null,
    sub_issues_summary: t.subSummary ? { ...t.subSummary } : undefined,
  };
}

/** Optimistic local result of closing/reopening. */
export function withState(t: Todo, state: "open" | "closed", reason: "completed" | "not_planned" | "reopened"): Todo {
  return issueToTodo({
    ...todoToIssue(t),
    state,
    state_reason: reason,
  });
}

/** Optimistic local result of applying an edit patch. */
export function withPatch(t: Todo, patch: { title?: string; body?: string; labels?: string[] }): Todo {
  const base = todoToIssue(t, patch.body);
  return issueToTodo({
    ...base,
    title: patch.title ?? base.title,
    labels: patch.labels ? patch.labels.map((name) => ({ name })) : base.labels,
  });
}

/** Local placeholder for an issue that has not been created on GitHub yet. */
export function placeholderTodo(
  tempNumber: number,
  title: string,
  labels: string[] = [],
  body: string | null = null,
  parent?: Todo["parent"],
): Todo {
  return issueToTodo({
    number: tempNumber,
    title,
    body,
    parent_issue_url: parent ? `https://api.github.com/repos/${parent.owner}/${parent.name}/issues/${parent.number}` : null,
    state: "open",
    state_reason: null,
    labels: labels.map((name) => ({ name })),
    assignees: [],
    updated_at: new Date().toISOString(),
    html_url: "",
  });
}

export const isPlaceholder = (t: Todo): boolean => t.number < 0;

/**
 * Merges a server snapshot into local state without going back in time.
 * GitHub's list endpoint can briefly return data older than a write we just
 * made (and got a response for), so a local copy whose `updatedAt` is newer
 * than the server's copy of the same issue wins.
 *
 * Issues missing from the snapshot are normally dropped (deleted / transferred),
 * but a snapshot that is older than the local copy (its newest `updatedAt` is
 * before the local item's) is stale, e.g. an issue we just created that the
 * list endpoint doesn't return yet, so the local item is kept. Unsynced
 * placeholders are always kept.
 *
 * Known trade-off: an issue deleted elsewhere lingers until something newer
 * appears on the server.
 */
export function mergeServer(local: Todo[], server: Todo[]): Todo[] {
  const localByNumber = new Map(local.map((t) => [t.number, t]));
  const serverNumbers = new Set(server.map((s) => s.number));
  const newestOnServer = server.reduce((max, s) => (s.updatedAt > max ? s.updatedAt : max), "");

  const merged = server.map((s) => {
    const l = localByNumber.get(s.number);
    return l && l.updatedAt > s.updatedAt ? l : s;
  });
  const missingButFresh = local.filter(
    (l) => !isPlaceholder(l) && !serverNumbers.has(l.number) && l.updatedAt > newestOnServer,
  );
  return [...local.filter(isPlaceholder), ...missingButFresh, ...merged];
}

/** Todos shown in the main view: everything except trashed items. */
export function visibleTodos(todos: Todo[]): Todo[] {
  return todos.filter((t) => !t.trashed && !isIndexTodo(t));
}

export function isIndexTodo(t: Todo): boolean {
  return t.labels.includes(INDEX_LABEL);
}

/** Open first, then by priority, then due date, then most recently updated. */
export function compareAuto(a: Todo, b: Todo): number {
  if (a.done !== b.done) return a.done ? 1 : -1;
  const pa = a.priority ?? 9;
  const pb = b.priority ?? 9;
  if (pa !== pb) return pa - pb;
  if (a.due !== b.due) {
    if (!a.due) return 1;
    if (!b.due) return -1;
    return Date.parse(a.due) - Date.parse(b.due);
  }
  // Same day: timed todos in time order, before the untimed ones.
  if (a.start !== b.start) {
    if (!a.start) return 1;
    if (!b.start) return -1;
    return a.start.localeCompare(b.start);
  }
  return b.updatedAt.localeCompare(a.updatedAt);
}

export function sortTodos(todos: Todo[]): Todo[] {
  return [...todos].sort(compareAuto);
}
