<p align="center">
  <img src="docs/assets/icon-source.png" width="96" alt="OpenTODO">
</p>

# OpenTODO · 开源清单

**中文** · [English](README.en.md)

开源(MIT)的个人待办应用。数据由你自己掌握:**只存本机**,或**同步到你自己的 GitHub 私有仓库**(每条待办就是一个 Issue)。

Tauri 2 + React 19 + TypeScript,**Android 优先**(已在真机验证),桌面端仅用于开发验证,iOS 预留。

## 功能

| | |
|---|---|
| **两种模式** | 本地模式(默认,无需登录)/ GitHub 同步模式(PAT 或 GitHub App 授权)。左下角"清单 ▾"随时切换 |
| **待办** | 标题、备注(Markdown)、优先级 P0–P3、清单、标签、子任务(树形连接线、可展开)、软删除 |
| **时间** | 开始 / 截止时间构成时间段;新建待办默认"现在 → 当天 23:59";精确闹钟提醒 |
| **视图** | 年 / 月 / 周 / 日 / 列表;周、月视图显示农历和待办小圆点,月视图滚动时折叠成周;日期导航栏可放到底部 |
| **排序** | 拖动手柄手动排序(含子任务),未排过的按优先级、时间自动排在前面;可一键清除 |
| **快速新增** | `写报告 明天 !p1 #work` 一行搞定;支持中英文日期词 |
| **桌面小部件** | 周视图:勾选完成、＋快速新增、点击进入编辑;可调透明度、两种排版 |
| **离线可用** | 先在本地生效,持久化队列在联网后补发,重启不丢 |
| **界面** | 中文 / English 切换;深浅色跟随系统 |

## 快速开始

1. 安装 APK 并打开,直接就是本地清单,可立刻使用。
2. 想多设备同步:点左下角 **清单 ▾ → 连接 GitHub 仓库…**
   - 登录:粘贴 [Fine-grained PAT](https://github.com/settings/personal-access-tokens)(只授权目标仓库,权限 *Issues: Read and write*);
   - 选择数据仓库 `owner/name`(**请用私有仓库**,选公开仓库会有风险提示)。
3. 提醒:首次需允许通知;部分国产系统需在"电池/自启动"里允许后台运行,否则划掉应用后提醒可能不响。

## 数据如何保存

- **本地模式**:存在应用私有存储(localStorage),不联网。
- **同步模式**:一个数据仓库 + 标签。标签 `list:<名称>` 是清单,`p0`–`p3` 是优先级,`trash` 是已删除;时间等元数据写在 issue 正文开头的 `<!--todogh … -->` 注释里,正文其余部分原样保留;手动排序存在一个隐藏的索引 issue 中。
- 令牌保存在系统密钥库(Android Keystore),不写入普通文件或日志。

## 开发

需要 Node.js、Rust;Android 另需 JDK 17、Android SDK / NDK。

```bash
npm install
npm test              # 单元测试(vitest)
npx tsc --noEmit      # 类型检查
npm run tauri dev     # 桌面开发(仅验证用)

# Android 调试包
npm run tauri android build -- --debug --apk --target aarch64
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

可选:复制 `.env.example` 为 `.env.local`,填入 GitHub App 的 Client ID 即可启用"GitHub 授权登录"(Client ID 是公开的;**不要放 client secret**)。不填则只用 PAT 登录,见 [docs/06-github-app-setup.md](docs/06-github-app-setup.md)。

> `src-tauri/gen/android/` 下有手写的原生代码(提醒、小部件),重新执行 `tauri android init` 会丢失。

## 目录结构

```
src/
  App.tsx            主界面与状态机
  components/        行、日历、搜索、标签管理、关于页…
  domain/            待办模型、元数据、日期、农历、提醒、快速新增(纯逻辑,有测试)
  github/            GitHub REST 客户端
  local/             本地后端(与 GitHub 客户端同一接口)
  sync/              持久化同步队列与执行器
  storage/           缓存、outbox、设置、令牌
  i18n*.ts           中英文
src-tauri/           Tauri 与 Android 原生部分(提醒、小部件)
docs/                设计与进度文档
```

## 文档

[docs/](docs/README.md):路线图、技术架构、技术对比、难点与风险(含安全与隐私审查)、开发进度、GitHub App 配置。

## 隐私与安全

- 本地模式不联网;同步模式只与 `api.github.com` / `github.com` 通信(WebView 已设置 CSP)。
- 本地数据未加密,存放在应用沙箱内;通知和桌面小部件会显示待办标题。
- 细节与未处理项见 [docs/04-challenges-and-risks.md](docs/04-challenges-and-risks.md)。

## 许可

[MIT](LICENSE)
