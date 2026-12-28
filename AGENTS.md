# AGENTS.md · elecon-adapters（社区适配器仓）

> 当前基线：`elecon-script/1`、`sdkVersion = 1`、能力 `schemaVersion = "1.0"`。本仓以**社区身份**独立维护社区适配器与争议性扩展包，作为普通外部包仓被动消费 Elecon 官方发布的精炼 SDK。

## 硬边界

- **社区身份与官方解耦**：不维护官方基础包（如 `xidian` 基础包保留在官方 `elecon` 仓）；严禁使用官方发布密钥签发本仓任何包；每个社区扩展包使用独立发布者 Ed25519 私钥，通过 `dependencies` 钉扎基础包公钥。
- **被动消费精炼 SDK**：不手拷贝主仓 `contract/`、`tools/` 或 `client/`。`.sdk/` 仅存放 Bot 从 `sdk` 分支同步过来的精炼 `@elecon/sdk` 与 `@elecon/cli` 制品（未来发 npm 后直接切为标准 semver 依赖）。需要修改 SDK/契约请去官方 `elecon` 仓提交并打 `sdk-v*` 标签。
- **纯净 `sdk` 分支隔离**：绝不向 `sdk` 分支提交任何学校适配器代码或抓包夹具，确保 `sdk` 分支随时可作为零学校代码的纯净 SDK 开发起点。
- **通用 VPN 协议外置**：VPN 协议逻辑统一维护在通用社区协议库 `elecon-vpns` 中，本仓 VPN 适配器（如 `xidian-vpn`）只保留学校网关/端点/指纹声明壳，禁止在包内手拷 `vendor/elecon-vpns`。
- **数据卫生**：严禁提交私钥、真实学生隐私、Cookie、学号、抓包原文；所有测试夹具必须合成或脱敏。

## 常用检查

```bash
npm run check          # elecon check school-scripts + 全量离线测试
```
