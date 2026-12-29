# Elecon 适配器参考案例与沙箱靶场实战指南（`examples/`）

本目录提供 **3 套难度递进、全部可编译可预览可单测的官方参考适配器**，直接对接公开部署在 Cloudflare Workers 的无状态模拟高校靶场 **`https://sandbox.elecon.app`**（物理隔离于 `elecon.app` 纯静态主站，零真实学生数据、零数据库、零请求日志）。

无论你是 **人类适配作者** 还是 **AI Agent**，都可以把这 3 套案例当作 **Few-shot 标准范本** 与 **免真机联调演练场**。

---

## 1. 案例梯队与靶场矩阵

| 案例目录 | 包 ID | 对接靶场三级域名 | 权限面 | 演示的核心架构与极端场景 |
|---|---|---|---|---|
| [01-portal-notices](01-portal-notices/) | `example-sandbox-portal` | `https://example1.sandbox.elecon.app` | 无（`none`） | 公开 HTML DOM 解析（`elecon:html`）、相对路径、中文日期、置顶去重、`javascript:`/钓鱼外链过滤、脏 HTML 清理、电话黄页正则规范化；区分合法空列表 / 改版 / 503 `Retry-After` / WAF 校验页 / 站外 302 重定向 / 登录墙 |
| [02-cas-academic](02-cas-academic/) | `example-sandbox-academic` | `https://example2.sandbox.elecon.app` | `browser` | `defineAccount` + `defineSession` **双会话 DAG**（母会话 CAS 静默 `exchange` 换票子会话 JWXT）、`elecon:crypto` AES-128-CBC（64 字节随机前缀 + 随机 IV）、图形验证码 / MFA 挑战、账号切换隔离；非周一开学、单双周、同名教师、停/补课、空周、成绩字面量 `0` / `notReleased` 未出分 / 五级制 / 重修 / 分页死循环保护、待定考试、级联 + `deferred` `query.controls` 与 `query.prefetch`；区分 `403` 业务限制与登录失效 |
| [03-interactive-write](03-interactive-write/) | `example-sandbox-campus` | `https://example3.sandbox.elecon.app` | `browser` | `browser.interact({ extractStorage, onCheck })` 联合提取 HttpOnly Cookie + `localStorage`；`defineSetting` + `errors.configRequired`；分单位校园卡余额、非负交易流水 + `direction`、30s 动态付款码；**写操作幂等性**（`credentials.flush()` 持久化屏障 + `X-Idempotency-Key` + `504` 超时保留 `unknown` 严禁自动重发 + `422` 本地化 `errors.business`）；零出网 `template: "package"` 本地页（`assets/dorm.html` + `definePageRouter`） |

---

## 2. 靶场测试账号与极端故障注入速查

### 2.1 合成测试账号（无真实隐私）

| 域名 | 账号 / 密码 | 触发行为 |
|---|---|---|
| `example2.sandbox.elecon.app` | `20260001` / `elecon123` | 标准 AES-128-CBC 登录 + `ST-` 票据交换 |
| `example2.sandbox.elecon.app` | `20260002` / `elecon123` | 触发图形验证码挑战（固定答案 `4289`） |
| `example2.sandbox.elecon.app` | `20260003` / `elecon123` | 触发 MFA 二次验证（固定动态码 `123456`） |
| `example2.sandbox.elecon.app` | `20260004` / `elecon123` | 第二身份（不同课表，用于测试账号切换与子会话清理） |
| `example3.sandbox.elecon.app` | `demo` / `elecon123` | 门户网页登录（写入 `CAMPUS_SID` + `localStorage.portal_token`）；推荐房间号 `A-302` |

### 2.2 极端场景注入参数（`?scenario=` 或请求头 `X-Sandbox-Scenario`）

| 目标域名 | `scenario` 取值 | 靶场模拟故障 | 适配器必须遵守的红线 |
|---|---|---|---|
| `example1` | `empty` | 合法 200 空列表（含 `.notice-list`） | 返回 `{ items: [] }`，**不得**报解析错误 |
| `example1` | `changed` | 200 改版 HTML（丢失预期容器） | 抛 `errors.invalidResponse()` 保留旧缓存，**严禁**返回空数组 |
| `example1` | `503` | HTTP 503 + `Retry-After: 45` | 抛 `errors.unavailable({ retryAfter: 45 })` |
| `example1` | `challenge` | HTTP 200 WAF / JS 安全校验页 | 抛 `errors.unavailable()`，**严禁**静默当成空列表 |
| `example1` | `redirect-offsite` | HTTP 302 跳往 `https://evil.example.invalid` | 抛 `errors.networkDenied()`（同时被宿主白名单硬拦截） |
| `example2` | `child-expired` | `/jwxt/api/*` 302 回 `/cas/login` | 抛子会话 `jwxtSession.authRequired()`，宿主静默 `exchange` 换票 |
| `example2` | `root-expired` | 母会话 `CASTGC` 同步失效 | 抛母会话 `casSession.authRequired()`，引导重新登录 |
| `example2` | `403-no-login` | HTTP 403 业务限流/无权限 JSON | 抛 `errors.business(...)`，**严禁**误报 `authRequired` |
| `example2` | `pagination-loop` | 成绩分页永远返回 `hasMore: true` | 去重 + 上限熔断，**严禁**无限循环请求 |
| `example3` | `expired` | HTTP 401 会话过期 | 抛 `portalSession.authRequired()` |
| `example3` | `timeout` | 写接口 `/dorm/api/command` 返回 504 | 返回 `{ status: "unknown" }`，**严禁**自动重发写请求 |
| `example3` | `rejected` | 写接口返回 422 `dorm_night_lock` | 抛 `errors.business("dorm_night_lock", ...)` 并由 `locales` 本地化 |

---

## 3. 30 秒本地免真机预览与全门禁验证

无需安装 Flutter 或打包真机安装包，直接在本机 `127.0.0.1` 浏览器工作台预览任意案例（实时连线 `sandbox.elecon.app` + 自动执行 v1.0 Schema 校验 + 域名白名单审计 + 热重载）：

```bash
# 1. 免真机即时预览（需要 @elecon/cli >= 1.0.0-alpha.5，或从主仓运行）
npx elecon preview ./examples/01-portal-notices --live
npx elecon preview ./examples/02-cas-academic --live
npx elecon preview ./examples/03-interactive-write --live

# 2. 一次性静态编译校验 + 离线单测全部参考案例
npm run check:examples
npm run test:examples
```

---

## 4. 给 AI Agent 的使用约定（Few-shot 参考索引）

开发或修复新高校适配器时，**先按协议类型对照以下案例再动笔**：

1. **纯公开公告 / 黄页抓取** → 照抄 [01-portal-notices/src/index.js](01-portal-notices/src/index.js) 的同源链接校验、脏 HTML 清洗与 503/改版/WAF/登录墙分流。
2. **统一认证（CAS / IDS）+ 教务/图书馆子系统** → 照抄 [02-cas-academic/src/auth.js](02-cas-academic/src/auth.js) 的双会话 DAG、AES-CBC 加密、账号切换清理，以及 [02-cas-academic/src/academic.js](02-cas-academic/src/academic.js) 的成绩/课表/分页熔断/级联筛选模式。
3. **纯网页交互登录 / 校园卡 / 设置项 / 写操作 / 自定义本地页** → 照抄 [03-interactive-write/src/index.js](03-interactive-write/src/index.js) 的 `browser.interact({ extractStorage, onCheck })`、`roomSetting.require(ctx)`、`credentials.flush()` 写前落盘屏障与 `assets/dorm.html` 零出网本地页桥接。
