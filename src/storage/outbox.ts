import type { Repo } from "../github/client";
import type { QueueStore } from "../sync/queue";
import { OP_KINDS, type Op } from "../sync/ops";

/**
 * Durable outbox: queued writes survive the app being killed. Stored per repository
 * in localStorage (the queue is small). It never contains the access token.
 */
const key = (r: Repo) => `todogh.outbox.${r.owner}/${r.name}`;

function looksLikeOp(x: unknown): x is Op {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.label === "string" &&
    typeof o.kind === "string" &&
    (OP_KINDS as readonly string[]).includes(o.kind)
  );
}

export function outboxStore(repo: Repo, storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = localStorage): QueueStore<Op> {
  return {
    load() {
      try {
        const raw = storage.getItem(key(repo));
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        // Anything that doesn't look like an operation (corruption, older format) is dropped.
        return Array.isArray(parsed) ? parsed.filter(looksLikeOp) : [];
      } catch {
        return [];
      }
    },
    save(ops) {
      try {
        if (ops.length === 0) storage.removeItem(key(repo));
        else storage.setItem(key(repo), JSON.stringify(ops));
      } catch {
        /* storage full or unavailable: the queue still works for this session */
      }
    },
  };
}

export function clearOutbox(repo: Repo, storage: Pick<Storage, "removeItem"> = localStorage): void {
  storage.removeItem(key(repo));
}
