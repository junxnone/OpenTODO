import type { Todo } from "./todo";

/**
 * Local full-text search over the loaded todos (title, notes, labels, number, assignees).
 * Every whitespace-separated word must match (AND); matching is case-insensitive substring,
 * which also works for Chinese. Titles matching first, then open before finished.
 */
export function searchTodos(todos: Todo[], query: string): Todo[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const scored: { t: Todo; score: number }[] = [];
  for (const t of todos) {
    if (t.trashed) continue;
    const title = t.title.toLowerCase();
    const rest = [t.text, ...t.labels, `#${t.number}`, String(t.number), ...t.assignees].join("\n").toLowerCase();
    const all = `${title}\n${rest}`;
    if (!words.every((w) => all.includes(w))) continue;

    const inTitle = words.every((w) => title.includes(w));
    const score = (inTitle ? 0 : 2) + (t.done || t.dropped ? 1 : 0);
    scored.push({ t, score });
  }

  return scored
    .sort((a, b) => a.score - b.score || b.t.updatedAt.localeCompare(a.t.updatedAt))
    .map((s) => s.t);
}
