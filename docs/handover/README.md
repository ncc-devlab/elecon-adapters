# 本地 worktree 资料归纳

本目录整理两个本地 git worktree 中**仍然可读、可引用**的资料，并明确哪些内容已被当前基线取代，避免后来者按旧文档施工。

## 来源

| worktree | git 关系 | 快照提交 | 日期 |
|---|---|---|---|
| `~/projects/elecon-adapters-refactor` | 本仓的 worktree，分支 `refactor/source-packages` | `5e5eb54a31fafd63417e735c254a1e6bf5df6ffd` | 2026-11-25 |
| `~/projects/elecon-trusted-scripts` | `elecon` 主仓的 worktree，detached HEAD | `33bcdc4af15b4f2695b76bc418656e4f33abdb7f` | 2026-10-30 |

两者都没有未提交改动。本仓另有 5 个西电文件的未提交改动，本轮**原样保留**，只在 [school-knowledge.md](school-knowledge.md#西电五个未提交文件) 记录。

## 判定基线

归纳时只读核对了 `elecon` 主仓 `main@ae035229`（2026-12-06）的 `AGENTS.md`、`docs/architecture.md`、`docs/security.md` 与契约目录。核心约束：

- **预发版单基线**：`elecon-script/1`、`sdkVersion = 1`、`schemaVersion = 1.0`；不在预发阶段堆叠历史版本与兼容分支（AGENTS B5）。
- 学校脚本现行维护位置是主仓 `school-scripts/`；主仓已无 `adapters.pin`、`scripts/fetch-adapters.sh`。
- 签名包按 `packageId → (schoolId, publicKey, maxVersion)` 绑定；跨包依赖绑定公钥与版本区间。
- 仅跨模块信任模型、安全边界、核心持久化或宿主执行模型发生实质变化时才写 ADR。
- 文档只描述当前静态架构，不保留旧版本快照与空跳转桩。

据此把材料分为三类：

| 判定 | 含义 | 处理 |
|---|---|---|
| **有效** | 与当前单基线不冲突，能作为学校知识、许可证据或发布格式参考 | 提炼进本目录 |
| **失效** | 属于已被取代的方向或版本号，照做会与主仓冲突 | 仅在 [inventory.md](inventory.md) 标注，不复制代码/契约 |
| **待核实** | 依赖真实学校、真机、发布者或权利人确认 | 原样记录，不使用完成态措辞 |

## 阅读顺序

1. [inventory.md](inventory.md) —— 先看两个 worktree 各有什么、为什么有些不能直接搬。
2. [school-knowledge.md](school-knowledge.md) —— 各校可复用的端点、选择器、限制与缺口。
3. [licensing.md](licensing.md) —— 哪些代码没有明确授权，不能据核心 MIT 推定。
4. [validation-boundary.md](validation-boundary.md) —— 历史测试数字对应的提交与范围，以及当前唯一有效闸门。
5. [adapter-release.md](adapter-release.md) —— 本仓仍在使用的 bundle/3 格式；注意核心已移除 adapter bundle 的签名/导出工具链。
6. [maintenance-2026-12-06.md](maintenance-2026-12-06.md) —— 本轮清理、vendor 升级到 `2dc9811f` 的结果与未解决项。

## 本轮边界

- 只新增文档，未移植 SDK28/29 源码，未改 `adapters/`、`vendor/`、脚本或 CI。
- 未把任何 worktree 的契约、bundle、签名资产或客户端代码复制进本仓。
- 未删除、移动或提交两个 worktree；它们仍可分别用 `git worktree list` 定位。
- 未运行新的学校请求、未使用真实账号、未做设备导入或签名操作。
