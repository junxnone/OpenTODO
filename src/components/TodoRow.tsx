import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { isOverdue } from "../domain/due";
import { remindLabel } from "../domain/reminders";
import { isPlaceholder, type Todo } from "../domain/todo";
import { progressOf } from "../domain/tree";
import { usePrefs } from "../prefs";
import { t } from "../i18n";

export function SwipeRow({
  label,
  disabled,
  className,
  onSwipe,
  children,
}: {
  label: string;
  disabled?: boolean;
  className: string;
  onSwipe: () => void;
  children: ReactNode;
}) {
  const FIRE = 90;
  const start = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const [dx, setDx] = useState(0);
  const [active, setActive] = useState(false);

  const reset = () => {
    start.current = null;
    dragging.current = false;
    setActive(false);
    setDx(0);
  };

  return (
    <div className="swipe-wrap">
      <div className="swipe-bg" aria-hidden>{label}</div>
      <div
        className={className}
        style={{ transform: `translateX(${dx}px)`, transition: active ? "none" : "transform 0.2s" }}
        onTouchStart={(e) => {
          if (disabled || e.touches.length !== 1) return;
          start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchMove={(e) => {
          const s = start.current;
          if (!s) return;
          const mx = e.touches[0].clientX - s.x;
          const my = e.touches[0].clientY - s.y;
          if (!dragging.current) {
            if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) {
              dragging.current = true;
              setActive(true);
            } else return;
          }
          setDx(Math.max(-150, Math.min(0, mx)));
        }}
        onTouchEnd={() => {
          const fire = dragging.current && dx <= -FIRE;
          reset();
          if (fire) onSwipe();
        }}
        onTouchCancel={reset}
      >
        {children}
      </div>
    </div>
  );
}

/** Visual state of a row while another row (or this one) is being dragged to reorder. */
export interface DragVisual {
  /** Vertical offset in px. */
  offset: number;
  /** This is the row under the finger. */
  active: boolean;
}

export function TodoRow({
  todo,
  kids = [],
  expanded = false,
  isChild = false,
  index = -1,
  list = "root",
  dragVisual,
  onDragStart,
  onExpand,
  onToggle,
  onOpen,
}: {
  todo: Todo;
  kids?: Todo[];
  expanded?: boolean;
  isChild?: boolean;
  /** Position in its list and the list's id ("root" or the parent's number), for drag-to-reorder. */
  index?: number;
  list?: string;
  dragVisual?: (index: number, number: number, list: string) => DragVisual | undefined;
  onDragStart?: (e: ReactPointerEvent<HTMLElement>, number: number) => void;
  onExpand?: (n: number) => void;
  onToggle: (t: Todo) => void;
  onOpen: (t: Todo) => void;
}) {
  const checked = todo.done;
  // Not created on GitHub yet: it can't be edited until the create job finishes.
  const waiting = isPlaceholder(todo);
  const finished = checked || todo.dropped;
  const prog = isChild ? null : progressOf(todo, kids);
  // Every open todo can be reordered; a sub-task moves among its siblings.
  const canDrag = !waiting && !finished;
  const drag = index >= 0 ? dragVisual?.(index, todo.number, list) : undefined;
  const { showNumber } = usePrefs();

  const metaParts: ReactNode[] = [];
  if (waiting) metaParts.push(t("同步中…"));
  else if (showNumber) metaParts.push(`#${todo.number}`);
  if (todo.due) metaParts.push(<span className={isOverdue(todo) ? "overdue" : undefined}>{t("截止 {d}", { d: `${todo.due.slice(0, 10)}${todo.due.length > 10 ? ` ${todo.due.slice(11, 16)}` : ""}` })}</span>);
  if (todo.start) metaParts.push(t("开始 {d}", { d: todo.start.slice(5, 16).replace("T", " ").replace("-", "/") }));
  if (todo.remind && !finished) metaParts.push(`🔔 ${remindLabel(todo.remind)}`);
  if (todo.lists.length > 0) metaParts.push(todo.lists.join(", "));
  if (todo.otherLabels.length > 0) metaParts.push(todo.otherLabels.map((l) => `#${l}`).join(" "));
  if (todo.assignees.length > 0) metaParts.push(`@${todo.assignees.join(", @")}`);

  const liStyle: CSSProperties | undefined = drag
    ? { transform: `translateY(${drag.offset}px)`, transition: drag.active ? "none" : "transform 0.15s", zIndex: drag.active ? 5 : undefined }
    : undefined;

  return (
    <li className={`item${drag?.active ? " dragging" : ""}`} data-num={todo.number} data-open={finished ? undefined : "1"} style={liStyle}>
      <SwipeRow
        label={finished ? t("← 重开") : t("← 完成")}
        disabled={waiting || drag?.active}
        className={`row${finished ? " closed" : ""}${waiting ? " waiting" : ""}${isChild ? " child" : ""}`}
        onSwipe={() => onToggle(todo)}
      >
        <input type="checkbox" checked={checked} disabled={waiting} onChange={() => onToggle(todo)} aria-label={t("完成")} />
        <div className="body" onClick={() => !waiting && onOpen(todo)}>
          <span className="title">
            {todo.priority !== undefined && <b className={`p p${todo.priority}`}>P{todo.priority}</b>} {todo.title}
          </span>
          <span className="meta">
            {metaParts.map((part, i) => (
              <span key={i}>
                {i > 0 && " · "}
                {part}
              </span>
            ))}
          </span>
        </div>
        {prog && (
          <button className="chip small-chip" onClick={() => onExpand?.(todo.number)} aria-label={t("展开子任务")}>
            {expanded ? "▾" : "▸"} {prog.done}/{prog.total}
          </button>
        )}
        {canDrag && (
          <span
            className="handle"
            role="button"
            aria-label={t("拖动排序")}
            // The handle owns the gesture: keep the row's swipe and the page's pull-to-refresh out of it.
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onPointerDown={(e) => onDragStart?.(e, todo.number)}
          >
            ⠿
          </span>
        )}
      </SwipeRow>
      {expanded && kids.length > 0 && (
        <ul className="sub" data-list={todo.number}>
          {kids
            .filter((k) => !k.trashed)
            .map((k, i) => (
              <TodoRow
                key={k.number}
                todo={k}
                isChild
                index={i}
                list={String(todo.number)}
                dragVisual={dragVisual}
                onDragStart={onDragStart}
                onToggle={onToggle}
                onOpen={onOpen}
              />
            ))}
        </ul>
      )}
    </li>
  );
}
