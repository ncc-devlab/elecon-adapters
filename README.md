# elecon-adapters

Elecon 社区学校源码包的贡献仓库。当前采用 **`elecon-script/4`**，支持 SDK28/29；学校逻辑使用普通 JavaScript ES 模块，构建为单个入口后签发。用户在客户端检查学校、网络范围与发布者，再批准具体内容摘要。

核心维护 SDK、领域契约和通用作者工具，通过 [`vendor/`](vendor/MIRROR.md) 的固定快照交付。本仓维护社区源码、合成测试和作者流程；独立安装不需要核心检出或发布密钥。

```bash
npm ci
npm run check
npm run list
npm run build -- --adapter=school-helloworld
```

需要 Node.js 20.19+。`check` 检查 SDK 类型、清单与能力版本、模块构建、数据扫描，并运行离线回归及临时密钥签发/验签测试。`build` 在 `dist/<目录>/` 输出待审阅源码，不签名。完整签发与导入步骤见 [贡献指南](CONTRIBUTING.md)。

| 目录 | 当前范围 |
|---|---|
| [`school-helloworld`](adapters/school-helloworld/) | 新身份 `community.hello`；无网络合成通知示例 |
| [`school-fudan`](adapters/school-fudan/) | 公开通知迁移候选；合成回归，真实学校与历史许可待确认 |
| [`school-xjt`](adapters/school-xjt/) | 公开通知迁移候选；挑战页明确失败，真实学校与历史许可待确认 |

清华旧包未满足迁移条件；西电基本包与学习通增强包继续由核心 `school-scripts/` 维护，不在此复制签发。各校细节见 [学校范围](docs/schools.md)，旧包及本地改动去向见 [迁移记录](docs/migration.md)。候选包通过自动测试不代表正式学校支持或已发布。

| 路径 | 职责 |
|---|---|
| `adapters/` | 当前源码包、合成夹具、离线测试与来源说明 |
| `scripts/`、`tests/` | 社区仓自己的发现、构建、验证与回归 |
| `vendor/` | 干净核心提交的一次性镜像，不手改 |
| `docs/` | 迁移、学校范围和维护流程 |
| `dist/` | 本地构建交接物，Git 忽略 |

V1 manifest、Broker/Masker、旧 bundle/catalog 命令及其依赖已退出当前流程；历史内容保留在 Git 基线 `e0ccfb358b5fa851778c1d2a32bb9fe1a09d7cdb`。不自动继承旧包身份、凭据或批准记录。

依赖与许可见 [THIRD_PARTY.md](THIRD_PARTY.md)。核心镜像更新方式及尚需处理的远端自动推送配置见 [维护说明](docs/maintenance.md)。
