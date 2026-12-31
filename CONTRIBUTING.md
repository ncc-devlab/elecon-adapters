# 贡献官方学校适配器包

本仓只接受 `elecon-script/1` 源码包（`sdkVersion = 1`、`schemaVersion = "1.0"`），通过 npm 消费 `@elecon/sdk` 与 `@elecon/cli`。开始前请先阅读 [README.md](./README.md) 与 [AGENTS.md](./AGENTS.md)。

## 1. 最短创作路径（从 0 到通过门禁）

1. **一键初始化骨架**（默认自带可运行的 `tests/adapter.test.mjs`）：
   ```bash
   npx elecon init --dir ./school-scripts/<name> --school-id <schoolId> --name "<学校名称>" --yes
   ```
2. **查单一事实源契约**（不要凭记忆手猜字段）：
   ```bash
   npx elecon schema --list
   npx elecon schema notice.list --example
   npx elecon sdk-ref
   ```
3. **本机抓包自动脱敏成离线夹具**（若在浏览器 F12 导出了 `.har` 到 `/tmp/`）：
   ```bash
   npx elecon har inspect /tmp/session.har --host <school-domain>
   npx elecon har sanitize /tmp/session.har --host <school-domain> --out /tmp/sanitized
   ```
4. **编写最小权限实现与离线单测**：
   - 在 `elecon.package.ts` 中用 `defineAdapter(...)` 显式声明 `origins`、`permissions`、`accounts` 与 `capabilities`；
   - `id`、`schoolId` 一经发布不得更改，升级只递增三段版本号；
   - 仅使用 Web 标准 `fetch`/`URL`/`Uint8Array` 与内置 `elecon:html` / `elecon:net` / `elecon:crypto`，禁止依赖 `node:*` 或完整 DOM；
   - 测试推荐使用 `@elecon/sdk/testing` 的 `createAdapterHarness(adapter, { validatorFor })`，覆盖正常解析、空列表、HTTP/重定向失败、页面改版与非法参数。
5. **单命令验证与提 PR**：
   ```bash
   npm ci
   npm run check
   npm run summary
   # 运行全门禁（含 QuickJS、PII 扫描与确定性构建校验）：
   npx elecon verify school-scripts/<name> --json
   ```

## 2. 使用 AI Agent 协作（隐私双域闭环）

本仓内置跨 Agent 规范 [AGENTS.md](./AGENTS.md) 与 3 个标准 Skill（`.agents/skills/`）：
- **新建学校/能力**：调用 `elecon-adapter-create`（先由用户本机执行 `elecon har sanitize`，再让 AI 仅读脱敏样本 + 查 `elecon schema` 编码并循环跑 `elecon verify --json`）。
- **教务改版热修**：填好故障报修 Issue（仅附脱敏差异），调用 `elecon-adapter-fix`。
- **PR 安全初审**：调用 `elecon-adapter-review` 核对权限面与凭据流向。

> **严禁**把真实密码、Cookie 或未脱敏 `.har` 发送给云端 AI 或提交入库；需要实网测试时在本机自行运行 `npx elecon run school-scripts/<name> <cap> --live --redact-for-ai`。

## 3. SDK 升级同步流程

当 `@elecon/sdk` / `@elecon/cli` 发布新版时，两包必须同步升级并运行升级体检：

```bash
npm install -D @elecon/sdk@latest @elecon/cli@latest
npx elecon doctor school-scripts --since <旧版本>
npm run check
```

## 4. 审核与签发红线

- 外部 PR 的 CI 运行在**零 Secret 只读环境**，仅执行校验、离线单测并输出 Manifest 权限摘要，绝不接触任何签名私钥。
- 请勿提交私钥（`*.pem`）或已签名产物（`signed/`）；维护者完成代码与权限边界审查合入主干后，再在受保护发布环境中签发 `.eleconpkg` 并同步更新 `elecon.app` 签名目录。
- **贡献许可**：提交至本仓的新贡献默认按根目录 MIT License 授权；修改自带 `LICENSE` 的目录（如 `school-scripts/xidian/` 的 MPL-2.0）时沿用该目录既有协议。
