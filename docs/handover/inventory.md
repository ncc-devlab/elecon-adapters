# 盘点与有效性裁定

## 1. git 拓扑

| 仓 | 路径 | HEAD | 分支/状态 | 与主线的距离 |
|---|---|---|---|---|
| 本仓 | `~/projects/elecon-adapters` | `e0ccfb3` | `main` | 2026-09-12 基线；5 个西电文件未提交 |
| 本仓 worktree | `~/projects/elecon-adapters-refactor` | `5e5eb54` | `refactor/source-packages` | 在 `e0ccfb3` 之上 **1 个提交**，未推送 |
| 核心仓 | `~/projects/elecon` | `ae035229` | `main` | 2026-12-06 |
| 核心 worktree | `~/projects/elecon-trusted-scripts` | `33bcdc4a` | detached HEAD | 落后核心 `main` **565 个提交** |

相关本地引用：

- `archive/pre-source-packages-20261125` 指向 `e0ccfb3`，是**迁移前**基线，不是迁移提交。
- `refactor/source-packages` 指向 `5e5eb54`；即使移除 worktree，该提交仍由分支保留。
- `33bcdc4a` 是核心 `main` 的祖先，其内容仍在核心历史中可查。

## 2. `elecon-adapters-refactor`（`5e5eb54`）

### 2.1 方向

该提交把社区仓改造成 **受信学校源码包** 作者仓：

- 包格式 `elecon-script/4`，SDK28/29，能力契约 `elecon.notice.list@1.1`。
- vendor 固定核心提交 `f25b5074`，并移除 V1 的 Broker/Masker、bundle/catalog 与相关 validator。
- 只保留 `school-fudan`、`school-xjt`、`school-helloworld` 三个新身份包；撤下 `school-thu` 与 `school-xidian`。

`f25b5074` **不是核心 `main` 的祖先**，只在 `docs/repository-audit-20261125`、`fix/host-lifecycle-ownership`、`refactor/repository-slimdown-ci` 等旁支上。核心随后以 `d6670183 refactor!: reset contract, school-scripts, and client to unified v1 baseline` 收敛到 `elecon-script/1` / `sdkVersion = 1`。因此该 worktree 的版本号、SDK 与部分 schema 引用与当前主仓不一致。

### 2.2 逐项裁定

| 路径 | 内容 | 裁定 | 说明 |
|---|---|---|---|
| `README.md`、`AGENTS.md`、`CONTRIBUTING.md` | `/4` + SDK28/29 作者流程 | **失效** | 当前主仓为单基线 `elecon-script/1`；照做会写出主仓不接受的包 |
| `vendor/` | 核心 `f25b5074` 镜像 | **失效** | 镜像含 sdk17/28/29 与旧签名实现；与当前契约和工具链断代 |
| `scripts/packages.mjs`、`scan.mjs`、`test-support.mjs` | `/4` 的发现、构建、扫描与测试支撑 | **失效** | 依赖 `/4` manifest 与 SDK 类型 |
| `tests/mirror.test.mjs`、`packages.test.mjs`、`scan.test.mjs` | 作者工具回归 | **失效** | 断言对象是旧镜像与旧包格式 |
| `adapters/school-fudan/` | `community-fudan-notices`，SDK28，`notice.list@1.1` | 代码**失效**，知识**有效** | 端点、选择器、边界与许可信息提炼进学校知识 |
| `adapters/school-xjt/` | `community-xjt-notices`，SDK28，`notice.list@1.1` | 代码**失效**，知识**有效** | 挑战页失败语义与合成夹具结构可参考 |
| `adapters/school-helloworld/` | `community.hello` 合成示例 | 代码**失效** | 当前主仓已有自己的 `_template` 与示例 |
| `docs/migration.md` | 迁移基线、五份西电未提交文件核对、许可与验收边界 | **有效（作历史记录）** | 其中“当前格式/当前核心提交”等表述已被主仓取代，引用时只取事实与核对结论 |
| `docs/schools.md` | 各校保留/撤下原因与待办 | **有效（作历史记录）** | 学校处置结论仍成立，版本号需按当前主仓更新 |
| `docs/maintenance.md` | 镜像来源、核心自动推送工作流的风险 | **有效（作历史记录）** | 核心工作流现状需重新核对；不要据此操作 |
| `LICENSES/`、`THIRD_PARTY.md`、各包 `LICENSE.md` | 许可证据与第三方清单 | **有效** | 见 [licensing.md](licensing.md) |
| `dist/` | 本地构建产物 | **无效** | 未提交，且对应 `/4` |

### 2.3 该提交中值得保留的判断

