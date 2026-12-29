# elecon-adapters（官方开源学校适配器仓）

本仓库托管 Elecon **官方维护并开源接收外部 PR 修复**的学校适配器包（`elecon-script/1`，`sdkVersion = 1`，`schemaVersion = "1.0"`），通过 npm 消费 `@elecon/sdk` 与 `@elecon/cli` 完成静态校验、离线单测与打包签发。

> **边界说明**：本仓库仅收录合规、公开可读的官方学校适配器包；涉及商业 VPN 协议、第三方网课增强或独立社区 UGC 服务的非官方扩展包不在此仓库托管，亦不进入 `elecon.app` 官方索引。

## 仓内包一览

| 路径 | 说明 |
|---|---|
| `school-scripts/fudan/` | 复旦大学本科生院公开通知 |
| `school-scripts/xjt/` | 西安交通大学教务处公开通知（列表 + 详情） |
| `school-scripts/thu/` | 清华大学 THU Info 公开公告（列表 + 详情） |
| `school-scripts/helloworld/` | 离线合成示例包 |

## 常用命令

```bash
npm ci
npm run check          # 静态校验全部包 + 运行全量离线单元测试
npm run summary        # 生成 Manifest 与权限面审查表

# 升级 @elecon/sdk 与 @elecon/cli（>= 1.0.0-alpha.4 启用全门禁与升级自检）
npm install -D @elecon/sdk@latest @elecon/cli@latest
npx elecon doctor school-scripts --since 1.0.0-alpha.3
npx elecon verify school-scripts --json

# 使用官方发布私钥构建签名包（外部 PR CI 不持有私钥）
ELECON_SCRIPT_KEY=<path/to/official-publisher.pem> \
  npx elecon build --project school-scripts/<name> --out-dir school-scripts/<name>/signed
```

AI Agent 协作规则见 [AGENTS.md](./AGENTS.md) 与 `.agents/skills/`，人类贡献者最短路径见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
