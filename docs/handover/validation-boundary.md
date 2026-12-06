# 验证记录与验收边界

历史测试数字只对**产生它的提交**有效。本文件区分三类证据，避免把旧快照的通过结果当成当前仓的验收。

## 1. 当前仓唯一有效的本地闸门

```bash
npm install        # 或 npm ci（有锁文件时）
npm run check      # validate + compile
npm run bundle -- --adapter=<school-id>
```

`npm run check` 做两件事：manifest/schema 校验、入口编译与 import/策略检查。通过只说明静态结构成立，**不代表**真实学校、设备、签名或人工审阅完成。

2026-12-06 维护时实际运行结果：`validate`、`compile` 通过；原 `scan` 因西电 manifest 的 P6 误报失败，随后按维护者决定撤出 scanner，`check` 不再包含 PII 扫描。详见 [maintenance-2026-12-06.md](maintenance-2026-12-06.md)。

## 2. `elecon-adapters-refactor@5e5eb54` 的记录

来源：`docs/migration.md`「本次已完成的本地验证」。

| 项 | 记录 |
|---|---|
| 环境 | Node.js 24.19.0、npm 11.17.0 |
| 方法 | 复制到独立临时目录，不带 Git 元数据、核心检出、`node_modules` 或密钥 |
| 命令 | `npm ci`、`npm run check`、`npm run build` |
| 结果 | 3 个包构建通过；**39 项回归**通过；扫描 0 error / 0 warning；依赖审计 0 vulnerabilities |
| 额外 | 核对核心 `/4` 跨语言签名向量；用临时新密钥签发 hello 并 `inspect` |
| 修复 | 资产映射中合法 `__proto__` 路径被普通对象吞掉；回归确认 `constructor`/`__proto__` 经构建、重读、签发、验签完整保留 |
| CI | 配置 Node 20/22/24；远端 CI 未触发 |

**适用范围**：这些结果证明的是 `elecon-script/4` + SDK28/29 的作者工具链与合成业务路径，**不能迁移**为当前 `elecon-script/1` 单基线的验收结论。

## 3. `elecon-trusted-scripts@33bcdc4a` 的记录

来源：`docs/planning/trusted_scripts.md`。

| 时间/提交 | 记录 |
|---|---|
| 2026-10-29 `877e536` 首轮 | Flutter analyze 无问题；全量 1008 通过 / 11 条件跳过；server smoke 29/29；tools smoke 22/22；lint/typecheck、adapter validate、PII scanner 通过 |
| 复核 | Flutter 全量 1029 通过 / 11 条件跳过；tools smoke 23/23；Android/Linux debug 编译通过 |
| 2026-10-30 西电 | 58 项合成模块测试；9 项真实包 QuickJS 集成；全量 Flutter 1039 通过 / 11 条件跳过；tools smoke 24/24；PII 扫描 0/0 |
| 平台 | Android/Linux debug 编译通过；iOS/macOS 与真机矩阵未验收 |

这些数字对应 SDK2 路线与当时的客户端基线，**与当前核心 v1 不可比**。其中仍可复用的工程结论：

- `flutter_qjs_next 1.2.1` 的 `_jsToDart` 漏处理 `STRING_ROPE`，导致长拼接字符串跨桥变 null；修复方式是在边界前线性化已知字符串字段。
- 真实 QuickJS 回归能发现 Node 模拟测试发现不了的绑定差异。
- 服务端 smoke 只使用测试账号，adapter 仍看不到凭证值；这不能替代客户端真机验收。

## 4. 从未完成的验收

以下事项在两个 worktree 与当前仓中均**没有**完成证据：

| 事项 | 状态 |
|---|---|
| 真实学校源站当前可达性与页面结构 | 未验证；所有选择器均来自历史快照或合成夹具 |
| 真实学生账号登录、MFA、滑块、Cookie 轮换 | 未验证 |
| Android/iOS/macOS/桌面设备导入与运行 | 未验证 |
| 用户批准 digest、安装/升级/卸载 | 未验证 |
| 正式 Ed25519 签发与公钥绑定 | 未执行；本仓无私钥，核心已移除 adapter bundle 的 signer/bootstrap |
| 人工安全审阅与签收 | 未完成；AI/自动测试不能替代 |
| 学校代码与第三方来源的再分发许可 | 未确认，见 [licensing.md](licensing.md) |
| 线上 catalog/revocation 新鲜度 | 未核对；历史 sequence 3 不代表当前 |

## 5. 报告口径

- **自动回归**：只证明合成输入下的实现行为。
- **真实学校验证**：需要真实源站、真实会话与脱敏记录。
- **设备验证**：需要目标平台安装、批准与交互。
- **人工审阅**：需要维护者按安全边界逐项签收。
- **发布**：需要离线密钥、digest 重算与分发确认。

五项分别报告，不得用前一项的通过替代后一项。
