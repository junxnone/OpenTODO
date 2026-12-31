# 06 注册 GitHub App(用于 Device Flow 登录)

> **有时间窗口**:2027-01-05 起,在 GitHub.com 新注册的 GitHub App / OAuth App 只支持会过期的用户令牌(8 小时),无法关闭过期。
> 手机应用没有办法安全保存 client secret,而**刷新令牌必须带 client secret**,所以过期令牌只能"到期后重新登录"。
> 在 2027-01-05 之前注册并关闭过期,可以得到不过期、无需刷新的令牌(仍可随时在 GitHub 设置里撤销)。

## 为什么用 GitHub App 而不是 OAuth App

| | GitHub App | OAuth App |
|---|---|---|
| 权限 | 细粒度:只要 **Issues 读写** | 只有 `repo` 等大范围 scope,等于能读写你所有私有仓库 |
| 仓库范围 | 安装时选"只选定仓库" | 无法限定到单个仓库 |
| Device Flow | 支持 | 支持 |

本项目选 GitHub App,保持"只授权一个测试 / 数据仓库的 Issues"的最小权限。

## 注册步骤

打开 <https://github.com/settings/apps/new>(登录后在 Settings → Developer settings → GitHub Apps → New GitHub App)。

1. **GitHub App name**:全局唯一,如 `todogh-<你的用户名>`。
2. **Homepage URL**:必填,可填项目仓库地址。
3. **Callback URL**:Device Flow 不使用。若表单要求填写,填仓库地址即可。
4. **Identifying and authorizing users**:
   - 勾选 **Enable Device Flow**。
   - **取消勾选 Expire user authorization tokens**(必须在 2027-01-05 前;之后无法取消)。
   - 不要勾选 "Request user authorization (OAuth) during installation"(用不到)。
5. **Webhook**:取消勾选 **Active**。
6. **Permissions → Repository permissions**:只把 **Issues** 设为 **Read and write**。其他全部保持 No access(Metadata 只读会自动附带)。
7. **Where can this GitHub App be installed?**:选 **Only on this account**。
8. 点 **Create GitHub App**。

创建后:

- 在应用设置页顶部找到 **Client ID**(形如 `Iv23...`),复制。**不要**生成 client secret 或 private key,本项目用不到,也不应放进应用。
- 左侧 **Install App** → 在你的账号旁点 **Install** → 选 **Only select repositories** → 只选你的数据仓库(如 `<owner>/<test-repo>`)。

## 配置到项目

在项目根目录创建 `.env.local`(已被 `.gitignore` 忽略):

```
VITE_GITHUB_CLIENT_ID=Iv23xxxxxxxxxxxxxxxx
```

重新构建后,登录页会显示"用 GitHub 登录"。没有配置时自动回退到 PAT 登录。

## 登录流程(用户视角)

1. 点"用 GitHub 登录" → 应用请求设备码并打开 GitHub 的授权页。
2. 在页面输入应用显示的验证码(如 `ABCD-1234`),确认授权。
3. 应用自动拿到令牌(轮询,不需要手动返回),存入系统安全存储。

## 注意

- **令牌范围**:用户令牌只能访问"你有权限 ∩ 应用已安装"的仓库。选仓库时提示 404,多半是应用没安装到该仓库。
- **令牌会过期的情况**:如果应用开启了过期(或 2027-01-05 后注册),令牌 8 小时有效。应用启动时检测到过期会清除并提示重新登录,**不会**尝试刷新。若想长期免登录,需要自建一个只负责刷新令牌的小服务(持有 client secret),目前不做。
- **撤销**:Settings → Applications → Authorized GitHub Apps → 找到应用 → Revoke。
- **多人使用**:其他人使用同一个应用时,各自授权、各自安装到自己的仓库;client ID 是公开信息,可以随应用分发。
