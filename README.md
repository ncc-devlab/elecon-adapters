# elecon-adapters（官方开源学校适配器仓）

本仓库托管 Elecon **官方维护并开源接收外部 PR 修复**的学校适配器包（`elecon-script/1`，`sdkVersion = 1`，`schemaVersion = "1.0"`），通过 npm 消费 `@elecon/sdk` 与 `@elecon/cli` 完成静态校验、离线单测与打包签发。

> **边界说明**：本仓库仅收录合规、公开可读的官方学校适配器包；涉及商业 VPN 协议、第三方网课增强或独立社区 UGC 服务的非官方扩展包不在此仓库托管，亦不进入 `elecon.app` 官方索引。

## 仓内包一览

| 路径 | Package ID | 说明 |
|---|---|---|
| `school-scripts/xidian/` | `school-xidian-undergraduate` / `school-xidian-postgraduate` | 西安电子科技大学本/研官方基础包（教务、课表、成绩、考试、空教室、通知、一卡通、图书馆、水电空调、黄页、教师检索；MPL-2.0） |
| `school-scripts/fudan/` | `school-fudan` | 复旦大学本科生院公开通知 |
| `school-scripts/xjt/` | `school-xjtu` | 西安交通大学教务处公开通知（列表 + 详情） |
| `school-scripts/thu/` | `school-thu` | 清华大学 THU Info 公开公告（列表 + 详情） |
| `school-scripts/helloworld/` | `example-hello` | 离线合成示例包（不进入官方目录） |

## 模拟靶场与 3 套参考案例（`examples/`）

配合公开合成靶场 [`https://sandbox.elecon.app`](https://sandbox.elecon.app)（`example1/2/3.sandbox.elecon.app`），[examples/README.md](./examples/README.md) 提供 3 套覆盖公开 HTML 容错、CAS SSO + AES-CBC + 双会话 DAG + 极端教务、网页交互认证 + 设置项 + 写操作幂等性 + 零出网本地页的可运行范本，支持 `npx elecon preview ./examples/<case> --live` 本机免真机预览。

## 常用命令

```bash
npm ci
npm run check          # 静态校验全部官方包与参考案例 + 运行全量离线单元测试
npm run summary        # 生成 Manifest 与权限面审查表

# 免真机一键在浏览器预览参考案例（@elecon/cli >= 1.0.0-alpha.5）
npx elecon preview ./examples/01-portal-notices --live
npx elecon preview ./examples/02-cas-academic --live
npx elecon preview ./examples/03-interactive-write --live

# 升级 @elecon/sdk 与 @elecon/cli（>= 1.0.0-alpha.4 启用全门禁与升级自检）
npm install -D @elecon/sdk@latest @elecon/cli@latest
npx elecon doctor school-scripts --since 1.0.0-alpha.3
npx elecon verify school-scripts --json

# 使用通用签名脚本构建官方签名包（外部 PR CI 不持有私钥；密钥不存在时 fail-closed）
npm run sign -- --target xidian --key <path/to/official-packages.pem>
npm run sign -- --target all --key <path/to/official-packages.pem>
# 同步西电随行预置包到客户端目录：
npm run sign -- --target xidian --key <path/to/official-packages.pem> --sync-client <path/to/elecon/client/assets/school-scripts>
```

AI Agent 协作规则见 [AGENTS.md](./AGENTS.md) 与 `.agents/skills/`，人类贡献者最短路径见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
