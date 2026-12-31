import type { GhIssue, Repo } from "../github/client";
import { placeholderTodo, type Todo } from "../domain/todo";

/** Fields GitHub accepts when updating an issue. */
export interface IssuePatch {
  title?: string;
  body?: string;
  labels?: string[];
  state?: "open" | "closed";
  state_reason?: "completed" | "not_planned" | "reopened";
}

/**
 * Write operations as plain data, so the queue can be stored and resumed after the
 * app is killed. Every operation carries a human-readable `label` for the status bar.
 */
export type Op =
  | {
      id: string;
      label: string;
      kind: "create";
      /** Negative local number of the placeholder shown until GitHub assigns one. */
      temp: number;
      title: string;
      body?: string;
      labels?: string[];
      /** Close the issue right after creating it (used for housekeeping issues). */
      closeAfter?: boolean;
      /** Set once the issue exists, so a retry or restart doesn't create a second copy. */
      created?: GhIssue;
    }
  | { id: string; label: string; kind: "update"; number: number; patch: IssuePatch }
  | {
      id: string;
      label: string;
      kind: "subtask";
      temp: number;
      parentNumber: number;
      title: string;
      /** Set once the issue exists, so a retry or restart links it instead of creating a duplicate. */
      created?: GhIssue;
    };

export const OP_KINDS = ["create", "update", "subtask"] as const;

export function newOpId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Rebuilds the local placeholders for operations that were still pending when the app stopped. */
export function placeholdersFromOps(ops: readonly Op[], repo: Repo): Todo[] {
  const out: Todo[] = [];
  for (const op of ops) {
    if (op.kind === "create") {
      out.push(placeholderTodo(op.temp, op.title, op.labels ?? [], op.body ?? null));
    } else if (op.kind === "subtask") {
      out.push(
        placeholderTodo(op.temp, op.title, [], null, { owner: repo.owner, name: repo.name, number: op.parentNumber }),
      );
    }
  }
  return out;
}
