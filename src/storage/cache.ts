import type { Repo } from "../github/client";
import type { Todo } from "../domain/todo";

/**
 * Interim local cache (localStorage) so the list shows instantly on launch.
 * Planned replacement: SQLite (docs/02-architecture.md, M3). Keep this module's
 * interface small so the swap is local.
 */
interface CacheEntry {
  savedAt: string;
  todos: Todo[];
}

const key = (r: Repo) => `todogh.cache.${r.owner}/${r.name}`;

export function loadCache(repo: Repo): Todo[] {
  try {
    const raw = localStorage.getItem(key(repo));
    return raw ? (JSON.parse(raw) as CacheEntry).todos : [];
  } catch {
    return [];
  }
}

export function saveCache(repo: Repo, todos: Todo[]): void {
  try {
    const entry: CacheEntry = { savedAt: new Date().toISOString(), todos };
    localStorage.setItem(key(repo), JSON.stringify(entry));
  } catch {
    /* quota or private mode: cache is best-effort */
  }
}

export function clearCache(repo: Repo): void {
  localStorage.removeItem(key(repo));
}
