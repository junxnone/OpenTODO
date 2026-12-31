# 02 技术架构

> 本文含原始设计与当前实现;"当前实现"小节标明了与原设计不同的地方(如本地存储暂用 localStorage 而非 SQLite)。进度见 [05-progress.md](05-progress.md)。

## 推荐技术栈

- 壳:Tauri 2(Rust 后端 + WebView 前端),同一套代码覆盖桌面和 Android
- 前端:React + TypeScript + Vite
- 本地存储:SQLite
- 网络:GitHub REST API 为主,Projects v2 用 GraphQL
- 凭据:系统凭据库(Windows Credential Manager / macOS Keychain / Android Keystore)

## 分层

```
┌──────────────────────────────────────────┐
│ UI (React)                               │
│ 列表 / 详情 / 筛选 / 设置 / 看板          │
├──────────────────────────────────────────┤
│ 业务层 (TS)                              │
│ Todo 模型 · 元数据解析/序列化 · 视图查询   │
├──────────────────────────────────────────┤
│ 同步引擎                                 │
│ 操作队列 · ETag/增量 · 冲突处理 · 限速退避 │
├───────────────────┬──────────────────────┤
│ GitHub 适配层     │ 本地存储 (SQLite)    │
│ REST / GraphQL    │ todos · queue · meta │
└───────────────────┴──────────────────────┘
        │                         │
   GitHub Issues             系统凭据库
```

要点:

- UI 只依赖业务层;业务层只依赖"存储接口"和"远程接口",便于测试与替换。
- GitHub 适配层是唯一接触 GitHub 的地方,限速、重试、分页、过滤 PR 都封装在这里。
- 所有写操作先写本地并入队,再由同步引擎推送(本地优先)。

## 数据模型

### Todo(本地表 `todos`)

| 字段 | 类型 | 来源 |
|---|---|---|
| `id` | 本地 UUID | 本地生成 |
| `issue_number` | int,可空 | GitHub(未同步时为空) |
| `repo` | text | `owner/name` |
| `title` | text | issue title |
| `body` | text | 正文去掉元数据块后的部分 |
| `state` | open/closed | issue state |
| `state_reason` | text | completed / not_planned |
| `labels` | json | issue labels |
| `priority` | int,可空 | `p0`~`p3` 标签 |
| `due` | datetime,可空 | 元数据 |
| `order` | real,可空 | 元数据 |
| `parent_number` | int,可空 | Sub-issues |
| `etag` | text | 最近一次响应 |
| `remote_updated_at` | datetime | issue `updated_at` |
| `dirty` | bool | 有未同步的本地修改 |

### 操作队列(表 `outbox`)

`id, todo_id, op(create/update/close/reopen/comment), payload, base_updated_at, attempts, next_retry_at`

### 元数据表 `meta`

最近同步时间、仓库 ETag、`since` 游标等。

## 元数据格式

放在 issue 正文**最开头**的 HTML 注释里,网页上渲染时不可见,用户编辑正文时不易误删:

```markdown
<!--todogh
start: 2026-12-31T09:00
due: 2026-12-31T15:00:00+08:00
remind: 2026-12-31T08:50:00+08:00
v: 1
-->

这里是正常的 Markdown 备注。
```

字段:`due`(日期或日期时间)、`start`(本地日期时间,时间段的开始)、`remind`(提醒时间);`order` 为旧版每条待办的排序键,现已改用索引 issue,编辑时会被清除。

规则:

- 用 `v` 标记版本,方便以后升级。
- 解析失败时视为"无元数据",保留原正文,不抛错,不覆盖用户内容。
- 写回时只改注释块,不改其余正文。
- 字段保持少而简单,能放进标签的(如优先级)就用标签,不放元数据。

## 同步与冲突

**拉取**

1. 对仓库调用 issues 列表接口,带 `If-None-Match`(ETag)与 `since`。
2. 304 时不消耗配额,直接结束。
3. 对返回条目:过滤 Pull Request;解析元数据;按 `issue_number` 合并到本地。
4. 本地 `dirty` 的条目不被直接覆盖,进入冲突判断。

**推送**

1. 按顺序取出 `outbox`,逐条调用对应 API。
2. 更新前比较远端 `updated_at` 与操作的 `base_updated_at`。
3. 一致则直接提交;不一致则进入冲突处理。
4. 创建内容类请求加节流(次级限速),失败按 `Retry-After` 或指数退避重试。

**当前实现(M1,乐观更新)**

- 所有写操作先改本地状态,界面立即响应,再作为 Job 进入 `SyncQueue`(`src/sync/queue.ts`)。
- 队列严格串行:保证同一 issue 的操作顺序,也避免短时间并发写触发次级限速。
- 某个 Job 失败时队列暂停(后续操作可能依赖它),状态栏提示,用户可"重试"或"放弃"。放弃会清空队列并从服务器重新拉取,以服务器为准。
- 服务器响应只在"队列里没有其他待处理操作"时才覆盖本地副本,避免旧响应冲掉后面的乐观修改。
- 队列非空时不执行刷新;队列清空后自动做一次对账刷新。
- 新建中的待办用负数编号占位,创建成功前不可编辑、勾选或删除。
- 局限:队列在内存里,应用被杀时未同步的修改会丢失;M3 改为持久化 outbox。

