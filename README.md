# Elecon Script SDK (`sdk` 分支 · 纯净开发起点)

本分支由 `elecon` 主仓自动化流水线导出，**仅包含精炼后的 `@elecon/sdk`、`@elecon/cli`、契约 Schema、内置标准库测试桩与脚手架模板，不包含任何学校适配器代码**。

- 基线：`elecon-script/1` · `sdkVersion = 1` · `schemaVersion = "1.0"`
- 导出版本：`1.0.0-alpha.2`（核心提交：`24905e1d1b85`）

## 方式一：只下载 SDK 分支作为新项目起点（无需下载任何学校脚本）

```bash
git clone --branch sdk --single-branch https://github.com/ncc-devlab/elecon-adapters.git my-school-adapter
cd my-school-adapter
npm install
npx elecon init --dir ./my-school --school-id myschool --name "示例大学"
npx elecon check ./my-school
```

## 方式二：在任意已有仓库中直接引用预打包 SDK

在你的适配器仓库 `package.json` 中加入（后续发布到 npm 后可直接替换为 `"^1.0.0"`）：

```json
{
  "devDependencies": {
    "@elecon/sdk": "https://raw.githubusercontent.com/ncc-devlab/elecon-adapters/sdk-v1.0.0-alpha.2/dist/elecon-sdk.tgz",
    "@elecon/cli": "https://raw.githubusercontent.com/ncc-devlab/elecon-adapters/sdk-v1.0.0-alpha.2/dist/elecon-cli.tgz"
  }
}
```

运行测试时通过 `@elecon/cli/register-stdlib` 自动解析内置虚拟模块（`elecon:html` / `elecon:net` / `elecon:crypto`）：

```bash
node --import @elecon/cli/register-stdlib --test tests/*.test.mjs
npx elecon check ./my-school
npx elecon build --project ./my-school --key ./publisher.pem --out-dir ./dist
```
