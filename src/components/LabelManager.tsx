import { useState } from "react";
import { t } from "../i18n";
import { isManagedLabel } from "../domain/edit";
import { LIST_PREFIX } from "../domain/todo";
import type { Repo, RepoLabel } from "../github/client";
import type { IssueBackend } from "../local/localClient";

/** Labels the app depends on: can't be renamed or deleted from here. */
const LOCKED = (name: string) => isManagedLabel(name) && !name.startsWith(LIST_PREFIX);

const hex = (c: string) => `#${c.replace(/^#/, "")}`;

/** Create, rename / recolor and delete the repository's labels. Changes go to GitHub immediately. */
export function LabelManager({
  client,
  repo,
  labels,
  onReload,
  onChanged,
  formatError,
  onClose,
}: {
  client: IssueBackend;
  repo: Repo;
  labels: RepoLabel[] | null;
  /** Reload the label list from GitHub. */
  onReload: () => Promise<void>;
  /** Labels were renamed or deleted: issues carrying them changed on GitHub. */
  onChanged: () => void;
  formatError: (e: unknown) => string;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState("#2f6feb");
  const [desc, setDesc] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [eName, setEName] = useState("");
  const [eColor, setEColor] = useState("#2f6feb");
  const [eDesc, setEDesc] = useState("");

  const exists = (n: string, except?: string) =>
    (labels ?? []).some((l) => l.name.toLowerCase() === n.toLowerCase() && l.name !== except);

  const run = async (action: () => Promise<void>, changedIssues = false) => {
    setBusy(true);
    setMsg("");
    try {
      await action();
      await onReload();
      if (changedIssues) onChanged();
    } catch (e) {
      setMsg(formatError(e));
    } finally {
      setBusy(false);
    }
  };

  const create = () => {
    const n = name.trim();
    if (!n) return;
    if (n.length > 50) return setMsg(t("标签名不能超过 50 个字符"));
    if (exists(n)) return setMsg(t("已有同名标签(不区分大小写)"));
    void run(async () => {
      await client.createLabel(repo, { name: n, color: color.slice(1), description: desc.trim() || undefined });
      setName("");
      setDesc("");
    });
  };

  const startEdit = (l: RepoLabel) => {
    setEditing(l.name);
    setEName(l.name);
    setEColor(hex(l.color));
    setEDesc(l.description ?? "");
    setMsg("");
  };

  const saveEdit = (l: RepoLabel) => {
    const n = eName.trim();
    if (!n) return;
    if (n.length > 50) return setMsg(t("标签名不能超过 50 个字符"));
    if (exists(n, l.name)) return setMsg(t("已有同名标签(不区分大小写)"));
    const renamed = n !== l.name;
    void run(async () => {
      await client.updateLabel(repo, l.name, {
        ...(renamed ? { new_name: n } : {}),
        color: eColor.slice(1),
        description: eDesc.trim(),
      });
      setEditing(null);
    }, renamed);
  };

  const remove = (l: RepoLabel) => {
    if (!confirm(t("删除标签「{name}」?\n它会从所有使用它的待办上移除,且无法撤销。", { name: l.name }))) return;
    void run(() => client.deleteLabel(repo, l.name), true);
  };

  const sorted = [...(labels ?? [])].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="overlay" role="dialog" aria-label={t("标签管理")}>
      <div className="overlay-bar">
        <b className="overlay-title">{t("标签管理")}</b>
        <button className="link" onClick={onClose}>{t("完成")}</button>
      </div>

      <div className="overlay-body">
        <section className="label-form">
          <h3>{t("新建标签")}</h3>
          <div className="label-row">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label={t("颜色")} />
            <input placeholder={t("标签名")} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <input placeholder={t("说明(可选)")} value={desc} onChange={(e) => setDesc(e.target.value)} />
          <button disabled={busy || !name.trim()} onClick={create}>{t("创建")}</button>
        </section>

        {msg && <p className="error-text">{msg}</p>}

        <section>
          <h3>{labels ? t("全部标签({n})", { n: labels.length }) : t("加载中…")}</h3>
          <p className="muted small">
            <code>p0</code>~<code>p3</code>{t("(优先级)和 ")}<code>trash</code>{t("(已删除)是应用在用的标签,不能在这里改名或删除;")}
            <code>list:</code> {t("开头的是清单,改名即改清单名。")}
          </p>
          <ul className="label-list">
            {sorted.map((l) =>
              editing === l.name ? (
                <li key={l.name} className="editing">
                  <div className="label-row">
                    <input type="color" value={eColor} onChange={(e) => setEColor(e.target.value)} aria-label={t("颜色")} />
                    <input value={eName} onChange={(e) => setEName(e.target.value)} />
                  </div>
                  <input placeholder={t("说明")} value={eDesc} onChange={(e) => setEDesc(e.target.value)} />
                  <div className="row-actions">
                    <button className="ghost-btn" disabled={busy} onClick={() => setEditing(null)}>{t("取消")}</button>
                    <button disabled={busy || !eName.trim()} onClick={() => saveEdit(l)}>{t("保存")}</button>
                  </div>
                </li>
              ) : (
                <li key={l.name}>
                  <i className="dot" style={{ background: hex(l.color) }} />
                  <span className="label-name">
                    {l.name}
                    {l.description && <small className="muted"> {l.description}</small>}
                  </span>
                  {LOCKED(l.name) ? (
                    <span className="muted small" title={t("应用在使用")}>🔒</span>
                  ) : (
                    <>
                      <button className="icon" disabled={busy} onClick={() => startEdit(l)} aria-label={t("编辑")}>✎</button>
                      <button className="icon" disabled={busy} onClick={() => remove(l)} aria-label={t("删除")}>🗑</button>
                    </>
                  )}
                </li>
              ),
            )}
          </ul>
        </section>
      </div>
    </div>
  );
}
