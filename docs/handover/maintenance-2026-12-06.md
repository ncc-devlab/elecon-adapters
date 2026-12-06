# 维护记录 · 2026-12-06

本轮按维护者确认执行了三项操作：安全清理、vendor 升级、撤出冗余 CI 闸门。改动以一次不签名提交记录，**不包含**西电 5 个既有未提交文件。

## 1. 清理

工作区从 **167 MB** 降到 **45 MB**。

| 路径 | 处理 | 回收 |
|---|---|---:|
| `adapters_tests/XIDIAN/.venv/` | 删除（Python 虚拟环境，可重建） | 117 MB |
| `vendor/contract/graphify-out/` | 删除（graphify AST 缓存与 HTML/JSON） | 6 MB |
| `adapters_tests/**/__pycache__/` | 删除（`.venv` 外 159 个目录） | 360 KB |
| `dist/` | 删除（catalog 中西电仍是 0.5.2，已落后于工作区 0.5.5） | 84 KB |
| `TODOList.md` | 移出仓库，归档到 `~/projects/elecon-adapters-archive-20261206/TODOList.md` | 20 KB |

保留：`node_modules/`（开发依赖）、`adapters_tests/` 的脚本与夹具（仍被 `COVERAGE.md` 等文档引用）、`vendor/` 的契约与校验器。

## 2. vendor 升级

- 从核心 **`2dc9811f`**（2026-11-17，`7ac4632b` 删除 V1 toolchain 的父提交）同步：
  - `contract/`
  - `tools/src/{validator,adapter-policy}`（`scanner` 随后按维护者决定撤出）
  - `packages/broker-primitives/src`（`dist/` 由本地 `tsc -p` 生成）
- `adapters/_stdlib` 与 `adapters/_template` 保持 `d8370926` 基线：`2dc9811f` 已把 `_template` 换成
  source-package 的 `trusted/` 模板，不适用于本仓当前 `elecon-bundle/3` 链路。
- 更新 `vendor/MIRROR.md`、`CONTRIBUTING.md`、根 `README.md` 中已过时的“vendor 仍是旧版”说明。
- `package-lock.json` 仅同步 `broker-primitives` 的 `devDependencies.typescript`。

升级带来的主要变化：

| 项 | 变化 |
|---|---|
| `contract/schema/` | 新增 41 个能力 schema |
| `contract/capability/registry.json` | +30 / -4 |
| `validator` | 84 行净变化 |
| `manifest.schema.json`、`adapter-sdk/types.d.ts`、stdlib | 无变化 |

## 3. CI 精简

- 删除 `vendor/tools/src/scanner/` 与 `npm run scan`；`check` 不再包含 PII / 凭证等价物扫描。
- `check` 从 `validate + scan + compile + catalog:check` 收敛为 **`validate + compile`**。
- `catalog` / `catalog:check` 保留为手动工具，不再进入 CI。
- CI workflow 仍运行 `npm run check`，步骤名改为 `manifest / compile`。
- 理由：scanner 对西电长 URL 产生无法局部豁免的 Luhn 误报；签名/catalog 链路已冻结，自动 PII 门不再可靠。fixture 脱敏改为提交前人工复核。

## 4. 验证结果

| 命令 | 结果 |
|---|---|
| `npm run validate` | ✅ 5 个 adapter 全部通过，各 1 个 `C0_intended_tier_implicit` warn |
| `npm run compile` | ✅ 5/5 |
| `npm run check` | ✅ `validate + compile` 通过 |
| 旧 declarative 模板复制后校验 | ✅ 通过 |
| 旧 imperative 模板复制后校验 | ❌ 缺 `masker.json`（`RM0_policy_missing`），升级前即存在 |
| `npm run scan` | 已移除，不再执行 |
| `npm run catalog:check` | 手动工具；`dist` 不存在时按设计跳过 |

## 5. 未解决

1. **西电 manifest 的 PII 观察**：未提交的 0.5.5 改动把 `card-session` service 换成含 18 位
   `200200923164459783` 的 `xxcapp` 长 URL，Luhn 恰好通过。scanner 已撤出，因此不再阻断
   `npm run check`；该 URL 仍然保留，提交/发布前需人工确认它不是银行卡号。建议改回核心现行官方
   OAuth 入口 `https://v8scan.xidian.edu.cn/home/openXDOAuth2Page`，或保留 URL 并记录人工复核结论。
2. **imperative 模板缺 `masker.json`**：`official` 档复制后必然触发 `RM0_policy_missing`。这是
   `e0ccfb3` 引入 mandatory masker 后遗留的模板问题，本轮未改。
3. **vendor 进入冻结**：核心已无 adapter 工具链与镜像脚本，后续契约/校验器变更由本仓自行负责。

## 6. 回滚

```bash
# 恢复 vendor（含已删除的 scanner）到升级前
git checkout -- vendor
# 恢复被删除的 dist（如有需要）
npm run bundle -- --adapter=<school-id>
# TODOList.md
mv ~/projects/elecon-adapters-archive-20261206/TODOList.md .
# .venv 按 adapters_tests/XIDIAN 的依赖说明重建
```
