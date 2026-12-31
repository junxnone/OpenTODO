import { compareAuto, type Todo } from "./todo";

/**
 * Manual order. The order is a list of issue numbers (see `orderIndex.ts`).
 *
 * Finished todos always go last. Among the rest, todos that are not in the list yet (newly
 * added ones) come first, in automatic order, followed by the listed ones in list order.
 */
export function sortManual(todos: Todo[], orderIds: readonly number[]): Todo[] {
  const rank = new Map(orderIds.map((n, i) => [n, i]));
  return [...todos].sort((a, b) => {
    const fa = a.done || a.dropped;
    const fb = b.done || b.dropped;
    if (fa !== fb) return fa ? 1 : -1;
    const ra = rank.get(a.number);
    const rb = rank.get(b.number);
    if (ra === undefined && rb === undefined) return compareAuto(a, b);
    if (ra === undefined) return -1;
    if (rb === undefined) return 1;
    return ra - rb;
  });
}

/**
 * Where `moved` goes in the complete list after being dropped at `targetIndex` of the list
 * that is currently *shown*.
 *
 * `full` is every todo's number in manual order; `displayed` is the (possibly filtered) list on
 * screen, top to bottom; `targetIndex` is the position among the *other* displayed items
 * (0 = top). Items hidden by a filter keep their place relative to everything else: the moved
 * item is put right before the displayed item that ends up below it, or right after the one
 * above it when it goes to the bottom.
 */
export function moveInOrder(full: readonly number[], displayed: readonly number[], moved: number, targetIndex: number): number[] {
  // Items shown but not in `full` yet are new ones, which `sortManual` shows on top: put them first.
  const known = new Set(full);
  const everything = [...new Set([...displayed.filter((n) => !known.has(n)), ...full])];
  const others = displayed.filter((n) => n !== moved);
  const at = Math.max(0, Math.min(targetIndex, others.length));
  const next = others[at];
  const prev = others[at - 1];

  const rest = everything.filter((n) => n !== moved);
  let index: number;
  if (next !== undefined) index = rest.indexOf(next);
  else if (prev !== undefined) index = rest.indexOf(prev) + 1;
  else index = rest.length;
  rest.splice(index, 0, moved);
  return rest;
}
