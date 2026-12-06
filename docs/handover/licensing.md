# 许可与来源

本文件只记录证据与边界，**不授予任何新许可证**。

## 1. 本仓自身

| 项 | 状态 |
|---|---|
| 根 `LICENSE` / `COPYING` / `NOTICE` | **不存在** |
| 各 adapter 目录内 `LICENSE` | **不存在** |
| 结论 | 本仓整体授权状态未明示；不能把 `vendor/` 镜像中的核心 MIT 文本当作本仓源码的授权 |

`vendor/` 是核心单向镜像。镜像内文件的许可随其来源（核心 MIT、HTML 标准库第三方声明等），不改变 `adapters/` 下社区源码的权利状态。

## 2. 迁移工作的许可结论（来自 `elecon-adapters-refactor@5e5eb54`）

该提交新增了以下记录，可作为证据索引，但**不构成重新授权**：

| 文件 | 作用 |
|---|---|
| `adapters/school-fudan/LICENSE.md` | 来源记录：基线 `e0ccfb3`、目录无 LICENSE、DanXi 提及未证实派生关系 |
| `adapters/school-xjt/LICENSE.md` | 来源记录：保留通知区结构知识，源码/夹具重写为合成，旧反爬与运行时接口未保留 |
| `THIRD_PARTY.md` | 依赖与许可清单 |
| `LICENSES/elecon-MIT.txt` | 核心 MIT 文本副本 |
| `LICENSES/html-stdlib/*` | htmlparser2、css-select、domhandler 等上游许可文本 |

关键判断：

- 迁移前公开仓没有根 LICENSE，也没有学校目录的 LICENSE/NOTICE/COPYING。**不能从核心 MIT 推定旧公开仓内容也是 MIT**。
- 复旦历史说明提到 DanXi selector 的请求结构来源；这**不能单独证明**当前 JS 的复制关系或已获许可。
- 西交旧 spike 的固定指纹与回放代码已撤下；当前源码与 `fixtures/notices.html` 为重新编写，仍需维护者确认权利。
- 清华旧包同样缺少来源与许可记录，不能因“来源可追溯”就写成“已获准重新分发”。

## 3. 核心学校脚本的许可

来源：`elecon@ae035229:school-scripts/`。

| 目录 | 许可 | 说明 |
|---|---|---|
| `school-scripts/xidian/` | **MPL-2.0** + `RUISI-LICENSE.txt`（BSD-3-Clause 来源说明） | 参考 Traintime PDA；不能因核心根 MIT 而重标为 MIT |
| `school-scripts/xidian-chaoxing/` | **MPL-2.0**；`dist/CHAOXING-LICENSE.txt` | 生成包内保留版权与来源说明 |

因此：

- 本仓不得把核心西电/学习通源码复制进来后按本仓许可重新发布。
- 若未来移植任何核心代码，必须保留 MPL 文件级 copyleft、版权声明与来源说明。
- 社区仓新增的学校源码应在目录内明确自身许可，不能默认继承核心 MIT。

## 4. 依赖许可

### 本仓当前（`main@e0ccfb3`）

来源：`package.json`、`vendor/MIRROR.md`。

| 组件 | 用途 | 许可 |
|---|---|---|
| `ajv`、`ajv-formats` | manifest / schema 校验 | MIT |
| `esbuild` | 编译检查 | MIT |
| `tsx` | 运行镜像 TypeScript 工具 | MIT |
| `typescript` | JS AST 解析 | Apache-2.0 |
| `@elecon/broker-primitives` | validator 的 url-match 原语 | 随 `vendor/packages/broker-primitives` |
| HTML 标准库 | `elecon:html` 及离线测试 | 上游第三方声明（htmlparser2、css-select、domhandler、domutils 等） |

开发工具不进入 adapter bundle。`vendor/packages/broker-primitives/dist` 是本仓 `.gitignore` 的显式例外，属于受控镜像。

### 迁移工作新增（`refactor/source-packages`）

`THIRD_PARTY.md` 另列 `@types/node`（MIT）与 HTML stdlib 的完整依赖集；这些仅用于作者侧测试，不进入学校包。当前主仓 `main` 不使用 `/4` 构建链，因此该清单不能直接套用。

### 历史 SDK2 快照（`elecon-trusted-scripts@33bcdc4a`）

`docs/reference/trusted_scripts_dependencies.md` 记录当时新增 `file_picker 13.1.0`（MIT）及其传递依赖：

- MIT：`android_file_picker`、`file_picker*`、`petitparser`、`xml`
- BSD-3-Clause：`cross_file`、`ffi_leak_tracker`、`win32`
- MPL-2.0：`dbus`（Linux 文件选择器引入）

该路线已被取代，上述依赖不再属于当前核心或本仓；仅作为“传递依赖也要逐个读 LICENSE，不能一律当 MIT”的方法示例。

## 5. 发布台账与密钥

历史 `release/adapter-release-ledger.json` 记录的 keyId 为 `elecon-official-ncc-1`，并有 6 条 incomplete 记录缺少 `signedAt`、`signer`、`reviewReference`、`sourceCommit`。这只证明当时存在发布记录结构，**不证明**：

- 当前仍使用同一密钥；
- 任何包已通过人工签收；
- 任何 digest 仍对应线上可分发字节。

本仓与两个 worktree 均未包含私钥、PIN、PKCS#11 材料或签名令牌。

## 6. 再分发前的检查

1. 确认每个 adapter 目录的来源、作者与许可，补齐 `LICENSE`/来源说明。
2. 保留原有版权文字与第三方声明，不把核心 MIT 覆盖到 MPL 或未知权利代码上。
3. 确认 fixture 为合成或脱敏，且不含真实学生数据、凭据或带 token URL。
4. 确认生成包保留许可与来源文件（如核心西电/学习通包的 `LICENSE`、`RUISI-LICENSE.txt`、`CHAOXING-LICENSE.txt`）。
5. 以上确认由维护者完成；自动测试通过不等于获得再分发授权。
