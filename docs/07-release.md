# 发布与构建

## 自动构建(GitHub Actions)

| 工作流 | 触发 | 做什么 |
|---|---|---|
| `ci.yml` | 推送到 `main`、PR | 类型检查 + 单元测试 |
| `release.yml` | 推送 `v*` 标签;或手动 "Run workflow" | 检查 → 构建 Android APK(arm64)→ 标签触发时创建 GitHub Release 并附上 APK |

发布一个版本:

```bash
# 1. 同时修改 package.json 和 src-tauri/tauri.conf.json 里的 version(两处要一致)
# 2. 提交,然后打标签并推送
git tag v0.1.0
git push origin v0.1.0
```

标签必须与 `package.json`、`tauri.conf.json` 的版本一致(如 `v0.1.0` ↔ `0.1.0`),否则工作流会直接失败。手动运行只产出构建附件,不创建 Release。

## 签名

没有签名密钥时,工作流会构建 **debug 签名的 APK**(可安装、可试用,但不适合分发,且每次构建签名都不同,无法覆盖升级)。正式发布请配置签名:

```bash
# 生成一次,并把 keystore 和密码妥善备份(丢了就无法给已安装的应用升级)
keytool -genkeypair -v -keystore release.keystore -alias opentodo \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.keystore    # 输出填入下面的 ANDROID_KEYSTORE_BASE64
```

在仓库 **Settings → Secrets and variables → Actions** 里添加:

| 名称 | 类型 | 内容 |
|---|---|---|
| `ANDROID_KEYSTORE_BASE64` | Secret | keystore 文件的 base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Secret | keystore 密码 |
| `ANDROID_KEY_ALIAS` | Secret | 别名(如 `opentodo`) |
| `ANDROID_KEY_PASSWORD` | Secret | 密钥密码 |
| `VITE_GITHUB_CLIENT_ID` | Variable(可选) | GitHub App 的 Client ID(公开值),用于"GitHub 授权登录" |

**不要把 keystore 提交进仓库**(`.gitignore` 已排除 `*.keystore`、`*.jks`)。

## 注意

- 当前只构建 `aarch64`(绝大多数手机)。需要其他架构时在 `release.yml` 里增加 `--target` 和 Rust target。
- 发布版开启了 R8 混淆;原生插件类用 `proguard-rules.pro` 保留。首次发布后请在真机检查提醒和桌面小部件是否正常。
- 上架 Google Play 前需处理 `USE_EXACT_ALARM` 的限制,见 [04-challenges-and-risks.md](04-challenges-and-risks.md)。
