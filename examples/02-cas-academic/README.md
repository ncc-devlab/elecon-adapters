# 案例 2：CAS SSO + AES-CBC 登录 + 双会话 DAG + 极端教务（`example2.sandbox.elecon.app`）

适合 **绝大多数国内高校的主力教务适配模式**，完整示范统一身份认证（CAS）与子业务（教务系统 JWXT）的双会话解耦与极端教务数据清洗。

## 合成测试账号（密码均为 `elecon123`）

| 学号 | 姓名 | 触发流程 |
|---|---|---|
| `20260001` | 林示例 | 标准 AES-128-CBC 加密登录（64 字节随机前缀 + 随机 IV）→ `CASTGC` → 静默换票 `JWXT_SESSION` |
| `20260002` | 陈校验 | 触发图形验证码（固定答案 `4289`，经 `ctx.ui.requestInput` 收集） |
| `20260003` | 周二次 | 触发 MFA 动态口令（固定答案 `123456`，POST `/cas/mfa`） |
| `20260004` | 李切换 | 第二身份（验证账号切换时主动清理旧 `jwxt` 子凭据与课表隔离） |

## 覆盖的核心模式与边界

- **双会话 DAG（`defineAccount` + `defineSession`）**：母会话 `cas`（`userInput`）负责统一身份认证，子会话 `jwxt`（`acquisition: "exchange"`）依赖 `cas` 静默换取 `ST-` 票据；子服务 `302` 失效时宿主自动重跑 `exchange` 而无需打扰用户重新输密码。
- **反例区分**：`403` 业务限制抛出 `errors.business(...)`，**绝不误判为 `authRequired`**；成绩分页内置去重与最大页数熔断，免疫 `pagination-loop` 死循环。
- **极端教务语义**：非周一开学（`2026-09-02` 周三）、单双周变化、同名教师保留工号区分、停/补课 `changeType`、空周合法 `days: []`、成绩字面量 `0` 与 `notReleased` 未出分严格区分、时间待定考试省略 `examAt`、级联 `query.controls`（含 `deferred` 延迟加载教室类型）与 `query.prefetch`。

## 本地预览与验证

```bash
npx elecon preview ./examples/02-cas-academic --live
npx elecon check ./examples/02-cas-academic
node --import @elecon/cli/register-stdlib --test ./examples/02-cas-academic/tests/adapter.test.mjs
```
