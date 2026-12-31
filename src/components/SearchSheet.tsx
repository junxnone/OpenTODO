import { useMemo, useState } from "react";
import { searchTodos } from "../domain/search";
import type { Todo } from "../domain/todo";
import { usePrefs } from "../prefs";
import { t } from "../i18n";

/** Full-screen search over every loaded todo (open and finished). */
export function SearchSheet({
  todos,
  onOpen,
  onClose,
}: {
  todos: Todo[];
  onOpen: (t: Todo) => void;
  onClose: () => void;
}) {
  const { showNumber } = usePrefs();
  const [q, setQ] = useState("");
  const results = useMemo(() => searchTodos(todos, q), [todos, q]);
  const hasQuery = q.trim() !== "";

  return (
    <div className="overlay" role="dialog" aria-label={t("搜索")}>
      <div className="overlay-bar">
        <input
          autoFocus
          type="search"
          placeholder={t("搜索标题、备注、标签、#编号…")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="link" onClick={onClose}>{t("取消")}</button>
      </div>

      <div className="overlay-body">
        {!hasQuery && <p className="muted center">{t("输入关键字,搜索全部待办(包含已完成)。多个词用空格分隔,需要同时匹配。")}</p>}
        {hasQuery && results.length === 0 && <p className="muted center">{t("没有匹配的待办")}</p>}
        {results.length > 0 && (
          <>
            <p className="muted small">{t("共 {n} 条", { n: results.length })}</p>
            <ul className="results">
              {results.map((todo) => {
                const finished = todo.done || todo.dropped;
                return (
                  <li key={todo.number} className={finished ? "closed" : undefined} onClick={() => onOpen(todo)}>
                    <span className="title">
                      {todo.priority !== undefined && <b className={`p p${todo.priority}`}>P{todo.priority}</b>} {todo.title}
                    </span>
                    <span className="meta">
                      {showNumber && `#${todo.number} · `}{todo.dropped ? t("已放弃") : todo.done ? t("已完成") : t("进行中")}
                      {todo.due && ` · ${t("截止 {d}", { d: todo.due.slice(0, 10) })}`}
                      {todo.lists.length > 0 && ` · ${todo.lists.join(", ")}`}
                      {todo.otherLabels.length > 0 && ` · ${todo.otherLabels.map((l) => `#${l}`).join(" ")}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
