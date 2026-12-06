# 西电 IDS 登录现场记录

## 2026-11-23 · 使用保存的密码重新登录，转入 MFA

本次复验使用西电本科基础包（源码基线 `0.44.9`、SDK 28）和 Android 调试宿主 `0.14.0`（arm64 安装包版本码 `2022`）。下列时间均为设备当地时间 UTC+08:00，精确到秒。登录阶段取自应用脱敏事件，进程状态取自 Android 的 ANR 栈和退出记录。

账号页已有会话时仍可主动点“重新登录”。选择保存的密码后，西电脚本先用 HTTP 登录 IDS。本次学校在滑块挑战后要求 MFA，脚本将本次会话交给官方页面，用户在手机上完成验证码步骤。HTTP 已提交密码，进入 MFA 时沿用这次尝试。网页交互完成后，脚本再向 IDS 核验当前会话，验证通过才保存。实现见[共用登录入口](../src/password_login.js)及[网页交互和会话核验](../src/webview_login.js)。

| 当地时间 | 现场观察 |
|---|---|
| 22:46:26 → 22:46:33 | 修复前，HTTP 登录开始，22:46:32 收到 MFA 分支，随后进入官方页面等待验证。 |
| 22:47:16 → 22:47:17 | 用户报告输入验证码后界面卡住。Android 记录输入派发超时，主线程停在插件的 `onPageFinished → CookieManager.flush()`，多个资源拦截线程正等待主线程转发回调。主进程以 ANR 退出，这次日志到网页验证阶段为止。 |
| 23:11:11 | 保留应用数据覆盖安装修复版。宿主将页面加载完成时的 Cookie 写盘移到后台串行执行，继续执行网页请求范围检查（`25699bf`）。 |
| 23:13:56 → 23:15:56 | 第一次复验打开密码确认框，等待两分钟后返回 `wall_timeout`。这次调用未出现 HTTP 登录开始事件。 |
| 23:23:36 → 23:23:43 | 用户再次操作。只出现一次 `xidian_login_http:start`，23:23:42 出现 `xidian_login_http:fallback:mfa`，随后打开官方 IDS 页面。 |
| 23:24:00 | 用户完成 MFA 后，脚本进入 `sessionVerification`，随后记录 `xidian_login_saved:ids`，本次 `account.session` 返回 `ok`。 |
| 23:24:41 | ADB 复查确认主进程仍为安装后启动的同一进程。系统最后一条 ANR 仍是 22:47 的旧记录。 |

**密码确认框的含义。** 宿主在交出保存的密码前会先登记这次尝试。应用中断后，再次取用需要用户确认；此时点击“使用保存的密码登录”仍会走 HTTP。修复版默认勾选“下次点登录时自动使用保存的密码”，可以取消。保留勾选并成功验证后，下次主动点登录才可直接使用该密码（`e6362d6`）。具体授权范围见[账号手册](../../../docs/wiki/accounts.md)。

**复验范围。** 已观察到本科账号在这台 Android 真机上完成一次 HTTP → 官方 MFA → 服务端核验 → 保存会话。学校是否长期保留“信任浏览器”，要在后续独立登录中观察。研究生包及其他平台尚待各自复验。

## 2026-11-24 · HTTP 指纹与官方页面的信任状态

当前源码 `0.44.10` 的保存密码流程会在空 CookieJar 中发起 HTTP 登录。提交密码前，脚本优先使用旧 IDS 记录的 `browserFingerprint`，缺失时生成一个新值并注册。纯 HTTP 路径核验成功时保存该字段。遇到 MFA 时，脚本把本次 IDS Cookie 和挑战地址交给官方页面继续，密码只提交一次。成功后，WebView 路径独立核验账号，并用网页 Cookie 快照和新元数据发布 IDS 记录。新元数据没有 `browserFingerprint`，所以下一次 HTTP 登录会重新生成。即使网页快照包含某个设备相关 Cookie，下一次显式 HTTP 登录也从空 CookieJar 开始。见[HTTP 登录](../src/http_login.js)、[一次尝试与交接](../src/password_login.js)和[WebView 会话发布](../src/webview_login.js)。

本地 `traintime_pda` 把设备标识独立于会话 Cookie 保存。用户在默认关闭的“信任此设备”选项上主动授权，PDA 在提交 MFA 验证码时一并向 IDS 表达该选择，成功后继续服务签票。参考文件是 `lib/repository/ids_session/ids_fingerprint.dart`、`lib/repository/ids_session/ids_reauth_client.dart` 和 `lib/page/login/ids_reauth_dialog.dart`。elecon 官方页路径随页面进行 MFA，脚本勾选的是登录表单里的 `rememberMe`，设备信任由学校页面决定。当前宿主打开和关闭受信 WebView 时都清理 Cookie 和网页存储，脚本只得到指定 URL 的 Cookie 快照。见[WebView 驱动](../../../client/lib/core/scripts/inappwebview_browser_driver.dart)及[ADR-111](../../../docs/adr/adr_111_foreground_web_interactions.md)。

### 建议方案（待验证）

采用官方页面从首次密码提交到 MFA 完成的连续路径，优先验证 IDS 自己的“信任此设备”能否跨重新登录延续。先用同一测试账号和网络做两次独立登录。在用户选择信任并完成验证后，用 IDS 支持的方式结束旧登录会话，在同一浏览器环境发起新的主认证，分别观察是否复用旧会话、是否出现新的 MFA，以及服务端核验的账号是否一致。若学校认可跨登录信任，再为受信 WebView 的隔离存储起草 ADR，明确按 Profile、已核验学校账号和来源限制复用，并规定取消、切换账号、退出和清除信任时的处理。沿用学校原始有效期、挑战和独立账号核验，保留现有干净会话路径作为回滚入口。

本次 ADB 只检查了当前 WebView 版本和既有脱敏阶段日志。日志包含 HTTP 转 MFA 和网页核验后保存事件。相关四个 Node 测试文件的 99 项合成回归通过，其中交接场景覆盖复用本次挑战和不重发密码。夹具按设定触发 MFA，真机日志也没有记录学校是否授予设备信任。因此代码所见的指纹轮换是已确认的连续性断点，是否是 IDS 再次要求 MFA 的原因仍需上述对照验证。
