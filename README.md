# elecon-adapters

elecon 学校源码包（`elecon-script/1`）的**唯一源码维护仓**。本仓负责包的协议实现、合成测试、清单与发版构建；核心只消费签名后的 `.eleconpkg` 产物，不再维护学校包源码。

- 当前单一基线：`elecon-script/1`、`sdkVersion = 1`、能力 `schemaVersion = "1.0"`。
- `contract/` 与 `tools/` 是核心仓的只读镜像，保证本仓独立安装即可校验与打包；请勿手改。
- `school-scripts/` 是包源码。西电本科生、研究生与学习通增强包已从核心迁入，后续以本仓为准。

## 目录

| 路径 | 职责 |
|---|---|
| `school-scripts/xidian/` | 西电本/研基础包源码、测试、清单与许可证 |
| `school-scripts/xidian-chaoxing/` | 西电学习通本/研增强包源码、测试与许可证 |
| `school-scripts/fudan/` | 复旦大学本科生院公开通知（社区候选） |
| `school-scripts/xjt/` | 西安交通大学教务处公开通知（社区候选，列表 + 详情） |
| `school-scripts/thu/` | 清华大学 THU Info 公开公告（社区候选，列表 + 详情） |
| `school-scripts/helloworld/` | 离线合成示例，用于验证工具链 |
| `school-scripts/_template/` | 核心作者模板镜像 |
| `contract/` | 包清单、能力 Schema、SDK 类型（核心镜像） |
| `tools/` | 打包、签名、构建与扫描工具（核心镜像） |
| `scripts/check-packages.ts` | 全包静态校验，不执行学校代码 |

## 常用命令

```bash
npm ci
npm run check              # SDK 类型 + 全包静态校验 + 全部包合成回归
npm run test:xidian        # 只跑西电基础包回归
npm run test:chaoxing      # 只跑学习通增强包回归

# 构建并签名（需要发布者私钥，默认读取 .elecon/keys/daily-test.pem 或 ELECON_SCRIPT_KEY）
npm run package:xidian
npm run package:xidian-chaoxing
```

社区单包直接调用核心打包器：

```bash
npm run scripts:package -w tools -- \
  --manifest school-scripts/fudan/manifest.json \
  --source school-scripts/fudan/src/index.js \
  --out dist/community-fudan-notices.eleconpkg
```

> 西电与学习通的构建使用固定发布者指纹校验；没有对应私钥时只能运行静态校验与测试，不能生成可发布产物。

## SDK 同步

`contract/`、`tools/`、`school-scripts/_template/`、`school-scripts/test-support/` 与测试用 `client/assets/stdlib/html.bundle.js` 是核心仓的只读镜像。同步只从**核心提交**读取，不使用核心工作区：

```bash
npm run sync:sdk -- --core ~/projects/elecon --commit <core-sha>
npm run check:sdk-revision
```

同步会整体替换上述路径并写入 `SDK_REVISION.json`（核心提交 + 每个路径的树哈希）。CI 的 `check:sdk-revision` 会拒绝未记录的手改或漏同步。公开仓 CI 不访问私有核心仓；由维护者本地或核心侧受控任务发起同步 PR。

## 发版与核心同步

1. 在本仓修改源码并递增 `manifest.version`；同一版本号的任何字节变化都会被客户端拒绝。
2. 通过 `npm run check` 与对应包回归。
3. 维护者使用离线/受保护密钥生成签名包，记录 `digest` 与发布台账。
4. 核心只接收已签名产物或由 CI 生成的构建产物，不再从本仓拉取源码，也不在本仓之外维护学校协议。

## 许可

各包遵循子目录内的许可证声明。`xidian`、`xidian-chaoxing` 为 MPL-2.0；社区候选包的许可状态以各自 `README.md` 为准。核心 MIT 许可不自动覆盖学校协议实现。

作者流程见 [CONTRIBUTING.md](./CONTRIBUTING.md)，仓库规则见 [AGENTS.md](./AGENTS.md)。
