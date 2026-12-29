# AGENTS.md · elecon-adapters（官方适配器仓）

> 基线：`elecon-script/1` · `sdkVersion = 1` · 能力 `schemaVersion = "1.0"`。本仓维护 Elecon 官方开源学校适配器包并接收外部 PR 修复学校接口变动。

## 1. 安全与数据硬边界

- **仅收录官方合规公开包**：全部源码清晰可读、无混淆、可确定性复现 `packageDigest`；不托管商业 VPN、第三方网课增强或社区 UGC 扩展包。
- **隐私双域隔离（严禁真实隐私进仓或进上下文）**：绝不要求用户提供真实账号密码或未脱敏原始抓包。本地抓包必须先经 `npx elecon har sanitize <raw.har> --out ...` 脱敏后再交由 AI 分析；所有测试夹具必须 100% 合成或脱敏，严禁提交 Cookie、学号、手机号、身份证、CAS 票据或任何 `.pem` 私钥。
- **PR CI 零 Secret 物理隔离**：外部 `pull_request` CI 仅运行静态校验、隐私扫描、离线单测与权限摘要，严禁触碰签名私钥；由维护者人工审理权限面并合入后，再在受保护环境签发 `.eleconpkg` 与 `elecon.app` 目录索引。
- **绝不伪造数据掩盖故障**：源站维护或 5xx 抛 `errors.unavailable()`，页面改版/结构异常抛 `errors.invalidResponse()`，严禁返回空数组、把未出分成绩填为 `0` 或吞掉宿主取消/受控错误（`errors.isHostError(err)` 必须原样重抛）。
- **QuickJS 运行时边界**：源码仅使用 Web 标准 `fetch`/`URL`/`TextEncoder`/`Uint8Array`、`@elecon/sdk` 与内置虚拟模块 `elecon:html`、`elecon:net`、`elecon:crypto`；严禁导入 `node:*`、`require()`、全局 `Buffer`/`process`/`document`。

## 2. 单一事实源查询（零幻觉，勿凭记忆猜字段）

本仓通过 npm 消费 `@elecon/sdk` 与 `@elecon/cli`（包含当前版本完整 v1.0 契约单一事实源，不要复制主仓源码）：

```bash
npx elecon schema --list                         # 查全部 41 项能力读写属性、缓存策略与关联卡片
npx elecon schema <capability> --example --json  # 查精确输入/输出 Schema 与合法示例（@elecon/cli >= 1.0.0-alpha.4）
npx elecon sdk-ref --json                        # 查最新 SDK 构造器、elecon:html/net/crypto 与宿主错误码
```

> 若当前环境仍为 `@elecon/cli@1.0.0-alpha.3`，可直接读取 `node_modules/@elecon/cli/assets/contract/` 与 `node_modules/@elecon/sdk/*.d.ts`。

## 3. 紧闭环验证与 SDK 升级同步流

- **日常提交前闭环**：
  ```bash
  npm run check                      # 兼容全部版本：静态校验 + 离线单测 +（支持时）PII/QuickJS/确定性门禁
  npx elecon verify school-scripts --json   # (@elecon/cli >= 1.0.0-alpha.4) 全门禁机读报告 + fixHint
  ```
- **升级 `@elecon/sdk` / `@elecon/cli` 同步流程**（两包必须保持版本一致）：
  ```bash
  npm install -D @elecon/sdk@latest @elecon/cli@latest
  npx elecon doctor school-scripts --since <旧版本> --json   # 查看本次 SDK 升级用法改动与受影响文件
  npx elecon verify school-scripts --json                    # 跑通全量契约与测试门禁
  ```

## 4. 内置协作 Skills 与参考案例（`.agents/skills/` · `examples/`）

编写或修复新学校适配器前，优先参照 [examples/README.md](examples/README.md) 提供的 3 套对齐 [`https://sandbox.elecon.app`](https://sandbox.elecon.app) 的可运行范本（覆盖公开 HTML 容错、CAS+AES+双会话 DAG、网页交互+写操作幂等+本地页）作为 Few-shot 蓝本。

| 场景 | Skill |
|---|---|
| 从零新建学校适配器或接入新能力 | [elecon-adapter-create](.agents/skills/elecon-adapter-create/SKILL.md) |
| 修复学校页面/接口改版故障 | [elecon-adapter-fix](.agents/skills/elecon-adapter-fix/SKILL.md) |
| 审阅外部 PR 的权限、凭据与数据卫生 | [elecon-adapter-review](.agents/skills/elecon-adapter-review/SKILL.md) |