- 迁移前基线是 `e0ccfb3`；旧包身份、凭据、批准记录**不自动继承**。
- 西电活跃维护在主仓 `school-scripts/xidian/`，学习通增强在 `school-scripts/xidian-chaoxing/`；社区仓不复制签发同一包 ID。
- 清华旧包声明了通知、成绩、课表、校园卡，但没有 tracked 合成回归；通知依赖 WebVPN 登录，不能称公开无凭据。替换 manifest 不能补齐认证与业务正确性。
- 旧公开仓没有根 LICENSE，不能从核心 MIT 推定旧学校代码也是 MIT。
- 五份西电本地改动与核心实现的等价/差异已逐项核对，结论见 [school-knowledge.md](school-knowledge.md#西电五个未提交文件)。

## 3. `elecon-trusted-scripts`（`33bcdc4a`）

### 3.1 方向

该快照对应 2026-10-29/30 的 **SDK2 受信学校脚本** 路线：用户导入源码包，脚本直接读写当前学校凭据，使用白名单网络与可见浏览器 DOM；V1 官方 bundle 路径保留。仓库同时包含当时的 `client/`、`contract/`、`tools/`、`server/`、`deploy/`、`release/` 全量核心内容。

该路线已被后续 565 个提交取代，包括 V2 ADR 重写、v1 单基线重置、凭据/H/S 存储收敛、包布局与签名格式变更。**不要把该快照当作当前核心文档使用。**

### 3.2 逐项裁定

| 路径 | 内容 | 裁定 | 说明 |
|---|---|---|---|
| `client/`、`server/`、`contract/`、`tools/`、`deploy/` | 2026-10-30 的核心全量快照 | **失效** | 与当前核心断代；只用于追溯历史决策 |
| `adapters/`（`_stdlib`、`_template/trusted`、`_canary`、`school-helloworld`） | 旧核心 adapter 模板与示例 | **失效** | 当前核心模板在 `school-scripts/_template/` |
| `school-scripts/xidian/` | SDK2 数据包 `0.6.0` + 登录包 `0.1.0` | 代码**失效**，协议知识**有效** | 11 个能力的字段、限制与参考源码行号仍有价值 |
| `docs/reference/xidian_script_update.md` | 与 Traintime PDA `e780e4d0` 的逐项对照 | **有效** | 提炼进学校知识；行号只对应参考提交 |
| `docs/reference/xidian_mint_closed_loop_plan.md` | SSO 母票 + 静默 mint 的全闭环计划 | **失效（历史）** | 当前核心以官方页面登录与账号会话图为主，方案已重写 |
| `docs/reference/xidian_smoke_runbook.md` | 母票 mint 真机冒烟 | **失效（历史）** | 依赖当时的 debug minter 装配 |
| `docs/reference/adapter_bundle_primer.md` | `elecon-bundle/3`、digest v2、角色链 | **有效** | 与本仓当前 `scripts/build-bundle.mjs` 一致，提炼进 [adapter-release.md](adapter-release.md) |
| `docs/reference/adapter_release.md` | 打包、签名、端点 D runbook | **部分有效** | bundle 格式仍有效；核心已移除 adapter bundle 的 signer/bootstrap，签名步骤不可照抄 |
| `docs/reference/signing_ceremony.md` | YubiKey 离线 ceremony | **部分有效（历史）** | 信任模型原则仍有效；adapter bundle 签名工具链已不在核心，需维护者决定 |
| `release/adapter-release-ledger.json` | 11 条发布记录 | **有效（历史事实）** | 5 条 complete、6 条 incomplete；见下 |
| `release/revocation.json` | sequence 3，空 entries，`killSwitch: false` | **有效（历史事实）** | 2026-09-12 状态，不代表当前线上 |
| `docs/planning/trusted_scripts.md` | SDK2 实施与验证记录 | **有效（历史证据）** | 记录 STRING_ROPE 跨桥缺陷等真实发现 |
| `docs/reference/trusted_scripts_dependencies.md` | file_picker 等依赖许可 | **有效（历史证据）** | 依赖已随路线更替，许可分类方法可参考 |
| `docs/research/`、`docs/probes/` | 当时的研究与探针 | **待核实** | 多数已在核心后续文档中重写；引用前先对照当前核心 |

### 3.3 发布台账可读事实

`release/adapter-release-ledger.json`（`format: elecon-adapter-release-ledger/v1`）：

| adapterId | 版本 | 状态 | digest 前缀 |
|---|---|---|---|
| `school-fudan` | 0.1.0 | incomplete | `dc4ef82e3bd6` |
| `school-fudan` | 0.1.1 | complete | `59c632d58996` |
| `school-helloworld` | 0.1.0 | incomplete | `8a6ab755e5c3` |
| `school-helloworld` | 0.1.1 | complete | `ebc14c0306de` |
| `school-thu` | 0.1.0 | incomplete | `5f46709f9ec1` |
| `school-thu` | 0.1.1 | complete | `cba878ad987c` |
| `school-xidian` | 0.3.0 | incomplete | `4a1031df1dd8` |
| `school-xidian` | 0.3.1 | incomplete | `56056b260c54` |
| `school-xidian` | 0.4.1 | complete | `6e6f196c049c` |
| `school-xjt` | 0.1.0 | incomplete | `7377d235fc96` |
| `school-xjt` | 0.1.1 | complete | `64fde67426d6` |

这组记录**早于本仓 `main` 的 0.2.0 版本**，不能当作当前发布状态。它只能说明：当时的 keyId 为 `elecon-official-ncc-1`，且 incomplete 记录明确缺少 `sourceCommit`、`signedAt`、`signer`、`reviewReference`。

## 4. 明确未导入的内容

- ❌ 任何 `elecon-script/4`、SDK28/29 的 manifest、SDK 类型、builder、validator 或 vendor 镜像。
- ❌ SDK2 的 `login.manifest.json`、登录包、旧 `client/` 代码与 `_template/trusted`。
- ❌ 旧 bundle、catalog、bootstrap、签名资产、发布 ledger 的 JSON 原文。
- ❌ 未脱敏的抓包、真实账号、真实 Cookie、设备标识或任何密钥材料。
- ❌ 对两个 worktree 的删除、移动或提交操作。

## 5. 对当前仓的影响

本仓 `main` 仍是 `elecon-bundle/3` + `requestGraph` 的社区 adapter 链路，核心 v1 已不再通过 `adapters.pin` 拉取本仓。也就是说：

- 本仓的校验与 bundle 流程仍自成体系，`npm run check` 仍是有效闸门。
- 但“社区 adapter 如何进入核心发行”这一环在核心 v1 之后没有现成文档；[adapter-release.md](adapter-release.md) 只记录格式与本仓可执行部分，不虚构签名链路。
- 是否继续维护该链路、还是把学校逻辑全部收敛到核心 `school-scripts/`，属于维护者决策，本轮不做判断。
