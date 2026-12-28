# elecon-adapters（社区适配器集合仓）

> **社区身份声明**：本仓库由社区独立维护，是众多 Elecon 第三方/社区适配器包仓库中**普通的一个**，不代表 Elecon 官方立场。Elecon 官方基础学校包由官方仓库单独维护；本仓集中维护社区贡献包以及具有争议/扩展性质的社区包（如学习通增强、纯 JS 校园 VPN、匿名评教社区包等），各包均使用独立于官方的发布者 Ed25519 私钥签发。

## 双分支职责设计

| 分支 | 内容与用途 |
|---|---|
| **`sdk`（纯净起点分支）** | 由 `elecon` 主仓发版 Bot 自动推送。**仅包含精炼后的 `@elecon/sdk`、`@elecon/cli`、契约 Schema、内置标准库测试桩与脚手架模板，零学校适配器代码**。任何第三方开发者只需 `git clone --branch sdk --single-branch` 或直接安装该分支的 `.tgz` 制品即可起步开发，无需下载任何学校脚本；即使未来 `main` 社区包全部下架，`sdk` 分支依然是完整、独立的 SDK 开发起点。 |
| **`main`（社区适配器集合）** | 像任何普通第三方仓库一样**被动消费**官方发布的精炼 `@elecon/sdk` 与 `@elecon/cli`（经 `.github/workflows/sync-sdk.yml` 自动提 PR 校验相容性并合并），不再镜像主仓内部 `contract/`、`tools/` 或 `client/` 源码。 |

## 仓内社区包一览

| 路径 | 职责与身份 |
|---|---|
| `school-scripts/xidian-chaoxing/` | 西电学习通（学在西电）本/研社区增强包（独立密钥，依赖西电官方基础包 IDS 会话） |
| `school-scripts/xidian-community/` | 西电社区包（TLSNotary pIDS 匿名身份 + `xidian.one` 教师评价，独立密钥） |
| `school-scripts/xidian-vpn/` | 西电纯 JS 校园 VPN（aTrust / ADR-146，独立密钥；直接依赖通用社区协议库 `elecon-vpns/atrust/elecon`，零 `vendor/` 手拷源码） |
| `school-scripts/fudan/` | 复旦大学本科生院公开通知（社区包） |
| `school-scripts/xjt/` | 西安交通大学教务处公开通知（社区包，列表 + 详情） |
| `school-scripts/thu/` | 清华大学 THU Info 公开公告（社区包，列表 + 详情） |
| `school-scripts/helloworld/` | 离线合成示例包 |

## 常用命令

```bash
npm install
npm run check                  # 用 @elecon/cli 静态校验全部包 + 跑全量合成单元测试
npm run test:vpn               # 仅测试西电 VPN 社区包
npm run test:chaoxing          # 仅测试学习通增强包
npm run test:community         # 仅测试西电社区评教/pIDS 包

# 使用独立社区私钥构建签名包（绝对不得使用官方发布私钥）
ELECON_SCRIPT_KEY=~/keys/elecon/community/xidian-vpn.pem npm run build:xidian-vpn
ELECON_SCRIPT_KEY=~/keys/elecon/community/chaoxing.pem npm run build:xidian-chaoxing
ELECON_SCRIPT_KEY=~/keys/elecon/community/xidian-community.pem npm run build:xidian-community
```

> **提示（`elecon-vpns` 依赖说明）**：`package.json` 中的 `elecon-vpns` 已固定指向公开社区协议仓标签 `"git+https://github.com/ncc-devlab/elecon-vpns.git#v0.1.0"`（无需 SSH 密钥，可直接用于 GitHub Actions CI 与外部开发者 `npm ci`）。本地联动调试 `vpn/elecon-vpns` 未发布修改时，可临时通过 `npm install --no-save ../../vpn/elecon-vpns` 覆盖测试。

仓库规则见 [AGENTS.md](./AGENTS.md)，作者指南见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
