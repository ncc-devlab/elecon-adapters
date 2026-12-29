# 贡献官方学校适配器包

本仓只接受 `elecon-script/1` 源码包，直接消费 `@elecon/sdk` 与 `@elecon/cli` 完成静态校验、离线单测与打包。开始前请先阅读 [README.md](./README.md) 与 [AGENTS.md](./AGENTS.md)。

## 1. 新增或修复学校包

使用 `@elecon/cli` 初始化骨架，或在 `school-scripts/<name>/` 下修复已有包：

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
- 必须在 `defineAdapter` 中显式声明 `origins`、`permissions`、`accounts` 与 `datasets`；编译器会在构建前静态核对未声明的宿主能力调用。
- 只使用宿主提供的 `fetch` / `Request` / `Response` / `Headers` / `URL`、全局 `elecon` 与内置虚拟模块 `elecon:html` / `elecon:net` / `elecon:crypto`；不依赖 Node 原生模块或完整 DOM。

## 2. 测试与静态校验

- 测试只使用合成 HTML/JSON，严禁提交真实学生信息、Cookie、学号、手机号、私钥或抓包原文。
- 覆盖正常列表、空列表、页面结构变化、HTTP/重定向失败、参数非法与越权链接。
- 运行：

```bash
npm ci
npm run check            # 静态校验全部包 + 运行全部离线单元测试
```

## 3. 审核与签发流程

- 外部 PR 的 CI 仅在零 Secret 环境中执行 `npm ci && npm run check`，绝不接触签名私钥。
- 请勿提交私钥或已签名产物（`signed/`）；维护者完成代码与权限边界审查并合入主干后，再在受保护发布环境中签发 `.eleconpkg` 并同步更新 `elecon.app` 签名索引。
