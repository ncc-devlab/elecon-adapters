# school-xidian（西安电子科技大学）

**状态：公开通知、课表、本科成绩/考试/空教室及开发态一卡通已有脱敏 fixture 与核心凭据注入 smoke，尚未签名发布。**

- **公开数据**：教务处 `notice.list`（**declarative**，emits `elecon.notice.list@1.1`）。
- **登录数据（imperative）**：IDS 登录后的 E-Hall `schedule.week`、本科 `grades.list`、`exam.list`、`classroom.buildings` / `classroom.available`（ADR-019）。
- **一卡通（imperative，开发态）**：`card.balance` / `card.transactions` 使用核心托管的 `card-session` query credential（v8scan 的 `openid`，ADR-020 §2.3）；真实页面字段仍待人工校准。
- **成绩边界**：研究生成绩平台跨域 SSO 暂不接入。
- **登录边界**：核心 WebView 托管 IDS 登录；adapter 只声明 `ehall-session` cookie scope，不接触用户名、密码或 cookie 值。
- **域名白名单**：教务处、IDS、E-Hall、一卡通 v8scan（见 `manifest.json` `network.allow`）。

## 已知坑

- **两种日期结构并存**（见 `index.js:extractDateStr`）：
  1. `<li>…<span>2026-06-10</span></li>` —— span 即完整日期；
  2. `<li>…<div class="time"><p>30</p><span>2026.06</span></div>` —— 年月在 span、日在 p，需拼合。
  两者最终都经 `normalizeDate` 归一为 UTC RFC3339；识别失败则省略 `publishedAt`（schema 可选）。
- **URL 归一**：沙箱内无 `URL` 全局，手工拼接——绝对 URL 原样保留，相对路径拼 `ORIGIN`。
- **日期时区**：`normalizeDate` 统一产出 `...T00:00:00Z`（UTC）。注意 `adapters_tests/XIDIAN/jwc/std/` 下的逆向 spike 用的是本地 `+08:00`，二者 golden 不同——**正式 adapter 以本目录 UTC 产出为准**。
- **课表周次 `SKZC`**：`parseWeeks` 支持单段/多段、逗号列表、单双周标记（如 `1-16周(单)`）。无法识别的形态 fail-soft 为空周列表，避免误排进指定周。
- **考试时间 `KSSJMS`**：`parseExamAt` 支持本科 `YYYY-MM-DD HH:mm-HH:mm` 与研究生 `YYYY-MM-DD 周x(HH:mm-HH:mm)`；产出开始时刻 UTC `...Z`（与 notice 一致，不转 `+08:00`）。解析失败则省略 `examAt` 且 `status=unknown`。

## 运行与验证

```bash
# 在 elecon-adapters 根
npm install
npm run check
npm run bundle -- --adapter=school-xidian

# 核心仓（兄弟目录）凭据注入 smoke
cd ../elecon/server && ELECON_ADAPTERS_REPO=../../elecon-adapters npm run smoke:xidian-schedule && ELECON_ADAPTERS_REPO=../../elecon-adapters npm run smoke:xidian-grades && ELECON_ADAPTERS_REPO=../../elecon-adapters npm run smoke:xidian-exams && ELECON_ADAPTERS_REPO=../../elecon-adapters npm run smoke:xidian-classroom && ELECON_ADAPTERS_REPO=../../elecon-adapters npm run smoke:xidian-card
```

核心 smoke 使用脱敏 fake transport，至少应断言 E-Hall 请求带有凭证 Cookie、adapter 收不到
`Set-Cookie`，输出通过对应 schema。真实账号测试必须人工执行，不能放进 CI。

## 夹具

`fixtures/` 放脱敏后的 notice / schedule / grades / exam / classroom / card 期望输出。脱敏要求见 `adapters/README.md` 与 tools PII scanner。

## 待办

- 滑块求解、用户名密码和真实登录仍由核心/人工流程负责，不得复制进 adapter。
- **候选扩展**（library / energy）：字段映射、schema 缺口与**人工审阅清单**见 [`COVERAGE.md`](./COVERAGE.md)。当前 milestone 不接 energy；card 在真机字段校准前保持开发态。
