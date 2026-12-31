import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import "./App.css";
import { dueCounts, endOfDayInput, matchesDue, nowInput, type DueFilter } from "./domain/due";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";
import { DeviceFlowError, pollForToken, requestDeviceCode, type DeviceCode } from "./auth/deviceFlow";
import { CalendarView } from "./components/CalendarView";
import { InfoIcon, ListIcon, MenuIcon, PlusIcon, RefreshIcon, SearchIcon } from "./components/icons";
import { AboutSheet } from "./components/AboutSheet";
import { DoneDivider } from "./components/DoneDivider";
import { LabelManager } from "./components/LabelManager";
import { SearchSheet } from "./components/SearchSheet";
import { GITHUB_CLIENT_ID } from "./config";
import { getLang, setLang, t, useLang } from "./i18n";
import { dayKey, type CalMode } from "./domain/calendar";
import { PrefsContext } from "./prefs";
import { buildPatch, isManagedLabel, isNoop } from "./domain/edit";
import { buildTree, progressOf } from "./domain/tree";
import { serializeBody } from "./domain/metadata";
import { parseQuickAdd } from "./domain/quickadd";
import { findIndexTodo, indexBody, INDEX_LABEL, INDEX_TITLE, orderIdsOf } from "./domain/orderIndex";
import { moveInOrder, sortManual } from "./domain/reorder";
import { defaultRemindFor, inputToRemind, remindToInput } from "./domain/reminders";
import { syncWidget, takeWidgetActions } from "./widget";
import { ensureNotificationPermission, reminderStatus, syncReminders } from "./notifications";
import {
  isPlaceholder,
  issueToTodo,
  mergeServer,
  placeholderTodo,
  TRASH_LABEL,
  visibleTodos,
  withPatch,
  withState,
  type Todo,
} from "./domain/todo";
import { GitHubClient, GitHubError, type Repo, type RepoLabel } from "./github/client";
import { LOCAL_REPO, LocalClient, type IssueBackend } from "./local/localClient";
import { loadCache, saveCache } from "./storage/cache";
import { clearOutbox, outboxStore } from "./storage/outbox";
import { clearToken, loadToken, saveToken } from "./storage/secrets";
import {
  isTokenExpired,
  loadRecentRepos,
  loadRepo,
  loadNavBottom,
  loadShowNumber,
  loadSource,
  rememberRepo,
  saveSource,
  type Source,
  loadTokenExpiry,
  parseRepo,
  saveRepo,
  saveNavBottom,
  saveShowNumber,
  saveTokenExpiry,
} from "./storage/settings";
import { TodoRow } from "./components/TodoRow";
import { useBackClose } from "./useBackClose";
import { executeOp } from "./sync/executor";
import { newOpId, placeholdersFromOps, type Op } from "./sync/ops";
import { SyncQueue, type QueueState } from "./sync/queue";

type Stage = "loading" | "login" | "repo" | "list";

function errorText(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 401) return t("Token 无效或已过期");
    if (e.status === 404) return t("找不到仓库,或没有访问权限。若用 GitHub 授权登录,请确认已把应用安装到该仓库");
    if (e.isRateLimited) return t("被限流,请 {n} 秒后再试", { n: e.retryAfter ?? 60 });
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export default function App() {
  useLang(); // re-render everything when the language changes
  const [stage, setStage] = useState<Stage>("loading");
  const [source, setSource] = useState<Source>(loadSource);
  const [token, setToken] = useState<string | null>(null);
  const [repo, setRepo] = useState<Repo | null>(null);
  const [user, setUser] = useState("");
  const [error, setError] = useState("");

  const localClient = useMemo(() => new LocalClient(), []);
  const ghClient = useMemo(() => (token ? new GitHubClient({ token }) : null), [token]);

  useEffect(() => {
    (async () => {
      try {
        let tok = await loadToken();
        const r = loadRepo();
        if (tok && isTokenExpired(loadTokenExpiry())) {
          // Expiring app tokens can't be refreshed without a client secret: sign in again.
          await clearToken();
          saveTokenExpiry(null);
          tok = null;
          setError(t("登录已过期(GitHub 令牌 8 小时有效),请重新登录"));
        }
        setToken(tok);
        setRepo(r);
        if (loadSource() === "local") setStage("list");
        else setStage(!tok ? "login" : !r ? "repo" : "list");
      } catch (e) {
        setError(t("读取凭据失败:{err}", { err: errorText(e) }));
        setStage(loadSource() === "local" ? "list" : "login");
      }
    })();
  }, []);

  const useLocal = () => {
    saveSource("local");
    setSource("local");
    setError("");
    setStage("list");
  };

  const useRepo = (r: Repo) => {
    saveRepo(r);
    rememberRepo(r);
    saveSource("repo");
    setRepo(r);
    setSource("repo");
    setStage("list");
  };

  /** Switch to a repository used before; sign in first when there is no token. */
  const switchRepo = (r: Repo) => {
    setRepo(r);
    saveRepo(r);
    if (token) useRepo(r);
    else {
      saveSource("repo");
      setSource("repo");
      setStage("login");
    }
  };

  const addRepo = () => setStage(token ? "repo" : "login");

  const logout = async () => {
    if (repo) clearOutbox(repo); // pending writes belong to the account that is signing out
    await clearToken();
    saveTokenExpiry(null);
    saveRepo(null);
    setToken(null);
    setRepo(null);
    setUser("");
    useLocal();
  };

  const localMode = source === "local";
  const client: IssueBackend | null = localMode ? localClient : ghClient;
  const activeRepo = localMode ? LOCAL_REPO : repo;

  return (
    <main className="app">
      {error && (
        <div className="banner error" onClick={() => setError("")}>
          {error}
        </div>
      )}
      {stage === "loading" && <p className="muted">{t("加载中…")}</p>}
      {stage === "login" && (
        <>
          <Login
            onDone={(tk, login) => {
              setToken(tk);
              setUser(login);
              setError("");
              if (repo && source === "repo") useRepo(repo);
              else setStage("repo");
            }}
          />
          <button className="link" onClick={useLocal}>{t("先用本地清单")}</button>
        </>
      )}
      {stage === "repo" && ghClient && (
        <>
          <RepoPicker client={ghClient} user={user} onDone={useRepo} onLogout={logout} />
          <button className="link" onClick={() => (loadSource() === "local" ? useLocal() : repo ? useRepo(repo) : useLocal())}>
            {t("取消")}
          </button>
        </>
      )}
      {stage === "list" && client && activeRepo && (
        <TodoList
          key={localMode ? "local" : `${activeRepo.owner}/${activeRepo.name}`}
          client={client}
          repo={activeRepo}
          local={localMode}
          hasToken={!!token}
          onError={setError}
          onUseLocal={useLocal}
          onSwitchRepo={switchRepo}
          onAddRepo={addRepo}
          onLogout={logout}
        />
      )}
    </main>
  );
}

