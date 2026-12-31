import type { Repo } from "../github/client";
import { sortTodos, type Todo } from "./todo";

export interface Tree {
  /** Todos shown at the top level (no parent, or parent not in this repo's loaded set). */
  top: Todo[];
  childrenOf: (number: number) => Todo[];
}

/**
 * Groups sub-issues under their parents. A sub-issue whose parent isn't loaded
 * (other repo, or not fetched) is promoted to the top level so it never disappears.
 */
export function buildTree(todos: Todo[], repo: Repo): Tree {
  const sameRepo = (t: Todo) => t.parent && t.parent.owner === repo.owner && t.parent.name === repo.name;
  const loaded = new Set(todos.map((t) => t.number));

  const children = new Map<number, Todo[]>();
  const top: Todo[] = [];
  for (const t of todos) {
    if (t.parent && sameRepo(t) && loaded.has(t.parent.number) && t.parent.number !== t.number) {
      const list = children.get(t.parent.number) ?? [];
      list.push(t);
      children.set(t.parent.number, list);
    } else {
      top.push(t);
    }
  }
  return {
    top,
    childrenOf: (n) => sortTodos(children.get(n) ?? []),
  };
}

export interface Progress {
  done: number;
  total: number;
}

/**
 * Progress of a parent. Uses the loaded children when there are any (so optimistic
 * local changes show immediately); otherwise falls back to the server's counts.
 * Trashed children are not counted.
 */
export function progressOf(parent: Todo, children: Todo[]): Progress | null {
  const live = children.filter((c) => !c.trashed);
  if (live.length > 0) return { done: live.filter((c) => c.done).length, total: live.length };
  if (parent.subSummary && parent.subSummary.total > 0) {
    return { done: parent.subSummary.completed, total: parent.subSummary.total };
  }
  return null;
}
