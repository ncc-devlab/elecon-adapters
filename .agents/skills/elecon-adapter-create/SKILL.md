---
name: elecon-adapter-create
description: >-
  从零为高校创建新的 Elecon 官方适配器包，或为现有学校包接入新的标准能力。
  当用户要求「新增某所学校适配 / 给某校加上课表或通知能力 / 根据脱敏 HAR 写适配器」时使用。
---

# 新建 Elecon 学校适配器最短路径

全程遵守根 [AGENTS.md](../../../AGENTS.md) 安全与数据卫生红线：**绝不索要真实密码或读取未脱敏抓包原文**。

## 步骤 1 · 零隐私协议侦察

1. 若用户有本机浏览器抓包 `.har`（放在仓库外如 `/tmp/`），先让用户在本地执行脱敏网关，AI 只读脱敏产物：
   ```bash
   npx elecon har inspect /tmp/session.har --host <school-domain>
   npx elecon har sanitize /tmp/session.har --host <school-domain> --out /tmp/sanitized
   ```
2. 确认目标学校所需的最小 `origins`（精确源或受控 `https://*.<school>.edu.cn`）、是否需要账号认证及拟接入的最小能力集合（优先从公开 `notice.list` / `notice.detail` 或核心只读域起步）。

## 步骤 2 · 查单一事实源契约与参考案例（禁止猜字段）

对每一项拟实现的能力，先查询随 `@elecon/cli` 打包的精确 v1.0 契约，并按协议形态对照 [examples/README.md](../../../examples/README.md)（`01-portal-notices` 公开抓取、`02-cas-academic` CAS+AES+双会话 DAG、`03-interactive-write` 网页登录+写操作幂等+本地页）：
```bash
npx elecon schema <capability> --example --json
npx elecon sdk-ref --json
```
核对必填字段、时间格式（RFC3339 `*At` / `YYYY-MM-DD` `*Date`）、金额最小单位整数（分）、未知字段省略原则。

## 步骤 3 · 脚手架与最小权限实现

1. 初始化骨架（已存在学校则直接增量扩展）：
   ```bash
   npx elecon init --dir ./school-scripts/<school> --school-id <schoolId> --name "<学校名称>" --yes
   ```
2. 在 `elecon.package.ts` 中使用 `defineAdapter(...)`（多学段用 `defineVariants([...])`）显式声明 `id`、`schoolId`、`school` 分组、`origins`、`permissions`、`accounts` 与 `capabilities`（不手写 `manifest.json`）。
3. 编写纯 ESM/TS 实现：
   - 静态 HTML 解析用 `elecon:html`（`loadHtml`/`find`/`form`/`table`/`htmlToText`），禁止手写正则拆 HTML 标签；
   - Cookie/重定向用 `elecon:net`，加解密用 `elecon:crypto`；
   - 5xx/维护抛 `errors.unavailable()`，结构变化抛 `errors.invalidResponse()`，宿主错误 `errors.isHostError(err)` 必须原样重抛；
   - 严禁依赖 `node:*`、`Buffer`、`process`、`require` 或裸 `document`。

## 步骤 4 · 编写高保真离线单测

在 `tests/*.test.mjs` 使用 `@elecon/sdk/testing` 的 `createAdapterHarness(adapter, { validatorFor })`（或 `createMockContext` + `validatorFor`），至少覆盖：
- 正常解析与 `v1.0` Schema 校验；
- 明确空列表（与页面结构变化区分）；
- HTTP 5xx / 非法重定向 / 结构变动报错；
- 参数非法与越权跨源链接过滤。

## 步骤 5 · 紧闭环自愈验证

循环运行直至全绿：
```bash
npx elecon verify ./school-scripts/<school> --json   # (@elecon/cli >= 1.0.0-alpha.4)
npm run check                                         # 全仓门禁兜底
```
若用户需要用真实账号实网核验，由用户在本机自行运行 `npx elecon run ./school-scripts/<school> <cap> --live --redact-for-ai`，仅将脱敏结构与报错路径反馈给 AI 迭代修复。
