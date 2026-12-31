import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  calTitle,
  dayKey,
  monthName,
  weekHead,
  groupByDay,
  monthGrid,
  openCount,
  sameDay,
  shift,
  weekDays,
  type CalMode,
} from "../domain/calendar";
import { lunarLabel } from "../domain/lunar";
import { t } from "../i18n";
import type { Todo } from "../domain/todo";
import { DoneDivider } from "./DoneDivider";
import { TodoRow } from "./TodoRow";

const CELL_H = 50; // px; keep in step with .cell in App.css
const CELL_GAP = 3;

export interface CalendarProps {
  mode: CalMode;
  date: Date;
  /** Todos to place on the calendar (those with a due date show up). */
  todos: Todo[];
  onMode: (m: CalMode) => void;
  onDate: (d: Date) => void;
  onOpen: (t: Todo) => void;
  onToggle: (t: Todo) => void;
  /** Sub-tasks of a todo, shown under it when expanded. */
  /** Orders the todos of one day (automatic or manual order). */
  sort: (list: Todo[]) => Todo[];
  /** Drag-to-reorder: visual offset of a row, and the handle's pointer-down. */
  dragVisual: (index: number, number: number, list: string) => { offset: number; active: boolean } | undefined;
  /** Finished todos are folded away unless this is on. */
  showDone: boolean;
  onToggleDone: () => void;
  onDragStart: (e: ReactPointerEvent<HTMLElement>, number: number) => void;
  kidsOf: (n: number) => Todo[];
  expanded: Set<number>;
  /** When set, the ‹ title › Today row is drawn into this element (the bottom dock) instead of the header. */
  navSlot?: HTMLElement | null;
  onExpand: (n: number) => void;
}

