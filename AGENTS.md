# AGENTS.md · elecon-adapters（官方适配器仓）

> 当前基线：`elecon-script/1`、`sdkVersion = 1`、能力 `schemaVersion = "1.0"`。本仓维护 Elecon 官方学校适配器包并接受外部 PR 实时修复学校接口变动。

## 硬边界

- **仅收录官方合规学校包**：所有包必须源码公开可读、无混淆且可确定性复现 `packageDigest`；不托管商业 VPN 协议包、商业网课增强包或第三方 UGC 社区扩展包。
- **PR CI 与签名私钥物理隔离**：外部 `pull_request` CI 必须零 Secret、只执行静态校验与离线单测；仅在维护者人工审理（重点核对 `manifest.network` 与凭据路径）合入受保护主干后，再由受保护发布环境或离线签名机签发 `.eleconpkg` 与 `elecon.app` 目录索引（参见主仓 ADR-143）。
- **消费公开 SDK 工具链**：不手拷贝主仓 `contract/`、`tools/` 或 `client/`；直接消费 `@elecon/sdk` 与 `@elecon/cli`（`@elecon/sdk` / `@elecon/cli` 正式发布 npm 后即切为标准 npm 依赖）。
- **数据卫生**：严禁提交私钥、真实学生隐私、Cookie、学号、抓包原文；所有测试夹具必须合成或脱敏。

## 常用检查

```bash
npm run check          # elecon check school-scripts + 全量离线测试
```