**冲突策略**

- 默认 last-write-wins,但若同一字段都被改过,标记为冲突并提示用户选择。
- 不同字段的修改尽量自动合并(如本地改标题、远端改标签)。
- 关闭状态以较新的操作为准。

**轮询间隔**

- 前台:30~60 秒,窗口失焦后降频。
- Android 后台:WorkManager 周期任务(系统最短约 15 分钟,不保证准时)。

## 认证与凭据

| 阶段 | 方式 |
|---|---|
| M1 | Fine-grained PAT,仅授权指定仓库的 Issues 读写 |
| M2 | OAuth Device Flow(无需内嵌 client secret) |
| 存储 | 系统凭据库,不写入明文文件或 localStorage |

- 日志中不得输出 token。
- 仓库创建与选择时,检查是否私有;公开仓库需强提示。

## 平台策略:Android 优先,桌面验证,兼容 iOS

- 前端、业务层、同步引擎全部用 TS,Android、iOS、桌面共用。
- **Android 是主平台**;桌面用于开发期快速验证 UI 和同步逻辑。
- 平台差异统一抽象为接口,由 Rust 侧的 Tauri command 或插件实现:

| 能力 | 接口 | Android | iOS | 桌面 |
|---|---|---|---|---|
| 凭据存储 | `SecretStore` | Keystore | Keychain | 系统凭据库 |
| 本地通知 | `Notifier` | 通知渠道 | UNUserNotification | 系统通知 |
| 后台同步 | `BackgroundSync` | WorkManager | BGTaskScheduler(受限) | app 运行时定时器 |
| 托盘 / 全局快捷键 | `DesktopShell` | 不适用 | 不适用 | 可选 |

- 业务层不得直接引用任何平台 API,只依赖上述接口,以便切换实现或兼容 iOS。
- UI 从 M1 起按移动端优先的响应式布局设计,桌面端是放大版而不是另一套。

## 多人兼容设计

- 拉取时保留 `assignee`、他人评论、未知标签;写回时只修改本应用管理的字段(标题、正文、已知标签、元数据块)。
- 元数据只存与个人无关的字段;个人偏好存本地。
- 后续多人场景下,同一仓库通过 GitHub 协作者权限共享,无需更换数据模型。

## 当前实现(与原设计的差异)

- **后端抽象**:界面只依赖 `IssueBackend`(`src/local/localClient.ts` 里的类型,即 GitHub 客户端的一个子集)。`GitHubClient` 连仓库;`LocalClient` 把同样的接口实现在本机存储上,所以**本地模式与仓库模式走同一套代码**(乐观更新、队列、视图)。
- **本地存储**:缓存、持久化队列(outbox)、设置都用 localStorage;凭据用系统密钥库(Android Keystore,`tauri-plugin-keyring-store`)。待办规模到数千条再考虑换 SQLite,接口隔离在 `src/storage/`。
- **手动排序**:仓库里一条带 `todogh:index` 标签、创建后即关闭的隐藏 issue,正文 `ids: 13,1,18,…` 保存全局顺序;一次拖动只写 1 次。列表、搜索、日历都隐藏它。
- **提醒与桌面插件**(Android 原生,位于 `src-tauri/gen/android/app/src/main/java/com/opentodo/app/`,通过一个内嵌的 Tauri 插件 `reminders` 与前端通信,命令:schedule / cancel / pending / widget / widgetActions):
  - `Reminders.kt`:`setAlarmClock` 精确闹钟 + SharedPreferences 备份,开机 / 更新后恢复;
  - `WeekWidget.kt`:桌面周视图插件;前端把"有截止日的待办快照"推给它,插件自己算周 / 农历;在插件上勾选、新建的操作先存本机,前端下次打开时通过 `widgetActions` 取走并走正常同步队列;
  - 注意:这些文件在生成的 Android 工程里,重新执行 `tauri android init` 会被覆盖,需保留。
- **国际化**:`src/i18n.ts`,中文原文作键,`t("中文", {参数})`;英文词典在 `src/i18n.en.ts`。

## 建议目录结构

```
OpenTODO/
├─ docs/
├─ src/                 # 前端
│  ├─ ui/               # 组件与页面
│  ├─ domain/           # Todo 模型、元数据解析
│  ├─ sync/             # 队列、冲突、限速
│  ├─ github/           # REST / GraphQL 适配层
│  └─ storage/          # SQLite 访问接口
├─ src-tauri/           # Rust 侧:凭据、通知、托盘、SQLite 插件
└─ tests/
```