/** Day / week / month / year views of todos by due date. */
export function CalendarView(p: CalendarProps) {
  const { mode, date, onMode, onDate, navSlot } = p;
  const today = new Date();
  const byDay = useMemo(() => groupByDay(p.todos), [p.todos]);

  // A sub-task that is due the same day as its parent is shown under the parent, not twice.
  // Open todos first; finished ones sit behind the divider, as in the list view.
  const rows = (list: Todo[]) => {
    const here = new Set(list.map((t) => t.number));
    const sorted = p.sort(list.filter((t) => t.parent === undefined || !here.has(t.parent.number)));
    const open = sorted.filter((t) => !t.done && !t.dropped);
    const done = sorted.filter((t) => t.done || t.dropped);
    const render = (items: Todo[], indexed: boolean) =>
      items.map((t, i) => (
        <TodoRow
          key={t.number}
          todo={t}
          index={indexed ? i : -1}
          dragVisual={p.dragVisual}
          onDragStart={p.onDragStart}
          kids={p.kidsOf(t.number)}
          expanded={p.expanded.has(t.number)}
          onExpand={p.onExpand}
          onToggle={p.onToggle}
          onOpen={p.onOpen}
        />
      ));
    return (
      <>
        <ul className="todos">{render(open, true)}</ul>
        <DoneDivider count={done.length} open={p.showDone} onToggle={p.onToggleDone} />
        {p.showDone && done.length > 0 && <ul className="todos done">{render(done, false)}</ul>}
      </>
    );
  };
  const dayList = (d: Date) => byDay.get(dayKey(d)) ?? [];

  /** The selected day's todos (shared by the week and month views). */
  const selectedDay = () => {
    const list = dayList(date);
    return list.length > 0 ? rows(list) : <p className="muted center">{t("这一天没有待办")}</p>;
  };

  // Month view: scrolling down folds the grid into a single week row; scrolling back to the top
  // unfolds it. The page is kept tall enough that folding can't itself push the scroll position
  // back to the top (which would unfold it again), and changes are rate-limited.
  const [folded, setFolded] = useState(false);
  const lock = useRef(0);
  useEffect(() => {
    if (mode !== "month") {
      setFolded(false);
      return;
    }
    const onScroll = () => {
      if (Date.now() < lock.current) return;
      const y = window.scrollY;
      setFolded((f) => {
        const next = f ? y > 0 : y > 48;
        if (next !== f) lock.current = Date.now() + 450;
        return next;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [mode]);

  const weeks = monthGrid(date);
  const weekIdx = Math.max(0, weeks.findIndex((w) => w.some((d) => sameDay(d, date))));

  const navRow = (
    <div className="cal-nav">
      <button className="icon" onClick={() => onDate(shift(date, mode, -1))} aria-label={t("上一个")}>‹</button>
      <b className="cal-title">{calTitle(date, mode)}</b>
      <button className="icon" onClick={() => onDate(shift(date, mode, 1))} aria-label={t("下一个")}>›</button>
      <button className="chip small-chip" onClick={() => onDate(new Date())}>{t("今天")}</button>
    </div>
  );

  const weekStrip = (
    <WeekStrip date={date} today={today} count={(d) => openCount(byDay, dayKey(d))} onDate={onDate} />
  );

  return (
    <div className={`cal${mode === "month" ? " tall" : ""}`}>
      <div className="cal-head">
        {navSlot ? createPortal(navRow, navSlot) : navRow}

        {mode === "week" && weekStrip}

        {mode === "month" && (
          <>
            <div className="month-head">
              {weekHead().map((w) => (
                <span key={w} className="wk">{w}</span>
              ))}
            </div>
            {/* Folding squashes the grid down to the selected week's row (height and offset animate together). */}
            <div className="month-wrap" style={{ height: folded ? CELL_H : weeks.length * CELL_H + (weeks.length - 1) * CELL_GAP }}>
              <div className="month" style={{ transform: `translateY(-${folded ? weekIdx * (CELL_H + CELL_GAP) : 0}px)` }}>
                {weeks.flat().map((d) => {
                  const n = openCount(byDay, dayKey(d));
                  return (
                    <button
                      key={dayKey(d)}
                      className={`cell${d.getMonth() !== date.getMonth() ? " other" : ""}${sameDay(d, today) ? " today" : ""}${sameDay(d, date) ? " sel" : ""}`}
                      onClick={() => onDate(d)}
                    >
                      <span className="num">{d.getDate()}</span>
                      <span className="lunar">{lunarLabel(d)}</span>
                      <span className={n > 0 ? "dot on" : "dot"} />
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {mode === "day" && (dayList(date).length > 0 ? rows(dayList(date)) : <p className="muted center">{t("这一天没有待办")}</p>)}
      {(mode === "week" || mode === "month") && selectedDay()}

      {mode === "year" && (
        <YearGrid
          year={date.getFullYear()}
          today={today}
          count={(d) => openCount(byDay, dayKey(d))}
          onPick={(d) => {
            onDate(d);
            onMode("month");
          }}
        />
      )}
    </div>
  );
}

/**
 * The week as a row of seven days: weekday letter, big day number, lunar date, and a dot when the
 * day has open todos.
 * The selected day is a filled circle, today is drawn in the accent colour. Swipe sideways to
 * change week.
 */
function WeekStrip({
  date,
  today,
  count,
  onDate,
}: {
  date: Date;
  today: Date;
  count: (d: Date) => number;
  onDate: (d: Date) => void;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);

  return (
    <div
      className="weekstrip"
      onTouchStart={(e) => {
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        const s = start.current;
        start.current = null;
        if (!s) return;
        const dx = e.changedTouches[0].clientX - s.x;
        const dy = e.changedTouches[0].clientY - s.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onDate(shift(date, "week", dx < 0 ? 1 : -1));
      }}
    >
      {weekDays(date).map((d, i) => {
        const n = count(d);
        return (
          <button
            key={dayKey(d)}
            className={`wd${sameDay(d, date) ? " sel" : ""}${sameDay(d, today) ? " today" : ""}`}
            onClick={() => onDate(d)}
          >
            <span className="wk">{weekHead()[i]}</span>
            <span className="wn">{d.getDate()}</span>
            <span className="lunar">{lunarLabel(d)}</span>
            <span className={n > 0 ? "dot on" : "dot"} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * Twelve month calendars, three per row, with real day numbers. Days that have open todos get a
 * tinted tile (darker with more todos); today is solid. Tap a day (or a month name) to open it.
 */
function YearGrid({
  year,
  today,
  count,
  onPick,
}: {
  year: number;
  today: Date;
  count: (d: Date) => number;
  onPick: (d: Date) => void;
}) {
  return (
    <div className="year">
      {Array.from({ length: 12 }, (_, m) => {
        const first = new Date(year, m, 1);
        const isThisMonth = today.getFullYear() === year && today.getMonth() === m;
        return (
          <section key={m} className="ymonth">
            <button className="ym-title" onClick={() => onPick(isThisMonth ? today : first)}>
              {monthName(m)}
            </button>
            <div className="yweek" aria-hidden>
              {weekHead(true).map((w, i) => (
                <span key={i}>{w}</span>
              ))}
            </div>
            <div className="ydays">
              {monthGrid(first).flat().map((d) => {
                if (d.getMonth() !== m) return <span key={dayKey(d)} className="yd out" />;
                const n = count(d);
                return (
                  <button
                    key={dayKey(d)}
                    className={`yd${n > 0 ? ` h${Math.min(n, 3)}` : ""}${sameDay(d, today) ? " now" : ""}`}
                    onClick={() => onPick(d)}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
