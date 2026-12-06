# AGENTS.md · elecon-adapters

> 当前基线：`elecon-script/1`、`sdkVersion = 1`、能力 `schemaVersion = "1.0"`。本仓是学校包源码的唯一维护位置；核心只消费签名产物。

## 硬边界

- **单一基线**：不在预发阶段堆叠历史版本或兼容分支。契约变化同步更新本仓 `contract/` 镜像与全部包。
- **只读镜像**：`contract/`、`tools/`、`school-scripts/_template/`、`school-scripts/test-support/` 与测试用 `client/assets/stdlib/html.bundle.js` 来自核心仓，手改会在下次同步时丢失。需要变更先改核心，再用 `npm run sync:sdk -- --core <path> --commit <sha>` 整体同步；`SDK_REVISION.json` 记录固定提交与树哈希，CI 会校验。
- **不执行学校代码做校验**：`npm run check` 只做静态解析、清单策略与文件图校验；不得为了“验证”而运行真实学校请求或执行任意脚本。
- **密钥与隐私**：禁止提交发布私钥、真实账号、Cookie、学号、手机号、抓包原文或未脱敏日志。测试夹具必须合成或脱敏。
- **包身份**：`id`、`schoolId` 与发布者公钥绑定发布记录；版本号递增后才允许改变内容。
- **副作用**：写操作必须由明确前台交互触发；列表/预取不得发起写命令，结果未知时不得自动重发。

## 工作方式

- 先核对 `git status`，保护未提交改动；单一目的原子提交。
- 修改包后至少运行 `npm run check`；涉及西电/学习通时再运行对应回归。
- 发布签名由维护者在受保护环境完成；CI 不持有密钥。
- 文档只描述当前架构与当前包状态，不保留旧 bundle/validator 流程的施工说明。

## 入口

| 内容 | 位置 |
|---|---|
| 包源码与测试 | `school-scripts/` |
| 清单与能力契约 | `contract/script-package.schema.json`、`contract/schema/` |
| 打包/签名工具 | `tools/src/script/` |
| 作者流程 | `CONTRIBUTING.md` |
