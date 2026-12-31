import { serializeBody } from "./metadata";
import { INDEX_LABEL, isPlaceholder, type Todo } from "./todo";

export { INDEX_LABEL };

export const INDEX_TITLE = "todogh 手动排序索引(请勿删除)";

const NOTE = "这条 issue 由 todogh 应用维护,保存「手动排序」的顺序(上方 ids 是待办编号,从上到下)。请不要删除或手动修改。";

/**
 * The manual order is one list of issue numbers stored in a single issue, so a drag always
 * costs exactly one write however many todos there are, and no todo is touched.
 */

/** The index issue: the lowest-numbered real one if several exist (two devices may race to create it). */
export function findIndexTodo(todos: Todo[]): Todo | undefined {
  return todos
    .filter((t) => t.labels.includes(INDEX_LABEL))
    .sort((a, b) => rank(a) - rank(b))[0];
}

const rank = (t: Todo) => (isPlaceholder(t) ? Number.MAX_SAFE_INTEGER : t.number);

/** Order stored in the index issue, top to bottom. Garbage entries are ignored. */
export function orderIdsOf(index: Todo | undefined): number[] {
  const raw = index?.meta.extra?.ids;
  if (!raw) return [];
  const seen = new Set<number>();
  for (const part of raw.split(",")) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n > 0) seen.add(n);
  }
  return [...seen];
}

/** Body of the index issue for the given order. */
export function indexBody(ids: number[]): string {
  return serializeBody({ extra: ids.length > 0 ? { ids: ids.join(",") } : {} }, NOTE);
}
