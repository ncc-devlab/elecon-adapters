# 案例 3：网页交互认证 + 校园卡/付款码 + 设置项 + 写操作幂等性 + 零出网本地页（`example3.sandbox.elecon.app`）

适合 **无纯协议登录入口、需宿舍/房间配置、含状态修改或自定义本地页** 的高阶校园服务适配场景。

## 合成测试账号

- 演示账号：`demo` / `elecon123`（访问 `https://example3.sandbox.elecon.app/auth/portal`，点击登录同时签发 `CAMPUS_SID` HttpOnly Cookie 与 `localStorage.portal_token`）。
- 持久设置项：`dorm_room`（沙箱推荐值：`A-302`）。

## 覆盖的核心模式与边界

- **网页交互登录与凭据提取**：`browser.interact({ extractStorage: ["portal_token"], onCheck })` 留在同一 WebView 内完成 Cookie + `localStorage` 双凭据探测，核验 `/auth/verify` 成功后才落盘。
- **配置缺失与空结果隔离**：`defineSetting` + `roomSetting.require(ctx)` 在未填宿舍号时抛出 `errors.configRequired({ setting })`，由宿主引导前往设置页，绝不伪造空电表。
- **金额与短时付款码契约**：`card.balance` 使用分单位整数（`amountMinor`）；`card.transactions` 金额恒为非负整数并由 `direction` 表达收支；`card.qr` 声明 30 秒 `expiresAt` 且不落缓存。
- **写操作幂等性与未知态保留（B4 / ADR-040）**：执行 `climate.command` / `page.action` 前先写入幂等键并 `await ctx.credentials.flush()` 持久化屏障，随后携带 `X-Idempotency-Key` 发包；遇 `504` / 超时必须返回 `status: "unknown"` 且**严禁自动重发**；遇 `422` 业务拒单映射为 `errors.business("dorm_night_lock", ...)` 并由 `locales/{zh,en}.json` 本地化展示。
- **零出网本地页面（`template: "package"`）**：`assets/dorm.html` 禁用一切外部网络请求，全部通过 `window.eleconPage.query` / `window.eleconPage.invoke` 委托同包 `definePageRouter`。

## 本地预览与验证

```bash
npx elecon preview ./examples/03-interactive-write --live
npx elecon check ./examples/03-interactive-write
node --import @elecon/cli/register-stdlib --test ./examples/03-interactive-write/tests/adapter.test.mjs
```
