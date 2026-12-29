# 西电 IDS“可信浏览器”与重复二次验证讨论记录

> 文档性质：普通调研与讨论追溯笔记（非 ADR 决策文档）。
> 记录日期：2026-12-12
> 关联代码：`school-scripts/xidian/src/http_login.js`、`password_login.js`、`webview_login.js`、`client/lib/core/scripts/inappwebview_browser_driver.dart`

---

## 1. 问题背景

使用 Elecon 登录西电统一认证（`ids.xidian.edu.cn`）时，在更新应用或退出重进后频繁触发二次验证（MFA）；而此前纯 WebView 方案基本不会出现该问题。

---

## 2. 受控 Chrome 实测观察（2026-12-12）

在完全清空临时 Profile 目录的干净 Linux Chrome 中打开 `https://ids.xidian.edu.cn/authserver/login` 并执行两次登录对照（第一次勾选“7 天免登录”，第二次不勾选），结合脱敏 CDP 网络日志与浏览器存储检查，得到以下事实：

1. **空 Profile 首次登录直接免 MFA，并被个人安全中心识别为“可信浏览器（Linux chrome）”**：
   - 打开登录页后，即使 Cookie 与 `localStorage` 全为空，页面前端 JS 仍基于当前浏览器环境确定性地计算出 32 位大写十六进制指纹 `bfp`，写入 `localStorage["browser_fingerprint"]`，并通过 `common-header.js` 中的 `setBFP()` 请求：
     `GET /authserver/bfp/info?bfp=<32位HEX>`
   - 服务端响应直接回种长效 HttpOnly Cookie（值与 `bfp` 相同）：
     `Set-Cookie: MULTIFACTOR_BROWSER_FINGERPRINT=<32位HEX>; Max-Age=2147483647; Path=/; HttpOnly`
   - 提交 `POST /authserver/login` 时携带该 Cookie，服务端比对后端已登记的“可信浏览器”记录命中后直接 302 放行，无需 MFA。
2. **“7 天免登录”（`rememberMe`）仅影响 `CASTGC` 有效期**：
   - 勾选时表单带 `rememberMe=true`，服务端下发的 `CASTGC` 带 `Max-Age=1209600`（14 天）；
   - 未勾选时表单不带 `rememberMe`，服务端下发的 `CASTGC` 为普通 `SESSION` Cookie；
   - 两种情况下 `MULTIFACTOR_BROWSER_FINGERPRINT` 均一致且为永久 Cookie（`Max-Age=2147483647`），与 `rememberMe` 无关。
3. **WebView 并无硬件级唯一设备 ID**：
   - 纯 WebView 免重复 MFA 的核心原因是：同一台设备的系统 WebView 内核每次执行学校前端 JS 都会确定性地算出相同的 `bfp`（并配合一致的 `User-Agent`），服务端据此识别为同一“可信浏览器”。

---

## 3. Elecon 当前触发重复 MFA 的根因

1. `school-scripts/xidian/src/http_login.js` 在无缓存时通过 `md5(now + Math.random())` 随机生成 `bfp`，并固定使用 macOS 的 `PDA_UA`（`XDYou/2.0.0`），且从空 CookieJar（`cookies: []`）发起登录。
2. 当随机 `bfp` 未被服务端信任而触发 MFA 转交可见 WebView 后，WebView 侧运行的是本机真实 `User-Agent` 与前端计算出的真实 `bfp`，两条路径的指纹与 UA 长期割裂。
3. 宿主 `InAppScriptBrowserDriver` 在打开与关闭 WebView 时均会清理全部 Cookie 与 WebStorage（保障多 Profile / 跨账号不串号）。

---

## 4. 方案评估与最终共识

讨论中评估了以下方向并达成一致：

- **不新建“跨卸载/清空”的宿主新存储层**：
  现有脚本持久存储（`kind: "storage"`，前缀 `script-state:<schoolId>:<packageId>:<datasetId>:v<version>:`）及凭据库在正常更新 App 或更新脚本包时原本就会自动保留；卸载脚本或清空全部数据后重新验证符合用户预期，无需为此引入高复杂度的宿主新存储架构。
- **暂不引入宿主“隐藏（Headless）WebView”预计算 `bfp`（路线一）**：
  目前宿主 `silentWeb` 仅有声明位、尚未实现无头 WebView 驱动；该方案收益相对有限，且 Android 无头 WebView 与可见 WebView 的指纹一致性仍需真机验证。留待后续宿主完善隐藏 WebView 能力后再按需评估。
- **采用“首页首选 HTTP + 可见 WebView 顺手采集真实 `bfp + UA`”（路线二，宿主零改动）**：
  1. 维持首页首选 HTTP 登录的原生风格一致性；
  2. 在 `webview_login.js` 完成登录或 MFA 后，读取页面中的 `localStorage.getItem("browser_fingerprint")` 与 `navigator.userAgent`，成对存入现有的 `ids-http-device`（`kind: "storage"`，跨 App/脚本更新自动保留）；
  3. 后续 `http_login.js` 登录时，优先复用 `ids-http-device` 中保存的真实 `bfp` 与真实 `User-Agent`（不再使用随机 `bfp` 与写死的 `PDA_UA`），实现首登/MFA 后后续登录全部纯 HTTP 免 MFA 放行；
  4. 宿主侧继续保留 WebView 开关清盘机制，不削弱多 Profile 隔离边界。

---

## 5. 落地状态与后续待办

1. **已完成脚本侧落地**（`school-scripts/xidian/src/`）：
   - `webview_login.js` 在可见 WebView 完成登录或 MFA 后采集 `localStorage.getItem("browser_fingerprint")` 与 `navigator.userAgent`，在服务端独立核验 `accountSetting` 成功后成对写入 `ids-http-device`；
   - `http_login.js` / `ids_verification.js` / `password_login.js` 保存并优先复用真实 `bfp` 与 `User-Agent`，同时在 `login_fields.js` / `http_login.js` 中兼容移动端 `User-Agent` 对应的 IDS 移动版密码表单（`#pwdLoginDiv form#loginFromId` 与 `#formErrorTip2`）。
2. **待真机验收**：在 Android 真机执行对照验证——首次完成可见 WebView 登录/MFA 后，退出或重新登录触发纯 HTTP 路径，确认西电 IDS 直接免 MFA 放行。
