# OpenTODO 文档

**项目名**:OpenTODO(中文名「开源清单」),Android 包名 `com.opentodo.app`。

**一句话定位**:以 GitHub Issues 为后端存储的个人 TODO 应用(开源);也可以只在本机使用,不连 GitHub。**Android 优先**,桌面端用于开发验证,兼容 iOS,技术栈为 Tauri 2。数据留在你自己的 GitHub 私有仓库里,可导出、后续可多人协作、不被锁定。

## 文档索引

| 文档 | 内容 |
|---|---|
| [01-roadmap.md](01-roadmap.md) | 开发计划、里程碑、功能清单(可实现 / 不可实现) |
| [02-architecture.md](02-architecture.md) | 技术架构、数据模型、同步策略、认证 |
| [03-tech-comparison.md](03-tech-comparison.md) | 技术选型对比与同类项目对标 |
| [04-challenges-and-risks.md](04-challenges-and-risks.md) | 技术难点与风险 |
| [05-progress.md](05-progress.md) | 开发进度、决策记录、待确认问题 |
| [06-github-app-setup.md](06-github-app-setup.md) | 注册 GitHub App(Device Flow 登录),含 2027-01-05 的时间窗口说明 |
| [07-release.md](07-release.md) | 发布与构建:GitHub Actions、打标签发布、APK 签名 |

## 核心概念映射(Todo ↔ GitHub)

| TODO 概念 | GitHub 对应物 | 备注 |
|---|---|---|
| 待办 | Issue | 过滤掉 Pull Request |
| 完成 / 未完成 | `closed` / `open` | `state_reason`: `completed` = 完成,`not_planned` = 放弃 |
| 清单 | Label(如 `list:工作`) | 已确认:单仓库 + Label |
| 标签 | Labels | 如 `work`、`home` |
| 优先级 | Labels | `p0` ~ `p3` |
| 子任务 | Sub-issues,或正文 `- [ ]` | 优先 Sub-issues |
| 备注 | Issue body | Markdown |
| 日志 / 评论 | Comments | |
| 截止日期 | 正文元数据 `due` | Milestone 只能按天且按清单,不适合作为任务级截止 |
| 删除 | 关闭 + `trash` 标签 | REST 无法真正删除 |
| 看板 | Projects v2 | 仅 GraphQL,M4 再考虑 |

## 当前状态

Android 版已可日常使用(真机:Android 15)。已实现:登录(Device Flow / PAT)、本地模式、增删改查、子任务、优先级 / 清单 / 标签、乐观更新与持久化同步队列、搜索、日 / 周 / 月 / 年视图(含农历)、拖动排序(单条索引 issue)、本地提醒(原生精确闹钟)、桌面插件(周视图)、中英文切换。桌面版仅用于开发验证;iOS 尚未开始。详见 [05-progress.md](05-progress.md)。
