# vendor/ — 核心镜像（只读，勿手改）

本目录来自私有核心仓的**手工单向同步**。核心 v1 已删除 adapter 工具链与自动镜像脚本，因此本次是
**最后一次可对齐的上游快照**；之后 contract / validator 由本仓自行维护，不再有自动覆盖。

| 项 | 来源 | 用途 |
|---|---|---|
| `contract/` | core `2dc9811f` 的 `contract/` | manifest / capability / schema / golden 契约（validator 据此校验） |
| `adapters/_stdlib/` | core `adapters/_stdlib/` | `elecon:html` stdlib（bundle + 版本，供 stdlibMin 校验）；版本 = 1.0.0 |
| `adapters/_template/` | core `d8370926` 的 `adapters/_template/` | 贡献脚手架（declarative / imperative） |
| `tools/src/{validator,adapter-policy}/` | core `2dc9811f` 的 `tools/src/` | CI 静态闸门（§2.10）；**不含 signer** |
| `packages/broker-primitives/` | core `2dc9811f` 的 `src/` + 本地 `tsc` 构建的 `dist/` | validator 依赖的 url-match 原语 |

- 源版本（legacy adapter 线最后一版）：`2dc9811f7dae7a176015679ce7f2200215a73a38`（2026-11-17）
- 删除上游的提交：`7ac4632b chore(legacy): remove V1 toolchain and align source release gates`（2026-11-17）
- 旧镜像基线：`d8370926f235e8130e8a4123b0c8ed8d94951c4f`（2026-09-12）
- stdlib 版本：1.0.0

## 与上游的差异

- `adapters/_template/` **保留 `d8370926` 的 declarative / imperative 模板**。`2dc9811f` 已把该目录改成
  source-package 的 `trusted/` 模板，不适用于本仓当前的 `elecon-bundle/3` 链路。
- `packages/broker-primitives/dist/` 在核心是构建产物、不随 Git 归档；本仓按镜像来的 `src/` 与
  `tsconfig.json` 用 `tsc -p` 生成，并继续作为受控文件提交（`.gitignore` 已有显式例外）。
- `tools/src/scanner/` 已按维护者决定在 2026-12-06 移除；PII / 凭证等价物检查改为提交前人工复核。
- 不包含核心的 `graphify-out/` 本地分析产物（约 6 MB，非契约面）。
- 不包含核心当前 v1 的 `contract/script-sdk/` 使用方式；镜像里的 `script-sdk/` 仅作为历史契约副本存在，
  本仓 adapter 不使用它。

> 若核心 tool 依赖（ajv / ajv-formats / tsx / typescript）版本变化，需同步更新公开仓根 `package.json`。
> 修改 `vendor/` 前先确认上游没有更新；本仓不再有自动镜像可回滚。
