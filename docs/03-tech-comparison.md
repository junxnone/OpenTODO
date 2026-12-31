# 03 技术对比

每一节末尾给出**推荐**。均为当前的倾向,可在 [05-progress.md](05-progress.md) 的决策记录中修改。

## 1. 客户端框架

| 方案 | 桌面 | Android | 复用度 | 体积 | 优点 | 缺点 |
|---|---|---|---|---|---|---|
| **Tauri 2** | ✅ | ✅(2.x 支持) | 高,一套前端 | 小 | 复用 Web 技术,系统能力经 Rust 调用 | Android 支持较新,生态和文档不如成熟方案;依赖 WebView |
| Electron | ✅ | ❌ | 无法覆盖 Android | 大 | 生态最成熟 | Android 需另做一套 |
| Flutter | ✅ | ✅ | 高,一套 Dart | 中 | 移动端体验好,UI 一致 | 需要 Dart;桌面生态和系统集成较弱 |
| .NET MAUI | ✅(Windows/macOS) | ✅ | 高 | 中 | C# 开发者友好 | 无 Linux 官方支持;社区相对小 |
| React Native | 桌面需额外项目 | ✅ | 中 | 中 | 移动端成熟 | 桌面支持是社区项目,稳定性不确定 |

**已确认:Tauri 2。** 一套 Web 前端覆盖 Android、iOS 和桌面,体积小。由于现在 **Android 是主平台、桌面只作验证**,Tauri Android 成熟度成为最关键风险,M1 第一优先就是在 Android 上做最小验证(见 [04](04-challenges-and-risks.md))。
**备选:Flutter**,若验证后 Tauri Android 不达标(其移动端更成熟,且同样支持 iOS)。

## 2. GitHub API

| 方案 | 适用 | 优点 | 缺点 |
|---|---|---|---|
| **REST** | Issue 增删改查、标签、评论、Sub-issues | 简单,ETag 条件请求,文档清晰 | 多请求聚合麻烦 |
| GraphQL | Projects v2、批量字段查询 | 一次取多种数据 | 按点数计费,复杂度高;Projects v2 只能用它 |

**推荐:REST 为主,GraphQL 仅用于 Projects v2(M4)。**

## 3. 认证方式

| 方案 | 优点 | 缺点 |
|---|---|---|
| Fine-grained PAT | 最简单,可限定仓库与权限 | 需要用户手动创建;会过期 |
| **OAuth Device Flow** | 无需内嵌 secret,体验较好 | 需要注册 OAuth App;授权范围较粗 |
| GitHub App(用户令牌) | 权限更细 | 令牌 8 小时过期需刷新;实现复杂 |
| 自建后端换 token | 可隐藏 secret | 需要运维服务器,与"无服务器"目标冲突 |

**推荐:M1 用 PAT,M2 加 Device Flow。** 先跑通,再改善体验。

## 4. 清单模型

| 方案 | 优点 | 缺点 |
|---|---|---|
| **单仓库 + Label 分清单** | 简单,跨清单搜索与移动方便,一个 token 即可 | 清单多时标签混杂 |
| 单仓库 + Milestone 分清单 | 有原生"进度"和到期日 | 一个 issue 只能属于一个 milestone;到期日只到天 |
| 一个清单一个仓库 | 隔离性强,权限可分开 | 仓库数量膨胀;跨清单操作麻烦;配额与轮询成倍增加 |
| Projects v2 | 看板、排序、自定义字段 | 只有 GraphQL;模型复杂 |

**已确认:单仓库 + Label(`list:xxx`)分清单**,Milestone 留作"项目 / 目标"可选用途。后续多人使用时,可通过仓库协作者共享同一仓库,无需改模型。

## 5. 本地存储

| 方案 | 优点 | 缺点 |
|---|---|---|
| **SQLite** | 查询、排序、过滤、事务;Tauri 有插件;Android 通用 | 需要写迁移 |
| IndexedDB | 纯前端,无需 Rust | 查询能力弱,Android WebView 下数据可能被系统清理 |
| JSON 文件 | 最简单 | 数据量大时慢,并发和事务差 |

**推荐:SQLite。** 离线队列需要事务保证,JSON 和 IndexedDB 都不够稳。

## 6. 同类项目对标

| 项目 | 可借鉴点 | 差异 |
|---|---|---|
| [Super Productivity](https://github.com/super-productivity/super-productivity) | 离线优先、多平台、GitHub issue 导入 | 只做导入,不以 Issues 为存储 |
| [Adventure List](https://github.com/Merrit/adventure_list) | 到期日、提醒、重复任务的产品设计 | 用自己的同步,非 GitHub |
| [OpenTodoList](https://github.com/mhoeher/opentodolist) | 多清单结构 | Qt 技术栈 |
| Harbor(Tauri + Rust + TS) | Tauri 调 GitHub API 的工程结构 | 是 GitHub 工作台,非 TODO |
| [gitlab_task_manager](https://github.com/danobot/gitlab_task_manager) | "Issue = Todo"字段映射思路 | 用 GitLab |
| [Gitify](https://github.com/gitify-app/gitify) | 菜单栏 + 通知 | 只读通知 |

**结论**:没有成熟产品完全覆盖本项目,差异化在于"GitHub Issues 作为可迁移、可协作的存储 + 个人 TODO 体验"。
