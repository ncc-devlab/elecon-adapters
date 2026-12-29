---
name: elecon-adapter-review
description: >-
  审阅 elecon-adapters 外部 PR 的安全性、权限边界、契约一致性与数据卫生，给出结构化审阅结论。
  当维护者要求「审查这个 PR / 检查这个适配器改动是否安全 / 核对权限变更」时使用。
---

# Elecon 适配器 PR 只读安全审阅清单

目标：协助维护者在合入受保护主干并签发官方包之前，快速核查全部安全与契约红线。**本审阅只输出事实与风险判断，不代替人类做合并或签名决策。**

## 1. 先跑机械门禁与权限摘要

```bash
npm run check
node scripts/manifest-summary.mjs
```
（当 `@elecon/cli >= 1.0.0-alpha.4` 时补充运行 `npx elecon doctor school-scripts --json` 与 `npx elecon verify school-scripts --json`。）

## 2. 逐项人工重点核查

| 维度 | 必须确认的问题 | 阻断信号 |
|---|---|---|
| **合规与可读性** | 是否属于官方合规学校服务？源码是否清晰可读？ | 混淆/压缩代码、`eval`/`new Function`、商业 VPN/网课外挂、UGC 社区 |
| **网络与域名最小化** | 新增的 `origins` / `websocketOrigins` / `tls` 是否均为目标学校官方必需？非教育网域名是否有充分理由？ | 过宽通配符、无关第三方域名、把凭据发往非预期域名、手动跟踪跨源重定向携带 Cookie |
| **凭据与认证边界** | 密码/Cookie/Token 是否只走 `ctx.credentials`？是否核验业务服务端而非仅凭 Cookie 存在判成功？ | 把凭据写入 `storage`/`cache`/日志、错误捕获吞掉 `errors.isHostError(err)` |
| **副作用与写操作** | 读能力或预加载是否零写请求？写能力是否在请求发出后未知结果保留 `unknown` 不自动重放？ | 在 `notice.list`/`schedule.week` 等读能力发写操作、catch 中盲目重试写请求 |
| **契约与真实性** | 输出是否严格匹配 v1.0 Schema？空结果与结构变动是否区分？ | 异常时返回空数组、未出分填 `0`、伪造总数 |
| **数据卫生** | 测试夹具与 diff 中是否含真实学生信息、Cookie、票据或私钥？ | 任何未脱敏真实姓名/学号/手机/身份证/Cookie/PEM、原始 `.har` 文件 |
| **ID 与版本连续性** | 已有包升级是否保持 `id` 和 `schoolId` 不变且严格递增 SemVer？ | 擅自改动已发布包的 `id` 或 `schoolId` |

## 3. 输出格式

给出清晰三段式结论：
1. **裁决建议**：通过 / 需修改后再合入 / 拒绝；
2. **Manifest 与权限面 Diff 摘要**（明确标出新增域名、非教育网域名与权限变化）；
3. **具体问题列表**（附文件与行号及最小修改建议）。
