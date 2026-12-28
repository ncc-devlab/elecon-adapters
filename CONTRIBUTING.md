# 贡献社区适配器包

本仓只接受 `elecon-script/1` 源码包，采用**被动消费精炼 `@elecon/sdk` + `@elecon/cli`** 的外部作者模式。开始前请先阅读 [README.md](./README.md) 与 [AGENTS.md](./AGENTS.md)。

## 1. 新增或修改包

使用官方精炼 CLI 初始化骨架，或在 `school-scripts/<name>/` 下维护包源码：

```bash
npx elecon init --dir ./school-scripts/<name> --school-id <schoolId> --name "<学校名称>"
```

一个完整包至少包含：

```text
school-scripts/<name>/
  elecon.package.ts   # 使用 @elecon/sdk 的 defineAdapter / defineVariants 声明清单与入口
  src/index.js        # 业务实现（ES 模块）
  README.md
  tests/*.test.mjs    # 离线合成/脱敏单元测试
```

- `sdkVersion` 固定为 `1`；能力 `schemaVersion` 固定为 `"1.0"`。
- `id`、`schoolId` 一经发布不得更改；升级只递增三段版本号。
- 必须在 `defineAdapter` 中显式声明 `origins`、`permissions`、`accounts`、`tunnels` 与 `datasets`；编译器会在打包前静态核对未声明的宿主能力调用。
- 只使用宿主提供的 `fetch` / `Request` / `Response` / `Headers` / `URL`、全局 `elecon` 与内置虚拟模块 `elecon:html` / `elecon:net` / `elecon:crypto`；不要依赖 Node 原生模块或完整 DOM。
- 校园 VPN 协议复用通用社区库 `elecon-vpns`（如 `import { createEleconAtrustKit } from "elecon-vpns/atrust/elecon"`），禁止在包内手拷 `vendor/elecon-vpns/`。

## 2. 测试与静态校验

- 测试只使用合成 HTML/JSON，严禁提交真实学生信息、Cookie、学号、手机号、私钥或抓包原文。
- 覆盖正常列表、空列表、页面结构变化、HTTP/重定向失败、参数非法与越权链接。
- 运行：

```bash
npm ci
npm run check            # 静态校验全部包 + 运行全部离线单元测试
npm run test:vpn         # 仅运行西电 VPN 包测试
npm run test:chaoxing    # 仅运行西电学习通增强包测试
npm run test:community   # 仅运行西电社区评教/pIDS 包测试
```

## 3. 打包与独立密钥签发

```bash
# 使用独立社区私钥构建签名包（绝对禁止使用官方发布密钥）
ELECON_SCRIPT_KEY=~/keys/elecon/community/<pkg>.pem \
  npx elecon build --project school-scripts/<name> --out-dir school-scripts/<name>/signed
```

- 发布私钥与已签名产物（`signed/`）不得提交入库；CI 仅执行静态校验与离线测试，不持有私钥。
- 扩展包若依赖学校官方基础包（如共享 IDS 会话），须通过 `dependencies` 钉扎基础包发布者公钥与兼容版本区间。

## 4. 精炼 SDK 同步机制

本仓不再镜像主仓内部 `contract/`、`tools/` 或 `client/`：

- **`sdk` 分支**：由官方 `elecon` 主仓在打 `sdk-v*` 标签后通过 `publish-sdk.yml` 自动导出并推送，仅含精炼 `@elecon/sdk`、`@elecon/cli` 与模板（零学校代码）。
- **`main` 分支**：通过 `.github/workflows/sync-sdk.yml` 被动响应 `sdk-updated` 事件（或手动 `workflow_dispatch`），拉取最新 `.sdk/elecon-{sdk,cli}.tgz` 与 `.sdk/SDK_VERSION.json`，刷新 `package-lock.json` 并运行 `npm ci && npm run check` 验证全部社区包相容性后自动提 PR。
- 如需变更契约或 SDK/CLI 能力，请先向官方 `elecon` 仓库提交并在发版时推送新的 `sdk-v*` 标签。