function Login({ onDone }: { onDone: (token: string, login: string) => void }) {
  // Device flow is the default when a GitHub App client ID is configured.
  const [mode, setMode] = useState<"device" | "pat">(GITHUB_CLIENT_ID ? "device" : "pat");
  if (mode === "device" && GITHUB_CLIENT_ID) {
    return <DeviceLogin clientId={GITHUB_CLIENT_ID} onDone={onDone} onUsePat={() => setMode("pat")} />;
  }
  return <PatLogin onDone={onDone} onUseDevice={GITHUB_CLIENT_ID ? () => setMode("device") : undefined} />;
}

function DeviceLogin({
  clientId,
  onDone,
  onUsePat,
}: {
  clientId: string;
  onDone: (token: string, login: string) => void;
  onUsePat: () => void;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "waiting">("idle");
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");
  const signal = useRef({ aborted: false });

  // Stop polling if the screen goes away.
  useEffect(() => {
    const s = signal.current;
    return () => {
      s.aborted = true;
    };
  }, []);

  const start = async () => {
    signal.current = { aborted: false };
    const mine = signal.current;
    setMsg("");
    setPhase("starting");
    try {
      const c = await requestDeviceCode(clientId, { fetch: tauriFetch as typeof fetch });
      if (mine.aborted) return;
      setCode(c);
      setPhase("waiting");
      // Put the code on the clipboard so it can simply be pasted on GitHub's page.
      navigator.clipboard?.writeText(c.userCode).then(() => setCopied(true), () => setCopied(false));
      openUrl(c.verificationUri).catch(() => {
        /* user can open the link manually */
      });
      const t = await pollForToken(clientId, c, { fetch: tauriFetch as typeof fetch, signal: mine });
      const login = await new GitHubClient({ token: t.accessToken }).getViewer();
      await saveToken(t.accessToken);
      saveTokenExpiry(t.expiresIn ? Date.now() + t.expiresIn * 1000 : null);
      onDone(t.accessToken, login);
    } catch (e) {
      if (e instanceof DeviceFlowError && e.kind === "cancelled") return;
      if (!mine.aborted) setMsg(errorText(e));
      setPhase("idle");
      setCode(null);
    }
  };

  const cancel = () => {
    signal.current.aborted = true;
    setPhase("idle");
    setCode(null);
  };

  return (
    <section className="card">
      <h1>{t("开源清单")}</h1>
      {phase !== "waiting" || !code ? (
        <>
          <p className="muted">{t("用 GitHub Issues 当待办。点击后会打开 GitHub,输入验证码完成授权,无需复制 Token。")}</p>
          <button disabled={phase === "starting"} onClick={start}>
            {phase === "starting" ? t("请求中…") : t("用 GitHub 登录")}
          </button>
        </>
      ) : (
        <>
          <p className="muted">{copied ? t("在 GitHub 页面输入下面的验证码并授权(已自动复制,长按输入框粘贴即可):") : t("在 GitHub 页面输入下面的验证码并授权:")}</p>
          <div className="user-code" aria-label={t("验证码")}>{code.userCode}</div>
          <div className="row-actions">
            <button onClick={() => navigator.clipboard?.writeText(code.userCode).then(() => setCopied(true), () => undefined)}>{t("复制验证码")}</button>
            <button onClick={() => openUrl(code.verificationUri).catch(() => undefined)}>{t("打开 GitHub")}</button>
          </div>
          <p className="muted small">
            <span className="spinner dark" aria-hidden /> {t("等待授权中…(验证码 {n} 分钟内有效)", { n: Math.round(code.expiresIn / 60) })}
          </p>
          <button className="link" onClick={cancel}>{t("取消")}</button>
        </>
      )}
      {msg && <p className="error-text">{msg}</p>}
      {phase !== "waiting" && (
        <button className="link" onClick={onUsePat}>{t("改用 Personal Access Token 登录")}</button>
      )}
    </section>
  );
}

function PatLogin({
  onDone,
  onUseDevice,
}: {
  onDone: (token: string, login: string) => void;
  onUseDevice?: () => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const submit = async () => {
    const tok = value.trim();
    if (!tok) return;
    setBusy(true);
    setMsg("");
    try {
      const login = await new GitHubClient({ token: tok }).getViewer();
      await saveToken(tok);
      saveTokenExpiry(null); // PATs carry their own expiry on GitHub's side
      setValue("");
      onDone(tok, login);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h1>{t("开源清单")}</h1>
      <p className="muted">{t("用 GitHub Issues 当待办。请输入 Fine-grained Personal Access Token(只授权一个私有仓库的 Issues 读写)。")}</p>
      <input
        type="password"
        autoComplete="off"
        autoCapitalize="off"
        placeholder="github_pat_…"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button disabled={busy || !value.trim()} onClick={submit}>
        {busy ? t("验证中…") : t("登录")}
      </button>
      {msg && <p className="error-text">{msg}</p>}
      <p className="muted small">{t("Token 保存在系统安全存储中(Android Keystore),不会写入普通文件。")}</p>
      {onUseDevice && (
        <button className="link" onClick={onUseDevice}>{t("改用 GitHub 授权登录")}</button>
      )}
    </section>
  );
}

function RepoPicker({
  client,
  user,
  onDone,
  onLogout,
}: {
  client: GitHubClient;
  user: string;
  onDone: (repo: Repo) => void;
  onLogout: () => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [publicRepo, setPublicRepo] = useState<Repo | null>(null);

  const submit = async () => {
    const r = parseRepo(value);
    if (!r) {
      setMsg(t("格式应为 owner/name"));
      return;
    }
    setBusy(true);
    setMsg("");
    setPublicRepo(null);
    try {
      const { private: isPrivate } = await client.getRepoVisibility(r);
      if (isPrivate) onDone(r);
      else setPublicRepo(r);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h1>{t("选择数据仓库")}</h1>
      {user && <p className="muted">{t("已登录:{user}", { user })}</p>}
      <input
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="owner/name"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button disabled={busy || !value.trim()} onClick={submit}>
        {busy ? t("检查中…") : t("使用该仓库")}
      </button>
      {msg && <p className="error-text">{msg}</p>}
      {publicRepo && (
        <div className="banner warn">
          <strong>{t("{repo} 是公开仓库。", { repo: `${publicRepo.owner}/${publicRepo.name}` })}</strong>
          {t("所有待办都会被任何人看到。建议改用私有仓库。")}
          <button className="danger" onClick={() => onDone(publicRepo)}>
            {t("我了解风险,仍然使用")}
          </button>
        </div>
      )}
      <button className="link" onClick={onLogout}>{t("退出登录")}</button>
    </section>
  );
}

function TodoList({
  client,
  repo,
  local,
  hasToken,
  onError,
  onUseLocal,
  onSwitchRepo,
  onAddRepo,
  onLogout,
}: {
  client: IssueBackend;
  repo: Repo;
  local: boolean;
  hasToken: boolean;
  onError: (msg: string) => void;
  onUseLocal: () => void;
  onSwitchRepo: (r: Repo) => void;
  onAddRepo: () => void;
  onLogout: () => void;
}) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const lang = useLang();
  // The queue is durable: pending writes are stored and resume after a restart.
  // `exec` is re-pointed at the latest closure on every render.
  const exec = useRef<(op: Op) => Promise<void>>(async () => {});
  const queue = useMemo(
    () =>
      new SyncQueue<Op>({
        execute: (op) => exec.current(op),
        store: outboxStore(repo),
        formatError: errorText,
      }),
    [repo],
  );
  const sync = useSyncExternalStore(queue.subscribe, queue.getState);

  // Cached todos plus placeholders for creates that were still pending when the app stopped.
  const [todos, setTodos] = useState<Todo[]>(() => [
    ...placeholdersFromOps(queue.pendingOps(), repo),
    ...loadCache(repo),
  ]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const quickInput = useRef<HTMLInputElement>(null);
  const dockHidden = useDockAutoHide(quickOpen);
  const [showDone, setShowDone] = useState(false);
  const [listFilter, setListFilter] = useState<string | null>(null);
  const [dueFilter, setDueFilter] = useState<DueFilter>("all");
  const [editing, setEditing] = useState<Todo | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [view, setView] = useState<"list" | CalMode>("week");
  const [calDate, setCalDate] = useState(() => new Date());
  const [showNumber, setShowNumber] = useState(loadShowNumber);
  const [navBottom, setNavBottom] = useState(loadNavBottom);
  const [navSlot, setNavSlot] = useState<HTMLElement | null>(null);
  const [repoLabels, setRepoLabels] = useState<RepoLabel[] | null>(null);

  // Android back button closes only the topmost layer (one handler, so layers don't all close
  // at once); the app is left only when nothing is open.
  const topLayer = quickOpen
    ? "quick"
    : searchOpen
    ? "search"
    : labelsOpen
      ? "labels"
      : editing
        ? "editor"
        : drawerOpen
          ? "drawer"
          : view !== "week"
            ? "view"
            : null;
  useBackClose(topLayer !== null, () => {
    if (topLayer === "quick") setQuickOpen(false);
    else if (topLayer === "search") setSearchOpen(false);
    else if (topLayer === "labels") setLabelsOpen(false);
    else if (topLayer === "editor") setEditing(null);
    else if (topLayer === "drawer") setDrawerOpen(false);
    else if (topLayer === "view") setView("week");
  });

  // Opening quick-add puts the cursor in the field, which brings up the keyboard.
  useEffect(() => {
    if (quickOpen) quickInput.current?.focus();
  }, [quickOpen]);

  useEffect(() => {
    queue.resume();
  }, [queue]);

  // Persist whatever is on screen (including optimistic changes) as the cache.
  useEffect(() => saveCache(repo, todos.filter((t) => !isPlaceholder(t))), [repo, todos]);

  const todosRef = useRef(todos);
  todosRef.current = todos;

  // Keep the OS-scheduled reminders in line with the todos (debounced; best-effort).
  useEffect(() => {
    const id = setTimeout(() => {
      void syncReminders(todos);
      void syncWidget(todos);
    }, 800);
    return () => clearTimeout(id);
    // `lang`: the notification texts and the widget are produced natively from texts built here.
  }, [todos, lang]);

  // Coming back to the app is the moment to repair reminders the OS may have dropped meanwhile
  // (e.g. the app was force-stopped, which clears every alarm it owned).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncReminders(todosRef.current);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // What was done on the home-screen widget while the app was closed (ticked off / typed in) is
  // applied when the app opens or comes back to the foreground.
  const widgetApply = useRef<() => Promise<void>>(async () => {});
  widgetApply.current = async () => {
    const a = await takeWidgetActions();
    for (const n of a.done) {
      const t = todosRef.current.find((x) => x.number === n);
      if (t && !t.done && !t.dropped) toggle(t);
    }
    for (const c of a.create) addTitle(c.t, c.d);
    if (a.open !== undefined) {
      const t = todosRef.current.find((x) => x.number === a.open);
      if (t) setEditing(t);
    }
  };
  useEffect(() => {
    void widgetApply.current();
    const onVisible = () => {
      if (document.visibilityState === "visible") void widgetApply.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const loadLabels = useCallback(async () => {
    try {
      setRepoLabels(await client.listLabels(repo));
    } catch (e) {
      onError(errorText(e));
    }
  }, [client, repo, onError]);

  // Labels are needed by the editor and the label manager; fetch them the first time.
  useEffect(() => {
    if ((editing || labelsOpen) && repoLabels === null) void loadLabels();
  }, [editing, labelsOpen, repoLabels, loadLabels]);

  const refresh = useCallback(async () => {
    // Don't overwrite optimistic local changes with a stale server snapshot.
    if (queue.size > 0) return;
    setLoading(true);
    try {
      const { issues } = await client.listIssues(repo);
      if (issues && queue.size === 0) {
        const fresh = issues.map(issueToTodo);
        setTodos((prev) => mergeServer(prev, fresh));
      }
    } catch (e) {
      onError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [client, repo, onError, queue]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // After the queue drains, reconcile with the server once.
  const wasBusy = useRef(false);
  useEffect(() => {
    const busy = sync.pending > 0 || sync.failed !== null;
    if (wasBusy.current && !busy) refresh();
    wasBusy.current = busy;
  }, [sync.pending, sync.failed, refresh]);

  const mutate = (number: number, fn: (t: Todo) => Todo) =>
    setTodos((prev) => prev.map((x) => (x.number === number ? fn(x) : x)));

  exec.current = (op) =>
    executeOp(op, {
      client,
      repo,
      checkpoint: () => queue.update(),
      onCreated: (temp, issue) => mutate(temp, () => issueToTodo(issue)),
      // A response is only shown when nothing else is queued behind it.
      onUpdated: (issue, last) => {
        if (last) mutate(issue.number, () => issueToTodo(issue));
      },
      queueSize: () => queue.size,
    });

  const save = (item: Todo, edit: Parameters<typeof buildPatch>[1]): boolean => {
    const patch = buildPatch(item, edit);
    if (!patch.title) {
      onError(t("标题不能为空"));
      return false;
    }
    if (isNoop(item, patch)) return true;
    mutate(item.number, (x) => withPatch(x, patch));
    queue.enqueue({ id: newOpId(), label: t("保存 #{n}", { n: item.number }), kind: "update", number: item.number, patch });
    if (edit.remind && edit.remind !== item.remind) {
      // Setting a reminder asks for the notification permission (Android 13+), then schedules it.
      void ensureNotificationPermission().then((ok) => {
        if (ok) void syncReminders(todosRef.current);
      });
    }
    return true;
  };

  const add = () => {
    if (!title.trim()) return;
    addTitle(title);
    setTitle("");
  };

  /** Adds a todo from quick-add text; `forceDue` (YYYY-MM-DD) overrides the date (widget). */
  const addTitle = (text: string, forceDue?: string) => {
    const q = parseQuickAdd(text);
    const list = q.list ?? listFilter;
    const labels = [...(list ? [`list:${list}`] : []), ...(q.priority !== undefined ? [`p${q.priority}`] : [])];
    // A todo without a date is attached to the day it was created. In the day / week / month
    // views the day being looked at is used instead, so adding "for Friday" works from there.
    const day = forceDue ?? q.due ?? dayKey(view === "list" || view === "year" ? new Date() : calDate);
    // New todos get a time range: from now until 23:59 of their day (a day already past starts at 00:00).
    const due = day.length === 10 ? `${day}T23:59` : day;
    const start = day.length === 10 && day < dayKey(new Date()) ? `${day}T00:00` : nowInput();
    const body = serializeBody({ due, start }, "");
    const temp = -Date.now();
    setTodos((prev) => [placeholderTodo(temp, q.title, labels, body ?? null), ...prev]);
    queue.enqueue({ id: newOpId(), label: t("添加「{title}」", { title: q.title }), kind: "create", temp, title: q.title, body, labels });
  };

  const toggle = (item: Todo) => {
    const reopen = item.done || item.dropped;
    mutate(item.number, (x) => (reopen ? withState(x, "open", "reopened") : withState(x, "closed", "completed")));
    queue.enqueue({
      id: newOpId(),
      label: reopen ? t("重开 #{n}", { n: item.number }) : t("完成 #{n}", { n: item.number }),
      kind: "update",
      number: item.number,
      patch: reopen ? { state: "open", state_reason: "reopened" } : { state: "closed", state_reason: "completed" },
    });
  };

  const trash = (item: Todo): boolean => {
    if (!confirm(t("删除「{title}」?(会关闭并打上 {label} 标签,可在 GitHub 上恢复)", { title: item.title, label: TRASH_LABEL }))) return false;
    const labels = [...new Set([...item.labels, TRASH_LABEL])];
    mutate(item.number, (x) => withPatch(withState(x, "closed", "not_planned"), { labels }));
    queue.enqueue({
      id: newOpId(),
      label: t("删除 #{n}", { n: item.number }),
      kind: "update",
      number: item.number,
      patch: { state: "closed", state_reason: "not_planned", labels },
    });
    return true;
  };

  const discardFailed = () => {
    queue.discard();
    refresh(); // restore the server's truth
  };

  const parentRef = (p: Todo) => ({ owner: repo.owner, name: repo.name, number: p.number });

  const addSubtask = (parent: Todo, rawTitle: string) => {
    const text = rawTitle.trim();
    if (!text || isPlaceholder(parent)) return;
    const temp = -Date.now();
    setTodos((prev) => [placeholderTodo(temp, text, [], null, parentRef(parent)), ...prev]);
    setExpanded((prev) => new Set(prev).add(parent.number));
    queue.enqueue({
      id: newOpId(),
      label: t("添加子任务「{title}」", { title: text }),
      kind: "subtask",
      temp,
      parentNumber: parent.number,
      title: text,
    });
  };

  const toggleExpanded = (n: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(n)) next.add(n);
      return next;
    });

  const allVisible = visibleTodos(todos);
  const tree = buildTree(allVisible, repo);
  const allLists = [...new Set(allVisible.flatMap((t) => t.lists))].sort();
  const counts = dueCounts(allVisible);
  const hasDue = allVisible.some((t) => t.due);
  // The manual order lives in one housekeeping issue (see domain/orderIndex.ts).
  const orderIds = orderIdsOf(findIndexTodo(todos));
  // One ordering: todos the user has placed by hand follow that order; the rest (new ones) come
  // first in automatic order (priority, date, time).
  const sorter = (list: Todo[]) => sortManual(list, orderIds);
  const shown = sorter(
    tree.top.filter((t) => (!listFilter || t.lists.includes(listFilter)) && matchesDue(t, dueFilter)),
  );
  const filtersActive = listFilter !== null || dueFilter !== "all";
  // The date filter only applies to the list view; the calendar views are organised by date already.
  const summaryActive = listFilter !== null || (dueFilter !== "all" && view === "list");
  const open = shown.filter((t) => !t.done && !t.dropped);
  const closed = shown.filter((t) => t.done || t.dropped);

  // ---- manual ordering: drag a row by its handle -------------------------------------------
  // The list is measured when the drag starts; while dragging, the row under the finger follows
  // it and the rows it passes shift out of the way. On release the whole new order is written
  // to the index issue: exactly one write, whatever the number of todos.
  // Every open todo (top-level and sub-tasks) in the current order; the list being dragged in
  // is a subset of it (a day, a filter, one parent's sub-tasks).
  const fullRef = useRef<number[]>([]);
  fullRef.current = sortManual(
    allVisible.filter((t) => !t.done && !t.dropped),
    orderIds,
  ).map((t) => t.number);
  const dragRef = useRef<{ number: number; startY: number; rects: DOMRect[]; from: number; to: number } | null>(null);
  const [drag, setDrag] = useState<{ list: string; number: number; dy: number; from: number; to: number; height: number } | null>(null);

  const commitReorder = (number: number, targetIndex: number, displayed: number[]) =>
    writeOrder(moveInOrder(fullRef.current, displayed, number, targetIndex));

  /** Stores the order in the index issue (one write, or one create the first time). */
  const writeOrder = (ids: number[]) => {
    const body = indexBody(ids);
    const index = findIndexTodo(todosRef.current);
    if (index) {
      mutate(index.number, (x) => withPatch(x, { body }));
      queue.enqueue({ id: newOpId(), label: t("保存排序"), kind: "update", number: index.number, patch: { body } });
    } else {
      // First manual reorder in this repository: create the (hidden, closed) index issue.
      const temp = -Date.now();
      setTodos((prev) => [placeholderTodo(temp, INDEX_TITLE, [INDEX_LABEL], body), ...prev]);
      queue.enqueue({
        id: newOpId(),
        label: t("创建排序索引"),
        kind: "create",
        temp,
        title: INDEX_TITLE,
        body,
        labels: [INDEX_LABEL],
        closeAfter: true,
      });
    }
  };

  const startDrag = (e: ReactPointerEvent<HTMLElement>, number: number) => {
    // Works in every view: the list being dragged in is the handle's own <ul>.
    const ul = (e.currentTarget as HTMLElement).closest("ul");
    if (!ul) return;
    // The index issue is still being created: a second one must not be queued behind it.
    const idx = findIndexTodo(todosRef.current);
    if (idx && isPlaceholder(idx)) return;
    const list = ul.dataset.list ?? "root";
    const items = Array.from(ul.querySelectorAll<HTMLElement>(":scope > li.item"));
    const from = items.findIndex((li) => Number(li.dataset.num) === number);
    if (from < 0) return;
    e.preventDefault();
    const displayed = items.filter((li) => li.dataset.open).map((li) => Number(li.dataset.num));
    const rects = items.map((li) => li.getBoundingClientRect());
    const state = { number, startY: e.clientY, rects, from, to: from };
    dragRef.current = state;
    setDrag({ list, number, dy: 0, from, to: from, height: rects[from].height + 8 });

    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - state.startY;
      const center = rects[from].top + rects[from].height / 2 + dy;
      let to = 0;
      rects.forEach((r, j) => {
        if (j !== from && r.top + r.height / 2 < center) to++;
      });
      state.to = to;
      setDrag((prev) => (prev ? { ...prev, dy, to } : prev));
    };
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      dragRef.current = null;
      setDrag(null);
      if (ev.type === "pointerup" && state.to !== state.from) commitReorder(number, state.to, displayed);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  /** Visual offset of an open row while a drag is in progress. */
  const dragVisual = (index: number, number: number, list: string) => {
    if (!drag || drag.list !== list) return undefined;
    if (number === drag.number) return { offset: drag.dy, active: true };
    const j = index < drag.from ? index : index - 1; // index among the other rows
    if (drag.to > drag.from && j >= drag.from && j < drag.to) return { offset: -drag.height, active: false };
    if (drag.to < drag.from && j >= drag.to && j < drag.from) return { offset: drag.height, active: false };
    return { offset: 0, active: false };
  };

  const row = (t: Todo, index = -1) => (
    <TodoRow
      key={t.number}
      todo={t}
      kids={sorter(tree.childrenOf(t.number))}
      expanded={expanded.has(t.number)}
      index={index}
      dragVisual={dragVisual}
      onDragStart={startDrag}
      onExpand={toggleExpanded}
      onToggle={toggle}
      onOpen={setEditing}
    />
  );

  return (
    <PrefsContext.Provider value={{ showNumber }}>
    <PullToRefresh onRefresh={refresh} busy={loading}>
      {summaryActive && (
        <div className="active-filters">
          <span className="muted small">{t("筛选:")}</span>
          {listFilter && <span className="chip on small-chip">{listFilter}</span>}
          {dueFilter !== "all" && view === "list" && (
            <span className="chip on small-chip">{dueOptions().find(([k]) => k === dueFilter)?.[1]}</span>
          )}
          <button
            className="link"
            onClick={() => {
              setListFilter(null);
              setDueFilter("all");
            }}
          >
            {t("清除")}
          </button>
        </div>
      )}

      {view === "list" ? (
        <>
          <ul className="todos">
            {open.map((t, i) => row(t, i))}
          </ul>
          {!loading && open.length === 0 && <p className="muted center">{t("没有待办 🎉")}</p>}

          {closed.length > 0 && (
            <>
              <DoneDivider count={closed.length} open={showDone} onToggle={() => setShowDone((v) => !v)} />
              {showDone && <ul className="todos done">{closed.map((t) => row(t))}</ul>}
            </>
          )}
        </>
      ) : (
        <CalendarView
          mode={view}
          date={calDate}
          todos={listFilter ? allVisible.filter((t) => t.lists.includes(listFilter)) : allVisible}
          onMode={setView}
          onDate={setCalDate}
          onOpen={setEditing}
          onToggle={toggle}
          sort={sorter}
          dragVisual={dragVisual}
          onDragStart={startDrag}
          kidsOf={(n) => sorter(tree.childrenOf(n))}
          navSlot={navBottom ? navSlot : null}
          showDone={showDone}
          onToggleDone={() => setShowDone((v) => !v)}
          expanded={expanded}
          onExpand={toggleExpanded}
        />
      )}

      <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <SourceSheet
        open={sourceOpen}
        onClose={() => setSourceOpen(false)}
        local={local}
        repo={repo}
        hasToken={hasToken}
        onUseLocal={() => {
          setSourceOpen(false);
          onUseLocal();
        }}
        onSwitchRepo={(r) => {
          setSourceOpen(false);
          onSwitchRepo(r);
        }}
        onAddRepo={() => {
          setSourceOpen(false);
          onAddRepo();
        }}
        onLogout={() => {
          setSourceOpen(false);
          onLogout();
        }}
      />
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        repo={repo}
        lists={allLists}
        listFilter={listFilter}
        onList={setListFilter}
        hasDue={hasDue}
        dueFilter={dueFilter}
        onDue={setDueFilter}
        counts={counts}
        onResetOrder={() => {
          if (confirm(t("清除所有手动排序?"))) writeOrder([]);
        }}
        showNumber={showNumber}
        onShowNumber={(on) => {
          setShowNumber(on);
          saveShowNumber(on);
        }}
        navBottom={navBottom}
        onNavBottom={(on) => {
          setNavBottom(on);
          saveNavBottom(on);
        }}
        onOpenLabels={() => {
          setDrawerOpen(false);
          setLabelsOpen(true);
        }}
        local={local}
        onChangeRepo={() => {
          setDrawerOpen(false);
          setSourceOpen(true);
        }}
        onAbout={() => setAboutOpen(true)}
      />

      {editing && (
        <Editor
          todo={editing}
          knownLists={allLists}
          repoLabels={repoLabels}
          subtasks={tree.childrenOf(editing.number)}
          onAddSubtask={(t) => addSubtask(editing, t)}
          onCancel={() => setEditing(null)}
          onDelete={() => {
            if (trash(editing)) setEditing(null);
          }}
          onSave={(edit) => {
            if (save(editing, edit)) setEditing(null);
          }}
        />
      )}

      {searchOpen && (
        <SearchSheet
          todos={allVisible}
          onClose={() => setSearchOpen(false)}
          onOpen={(t) => {
            setSearchOpen(false);
            setEditing(t);
          }}
        />
      )}

      {labelsOpen && (
        <LabelManager
          client={client}
          repo={repo}
          labels={repoLabels}
          onReload={loadLabels}
          onChanged={refresh}
          formatError={errorText}
          onClose={() => setLabelsOpen(false)}
        />
      )}

      {/* Everything the thumb needs lives in one bottom dock: sync status, quick-add, app bar. */}
      <div className={`dock${dockHidden ? " hidden" : ""}`}>
        <StatusBar local={local} state={sync} onRetry={() => queue.retry()} onDiscard={discardFailed} />
        {quickOpen && (
          <form
            className="add"
            onSubmit={(e) => {
              e.preventDefault();
              add();
              // Stay open for the next one, and keep the keyboard up.
              quickInput.current?.focus();
            }}
          >
            <input
              ref={quickInput}
              autoFocus
              enterKeyHint="done"
              placeholder={t("添加待办… 如:写报告 明天 !p1 #work")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button disabled={!title.trim()}>{t("添加")}</button>
            <button type="button" className="icon" onClick={() => setQuickOpen(false)} aria-label={t("关闭快速新增")}>
              ✕
            </button>
          </form>
        )}
        {navBottom && view !== "list" && <div className="dock-nav" ref={setNavSlot} />}
        <ViewTabs view={view} onView={setView} />
        <div className="dock-bar">
          <button className="dock-title" onClick={() => setSourceOpen(true)} aria-label={t("切换清单")}>
            <b>{t("清单")} ▾</b>
            <span className="muted small">{local ? t("本地") : `${repo.owner}/${repo.name}`}</span>
          </button>
          <button className={`bar-btn${loading ? " spin" : ""}`} onClick={refresh} disabled={loading} aria-label={t("刷新")}>
            <RefreshIcon />
          </button>
          <button className="bar-btn" onClick={() => setSearchOpen(true)} aria-label={t("搜索")}>
            <SearchIcon />
          </button>
          <button className="bar-btn" onClick={() => setQuickOpen(true)} aria-label={t("新增待办")}>
            <PlusIcon />
          </button>
          <button className="bar-btn menu" onClick={() => setDrawerOpen(true)} aria-label={t("筛选与设置")}>
            <MenuIcon />
            {filtersActive && <i className="fab-dot" />}
          </button>
        </div>
      </div>
    </PullToRefresh>
    </PrefsContext.Provider>
  );
}

const viewTabs = (): ["list" | CalMode, ReactNode][] => [
  ["year", t("年")],
  ["month", t("月")],
  ["week", t("周")],
  ["day", t("日")],
  ["list", <ListIcon key="i" />],
];

/** The view switcher above the bottom bar: year, month, week, day, list. */
function ViewTabs({ view, onView }: { view: "list" | CalMode; onView: (v: "list" | CalMode) => void }) {
  return (
    <div className="seg" role="tablist">
      {viewTabs().map(([key, label]) => (
        <button key={key} role="tab" aria-selected={view === key} className={view === key ? "on" : ""} onClick={() => onView(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Hides the bottom dock while the list is scrolled down and brings it back on the slightest
 * scroll up (or at the top). `keep` pins it visible, e.g. while quick-add is open.
 */
function useDockAutoHide(keep: boolean): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - last;
      if (y < 24 || dy < -6) setHidden(false);
      else if (dy > 6) setHidden(true);
      if (Math.abs(dy) > 6) last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return hidden && !keep;
}

/** One line in the menu telling whether reminders are working (read when the menu opens). */
function ReminderStatusLine({ open }: { open: boolean }) {
  // `open` only forces a re-render each time the menu is opened, so the status is fresh.
  void open;
  const s = reminderStatus();
  const when = s.at ? new Date(s.at).toLocaleTimeString(getLang() === "zh" ? "zh-CN" : "en-GB", { hour12: false }) : "";
  if (s.at === 0) return <p className="muted small">{t("尚未同步提醒。")}</p>;
  if (s.state === "ok") return <p className="muted small">{t("已登记 {n} 条未来的提醒(最近同步 {when})。", { n: s.scheduled, when })}</p>;
  if (s.state === "no-permission") {
    return <p className="error-text small">{t("通知权限未授予,提醒不会弹出。请在系统设置里允许本应用的通知。")}</p>;
  }
  if (s.state === "unsupported") return <p className="muted small">{t("当前平台不支持定时提醒。")}</p>;
  return <p className="error-text small">{t("提醒登记失败({when}):{err}", { when, err: s.error ?? "" })}</p>;
}

const dueOptions = (): [DueFilter, string][] => [
  ["all", t("全部日期")],
  ["overdue", t("逾期")],
  ["today", t("今天")],
  ["week", t("7天内")],
];

function Drawer({
  open,
  onClose,
  repo,
  lists,
  listFilter,
  onList,
  hasDue,
  dueFilter,
  onDue,
  counts,
  onResetOrder,
  showNumber,
  onShowNumber,
  navBottom,
  onNavBottom,
  onOpenLabels,
  local,
  onChangeRepo,
  onAbout,
}: {
  open: boolean;
  onClose: () => void;
  repo: Repo;
  lists: string[];
  listFilter: string | null;
  onList: (l: string | null) => void;
  hasDue: boolean;
  dueFilter: DueFilter;
  onDue: (f: DueFilter) => void;
  counts: { overdue: number; today: number; week: number };
  onResetOrder: () => void;
  showNumber: boolean;
  onShowNumber: (on: boolean) => void;
  navBottom: boolean;
  onNavBottom: (on: boolean) => void;
  onOpenLabels: () => void;
  local: boolean;
  onChangeRepo: () => void;
  onAbout: () => void;
}) {
  const touch = useRef<{ x: number; y: number } | null>(null);

  return (
    <>
      <div className={`drawer-backdrop${open ? " open" : ""}`} onClick={onClose} />
      <aside
        className={`drawer${open ? " open" : ""}`}
        aria-hidden={!open}
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const s = touch.current;
          touch.current = null;
          if (!s) return;
          const dx = e.changedTouches[0].clientX - s.x;
          const dy = e.changedTouches[0].clientY - s.y;
          // Swipe right to push the drawer back off-screen.
          if (dx > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) onClose();
        }}
      >
        <header className="drawer-head">
          <h2>{t("筛选与设置")}</h2>
          <button className="icon" onClick={onClose} aria-label={t("关闭")}>✕</button>
        </header>

        <section>
          <h3>{t("语言")}</h3>
          <div className="chips wrap">
            <button className={getLang() === "zh" ? "chip on" : "chip"} onClick={() => setLang("zh")}>中文</button>
            <button className={getLang() === "en" ? "chip on" : "chip"} onClick={() => setLang("en")}>English</button>
          </div>
        </section>

        <section>
          <button className="ghost-btn" onClick={onResetOrder}>{t("清除手动排序")}</button>
        </section>

        <section>
          <h3>{t("显示")}</h3>
          <label className="check">
            <input type="checkbox" checked={showNumber} onChange={(e) => onShowNumber(e.target.checked)} />
            {t("显示 issue 编号(#12)")}
          </label>
          <label className="check">
            <input type="checkbox" checked={navBottom} onChange={(e) => onNavBottom(e.target.checked)} />
            {t("日期导航栏放在下方")}
          </label>
        </section>

        <section>
          <h3>{t("清单")}</h3>
          <div className="chips wrap">
            <button className={listFilter === null ? "chip on" : "chip"} onClick={() => onList(null)}>{t("全部")}</button>
            {lists.map((l) => (
              <button key={l} className={listFilter === l ? "chip on" : "chip"} onClick={() => onList(l)}>
                {l}
              </button>
            ))}
          </div>
          {lists.length === 0 && <p className="muted small">{t("还没有清单。添加待办时写 #名称 即可创建。")}</p>}
        </section>

        <section>
          <h3>{t("日期")}</h3>
          {hasDue ? (
            <div className="chips wrap">
              {dueOptions().map(([key, label]) => (
                <button
                  key={key}
                  className={`chip${dueFilter === key ? " on" : ""}${key === "overdue" && counts.overdue > 0 ? " alert" : ""}`}
                  onClick={() => onDue(key)}
                >
                  {key === "all" ? label : `${label} ${counts[key]}`}
                </button>
              ))}
            </div>
          ) : (
            <p className="muted small">{t("还没有带截止日期的待办。")}</p>
          )}
        </section>

        <section>
          <h3>{t("标签")}</h3>
          <button className="ghost-btn" onClick={onOpenLabels}>{t("标签管理…")}</button>
        </section>

        <section>
          <h3>{t("提醒")}</h3>
          <ReminderStatusLine open={open} />
        </section>

        <section className="account">
          <h3>{t("账号")}</h3>
          <p className="muted small">{local ? t("本地(仅保存在本机)") : `${repo.owner}/${repo.name}`}</p>
          <div className="account-row">
            <button className="ghost-btn" onClick={onChangeRepo}>{t("切换清单")}</button>
            <button className="bar-btn about-btn" onClick={onAbout} aria-label={t("关于 OpenTODO")}>
              <InfoIcon />
            </button>
          </div>
        </section>
      </aside>
    </>
  );
}

function SourceSheet({
  open,
  onClose,
  local,
  repo,
  hasToken,
  onUseLocal,
  onSwitchRepo,
  onAddRepo,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  local: boolean;
  repo: Repo;
  hasToken: boolean;
  onUseLocal: () => void;
  onSwitchRepo: (r: Repo) => void;
  onAddRepo: () => void;
  onLogout: () => void;
}) {
  useBackClose(open, onClose);
  if (!open) return null;
  const recent = loadRecentRepos();
  const same = (r: Repo) => !local && r.owner === repo.owner && r.name === repo.name;
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose}>
      <aside className="sheet source-sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{t("切换清单")}</h2>
        <button className={`source-item${local ? " on" : ""}`} onClick={local ? onClose : onUseLocal}>
          <b>{t("本地")}</b>
          <span className="muted small">{t("只保存在本机,无需登录")}</span>
        </button>
        {recent.map((r) => (
          <button
            key={`${r.owner}/${r.name}`}
            className={`source-item${same(r) ? " on" : ""}`}
            onClick={() => (same(r) ? onClose() : onSwitchRepo(r))}
          >
            <b>{r.owner}/{r.name}</b>
            <span className="muted small">{t("GitHub 仓库(同步)")}</span>
          </button>
        ))}
        <button className="ghost-btn" onClick={onAddRepo}>{hasToken ? t("添加仓库…") : t("连接 GitHub 仓库…")}</button>
        {hasToken && <button className="ghost-btn danger-text" onClick={onLogout}>{t("退出登录")}</button>}
      </aside>
      </div>
    </>
  );
}

function PullToRefresh({
  onRefresh,
  busy,
  children,
}: {
  onRefresh: () => void | Promise<void>;
  busy: boolean;
  children: ReactNode;
}) {
  const THRESHOLD = 70;
  const start = useRef<{ x: number; y: number } | null>(null);
  const [pull, setPull] = useState(0);

  const reset = () => {
    start.current = null;
    setPull(0);
  };

  return (
    <div
      onTouchStart={(e) => {
        // Only begin when the page is scrolled to the very top.
        if (window.scrollY > 0 || e.touches.length !== 1) return;
        // Gestures that start in the dock, the editor or the drawer are not "pull to refresh".
        if ((e.target as HTMLElement).closest?.(".dock, .sheet, .drawer")) return;
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchMove={(e) => {
        const s = start.current;
        if (!s) return;
        const dy = e.touches[0].clientY - s.y;
        const dx = e.touches[0].clientX - s.x;
        if (dy <= 0 || Math.abs(dx) > dy) {
          if (pull !== 0) setPull(0);
          return;
        }
        setPull(Math.min(110, dy * 0.5));
      }}
      onTouchEnd={() => {
        const fire = pull >= THRESHOLD * 0.6;
        reset();
        if (fire && !busy) void onRefresh();
      }}
      onTouchCancel={reset}
    >
      <div className="ptr" style={{ height: busy ? 36 : pull }} aria-hidden>
        {busy ? t("刷新中…") : pull >= THRESHOLD * 0.6 ? t("松开刷新") : pull > 8 ? t("下拉刷新") : ""}
      </div>
      {children}
    </div>
  );
}

function Editor({
  todo,
  knownLists,
  repoLabels,
  subtasks,
  onAddSubtask,
  onCancel,
  onDelete,
  onSave,
}: {
  todo: Todo;
  knownLists: string[];
  /** The repository's labels, or null while they are still loading. */
  repoLabels: RepoLabel[] | null;
  subtasks: Todo[];
  onAddSubtask: (title: string) => void;
  onCancel: () => void;
  onDelete: () => void;
  onSave: (edit: Parameters<typeof buildPatch>[1]) => void;
}) {
  const [title, setTitle] = useState(todo.title);
  const [text, setText] = useState(todo.text);
  const [priority, setPriority] = useState<string>(todo.priority === undefined ? "" : String(todo.priority));
  // Due is one date-time field like `start`; 00:00 means "this day, no particular time".
  const [dueDT, setDueDT] = useState(todo.due ? (todo.due.length > 10 ? todo.due.slice(0, 16) : `${todo.due}T00:00`) : "");
  const due = dueDT.slice(0, 10);
  const [remind, setRemind] = useState(remindToInput(todo.remind));
  const [start, setStart] = useState(todo.start ?? "");
  const [lists, setLists] = useState(todo.lists.join(", "));
  // The list field is comma separated text; the buttons under it add / remove single names.
  const listNames = lists.split(/[,，]/).map((l) => l.trim()).filter(Boolean);
  const toggleList = (name: string) =>
    setLists((listNames.includes(name) ? listNames.filter((l) => l !== name) : [...listNames, name]).join(", "));
  // Free-form labels currently on the todo. Starts from what it has, so labels the repository
  // list doesn't know about (or hasn't loaded yet) are never dropped by accident.
  const [tags, setTags] = useState<string[]>(todo.otherLabels);
  const [sub, setSub] = useState("");

  const toggleTag = (name: string) =>
    setTags((prev) => (prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]));

  const submit = () => {
    // 00:00 stores just the date. Keep the stored value (seconds, offset) when nothing changed.
    const composed = !dueDT ? "" : dueDT.endsWith("T00:00") ? due : dueDT;
    const unchanged =
      todo.due !== undefined &&
      (composed.length === 10 ? todo.due.length === 10 && todo.due === composed : todo.due.slice(0, 16) === composed);
    const keepDue = unchanged ? todo.due : composed;
    // Likewise keep the stored reminder untouched unless the picker value changed.
    const keepRemind = remind === remindToInput(todo.remind) ? todo.remind : inputToRemind(remind);
    const tagsChanged = tags.length !== todo.otherLabels.length || tags.some((t) => !todo.otherLabels.includes(t));
    onSave({
      title,
      text,
      priority: priority === "" ? undefined : Number(priority),
      due: keepDue || undefined,
      remind: keepRemind,
      start: start || undefined,
      lists: lists.split(/[,，]/),
      // Only send tags when they were edited, so an untouched edit never rewrites labels.
      tags: tagsChanged ? tags : undefined,
    });
  };

  const tagChoices = (repoLabels ?? []).filter((l) => !isManagedLabel(l.name));
  const unknownTags = tags.filter((t) => !tagChoices.some((l) => l.name === t));

  const addSub = () => {
    if (!sub.trim()) return;
    onAddSubtask(sub);
    setSub("");
  };

  const live = subtasks.filter((s) => !s.trashed);
  const prog = progressOf(todo, subtasks);

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{t("编辑 #{n}", { n: todo.number })}</h2>
        <label>{t("标题")}<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>{t("备注(Markdown)")}<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="grid2">
          <label>
            {t("优先级")}
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="">{t("无")}</option>
              <option value="0">{t("P0 最高")}</option>
              <option value="1">P1</option>
              <option value="2">P2</option>
              <option value="3">{t("P3 最低")}</option>
            </select>
          </label>
        </div>
        <label>
          <span className="label-row">
            {t("开始时间")}
            {start && (
              <button type="button" className="link" onClick={() => setStart("")}>
                {t("清除")}
              </button>
            )}
          </span>
          <input
            type="datetime-local"
            value={start}
            max={dueDT || undefined}
            // An empty field starts at the current date and time instead of a blank picker.
            onFocus={() => !start && setStart(nowInput())}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          <span className="label-row">
            {t("截止时间")}
            {dueDT && (
              <button type="button" className="link" onClick={() => setDueDT("")}>
                {t("清除")}
              </button>
            )}
          </span>
          <input
            type="datetime-local"
            value={dueDT}
            min={start || undefined}
            // An empty field starts at the end of today (23:59).
            onFocus={() => !dueDT && setDueDT(endOfDayInput())}
            onChange={(e) => setDueDT(e.target.value)}
          />
          <small className="muted">{t("时间选 00:00 表示只按日期,不指定具体时刻;开始到截止就是这条待办的时间段。")}</small>
        </label>
        <label>
          {t("提醒")}
          <div className="remind-row">
            <input type="datetime-local" value={remind} onChange={(e) => setRemind(e.target.value)} />
            {due && (
              <button type="button" className="chip small-chip" onClick={() => setRemind(defaultRemindFor(due, start))}>
                {start ? t("开始时") : t("截止日 09:00")}
              </button>
            )}
            {remind && (
              <button type="button" className="chip small-chip" onClick={() => setRemind("")}>
                {t("清除")}
              </button>
            )}
          </div>
          {remind && (
            <small className="muted">
              {t("提醒由系统闹钟触发。部分手机(如 ColorOS)在多任务界面划掉应用会强制停止并清除提醒,请在多任务界面锁定本应用,或在系统设置里允许它自启动 / 后台运行。")}
            </small>
          )}
        </label>
        <label>
          {t("清单(逗号分隔)")}
          <input value={lists} placeholder={knownLists.join(", ") || "work, home"} onChange={(e) => setLists(e.target.value)} />
          {knownLists.length > 0 && (
            <div className="chips wrap">
              {knownLists.map((l) => (
                <button key={l} type="button" className={listNames.includes(l) ? "chip on" : "chip"} onClick={() => toggleList(l)}>
                  {l}
                </button>
              ))}
            </div>
          )}
        </label>
        <div className="tags">
          <div className="subtasks-head">{t("标签")}</div>
          {repoLabels === null ? (
            <p className="muted small">{t("加载标签…")}</p>
          ) : tagChoices.length === 0 && unknownTags.length === 0 ? (
            <p className="muted small">{t('仓库里还没有标签,可在菜单的"标签管理"里创建。')}</p>
          ) : (
            <div className="chips wrap">
              {tagChoices.map((l) => (
                <button
                  key={l.name}
                  type="button"
                  className={tags.includes(l.name) ? "chip on" : "chip"}
                  style={tags.includes(l.name) ? undefined : { borderColor: `#${l.color}` }}
                  onClick={() => toggleTag(l.name)}
                >
                  {l.name}
                </button>
              ))}
              {unknownTags.map((name) => (
                <button key={name} type="button" className="chip on" onClick={() => toggleTag(name)}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>

        {!todo.parent && (
          <div className="subtasks">
            <div className="subtasks-head">
              {t("子任务")}{prog && <span className="muted small"> · {t("已完成 {done}/{total}", { done: prog.done, total: prog.total })}</span>}
            </div>
            {prog && (
              <div className="bar-track" aria-hidden>
                <div className="bar-fill" style={{ width: `${(prog.done / prog.total) * 100}%` }} />
              </div>
            )}
            <ul className="sublist">
              {live.map((s) => (
                <li key={s.number} className={s.done ? "closed" : undefined}>
                  <span className={`tick${s.done ? " on" : ""}`} aria-hidden>{s.done ? "✓" : ""}</span> {s.title}
                  {isPlaceholder(s) && <span className="muted small"> {t("同步中…")}</span>}
                </li>
              ))}
            </ul>
            <div className="add">
              <input
                placeholder={t("添加子任务…")}
                value={sub}
                onChange={(e) => setSub(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addSub();
                }}
              />
              <button disabled={!sub.trim()} onClick={addSub}>{t("添加")}</button>
            </div>
          </div>
        )}

        {todo.assignees.length > 0 && <p className="muted small">{t("指派给:{names}(不会被修改)", { names: `@${todo.assignees.join(", @")}` })}</p>}
        <div className="sheet-actions">
          <button className="link danger-text" onClick={onDelete}>{t("删除")}</button>
          <button className="link" onClick={onCancel}>{t("取消")}</button>
          <a className="link" href={todo.url} target="_blank" rel="noreferrer">{t("在 GitHub 打开")}</a>
          <button disabled={!title.trim()} onClick={submit}>{t("保存")}</button>
        </div>
      </div>
    </div>
  );
}

function StatusBar({
  local,
  state,
  onRetry,
  onDiscard,
}: {
  local: boolean;
  state: QueueState;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  // Briefly confirm "已同步" after the queue drains.
  const [justSynced, setJustSynced] = useState(false);
  const seen = useRef(state.completed);
  useEffect(() => {
    if (state.completed === seen.current) return;
    seen.current = state.completed;
    if (state.pending === 0 && !state.failed) {
      setJustSynced(true);
      const id = setTimeout(() => setJustSynced(false), 1800);
      return () => clearTimeout(id);
    }
    setJustSynced(false);
  }, [state.completed, state.pending, state.failed]);

  if (state.failed) {
    return (
      <div className="status failed" role="status">
        <span className="status-text">
          {t("同步失败:{label}", { label: state.failed.label })}
          <small>{state.failed.error}</small>
        </span>
        <button onClick={onRetry}>{t("重试")}</button>
        <button className="ghost" onClick={onDiscard}>{t("放弃")}</button>
      </div>
    );
  }
  // Local todos are saved instantly: nothing to report about syncing.
  if (local) return null;
  if (state.pending > 0) {
    return (
      <div className="status busy" role="status">
        <span className="spinner" aria-hidden />
        <span className="status-text">{t("同步中…")}{state.pending > 1 ? t("(剩余 {n} 项)", { n: state.pending }) : ""}</span>
      </div>
    );
  }
  if (justSynced) {
    return (
      <div className="status ok" role="status">
        <span className="status-text">{t("✓ 已同步")}</span>
      </div>
    );
  }
  return null;
}
