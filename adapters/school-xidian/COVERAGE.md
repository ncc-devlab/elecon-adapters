# XIDIAN 能力覆盖矩阵

本文件根据核心仓 `adapters_tests/XIDIAN` 的逆向脚本与 `elecon/contract/schema` 整理。
脚本能在本地用真实账号验证，**不等于**已满足 adapter contract、QuickJS 沙箱和正式发布要求。

相关核心文档（只读对照，勿在 adapter 内复制登录/加密逻辑）：

- `elecon/docs/reference/webview_login_fetch_feasibility.md`
- `elecon/docs/reference/xidian_mint_closed_loop_plan.md`

---

## 已接入

| 来源测试 | Capability | 状态 | 备注 |
|---|---|---|---|
| `jwc/` | `notice.list` | 已接入 | 公开；脱敏 fixture |
| `ehall/schedule.py` | `schedule.week` | 已接入 | `ehall-session` + smoke |
| `ehall/scores.py` | `grades.list` | 已接入（本科，契约 `@1.1`） | 研究生成绩跨域 SSO 不接；来源无绩点字段，见 §1b |
| `ehall/exams.py` | `exam.list` | 已接入（本科） | `smoke:xidian-exams` |
| `ehall/empty_classroom.py` | `classroom.buildings` / `classroom.available` | 已接入（本科） | ADR-019；`smoke:xidian-classroom` |
| `card/balance.py` | `card.balance` / `card.transactions` | 已接入开发态 | ADR-020 query credential；`smoke:xidian-card`；真机字段仍待校准 |
| `ehall/session.py` | — | 非 capability | 登录 / useApp 由核心托管 |

---

## 候选扩展（未接入）

| 来源测试 | Capability | 优先级 | 一句话结论 |
|---|---|---|---|
| `library/borrow.py` | `library.loans` | P2–P3 | 字段映射干净；CAS/`openId`/双域待真机校准 |
| `energy/meter.py` | `energy.usage` | 冻结 | 校园网 + AES/sign；不进当前 milestone |
| `aircon/control.py` | `climate.status` / `climate.command` | 冻结 | Proposed ADR-029/030；不得把定时/重试迁入 adapter |

### 相对 `exam.list` 的增量成本（粗估）

| 能力 | 倍数 | 主成本在 |
|---|---|---|
| `library.loans` | ~2–3× | 新域 mint + 真机校准 |
| `card.*` | ~3–5× | card-session 凭证模型 + 余额 HTML |
| `energy.usage` | ~5–10× | 校园网 + 每请求签名 |

---

## 1. `card.balance` / `card.transactions`

**探针：** `adapters_tests/XIDIAN/card/balance.py`  
**域：** `v8scan.xidian.edu.cn`  
**CAS service（校准源）：** `https://v8scan.xidian.edu.cn/home/openXDOAuth2Page`

| 接口 | 形态 | 稳定度 |
|---|---|---|
| `GET /myaccount/openMyAccount` | HTML | 低（正则捞金额） |
| `POST /selftrade/queryCardSelfTradeList` | JSON `resultData.rows` | 中高 |

### 1.1 期望 emits 字段映射

**`elecon.card.balance`（必填：`cardNumber`, `balance.{amountMinor,currency}`）**

| 目标字段 | 期望来源 | 缺口 |
|---|---|---|
| `cardNumber` | 账户页 HTML/JSON（待逆向确认字段名） | 探针未稳定提取；**禁止用学号瞎填当卡号** |
| `balance.amountMinor` | 页面金额 ×100 取整 | 选择器需 fixture 校准 |
| `balance.currency` | 固定 `CNY` | 无 |
| `cardNumberMasked` / `status` / `lastTransaction` / `balanceUpdatedAt` | 可选 | 当前探针基本拿不到 |

**`elecon.card.transactions`（必填：`cardNumber`, `items[]` 的 `time,amountMinor,currency,direction`）**

| 目标字段 | 期望来源 | 备注 |
|---|---|---|
| `cardNumber` | 同 balance | 同源缺口 |
| `items[].time` | 流水时间字段 → RFC3339 UTC | 字段名待夹具确认 |
| `items[].amountMinor` | 金额绝对值 ×100 | 非负 |
| `items[].direction` | 收支符号/类型 → `debit`/`credit`/… | 枚举以 schema 为准 |
| `items[].merchant` / `location` / `type` | 可选 | 有则映射 |
| `page` / `size` / `hasNext` / `total` | 分页响应 | XIDIAN 用 `pageNo`/`pageSize` |

### 1.2 期望 params（已有草案）

`elecon.params.card.transactions`：

| 字段 | XIDIAN 行为 |
|---|---|
| `page` / `size` | 映射 `pageNo` / `pageSize`（推荐实现） |
| `from` / `to` | **显式拒绝**（接口不支持，禁止静默返回请求窗口外的流水） |

`card.balance` 无独立 params schema（空对象即可）。

### 1.3 Manifest / 凭证（开发态已实现）

```text
network.allow += https://v8scan.xidian.edu.cn/*
credentials.card-session = { scope: ["https://v8scan.xidian.edu.cn/*"], type: cookie }
```

### 1.4 人工审阅清单（card）

- [x] **mint service 必须是 CAS 已注册应用**：`v8scan/home/openXDOAuth2Page` 不是 CAS service，
      它只是 v8scan 自己发起 OAuth2 的入口。拿它当 `ssoMint.service` 时 CAS 恒返回
      **200「应用未注册 —— 不允许使用认证服务来认证您访问的目标应用」**（2026-09-13 实测：
      该响应与一个完全瞎编的 service 逐字节相同），与母票新旧无关。
      真正注册的是 `xxcapp/a_xidian/api/cas-login/index`；其 `redirect` 链回 v8scan。
      **注意**：该 URL 内嵌 `appid` / `state`，站点换 appid 即失效——属可热替换的 adapter 数据。
- [x] **会话建模 = `openid` query 凭证**（ADR-020 §2.3）。2026-09-13 曾据「收割那一刻成功 URL 的
      query 参数名只有 `[code, state]`」误改成 cookie 型 —— **错误**：`code` 是一次性授权码，
      openid 出现在**更靠后**的跳转上。证据：未认证的 `/home/openHomePage` 页面模板本身就带
      `/home/openHomePage?openid=<32 位十六进制>` 链接与 `var openid = $(...).val()`，
      即 v8scan 的会话令牌就是 URL 上的 `openid`；cookie 型 card-session 实测打不开 `/myaccount/*`
      （恒 302 → `/errorPage`）。
      收割要点：成功页会**连续跳多次**，必须跟到最后一跳才拿得到 openid——旧收敛判据
      （相邻两次采样相同）在第一跳 `?code=` 就收敛，故恒收不到。
      adapter **永不见** 凭证明文（红线 #1）
- [x] query harvest/inject 与 fake transport smoke 已落地
- [ ] mint `service` / `success` URL 与 `navigationAllow` 是否覆盖整条 OAuth 链
- [ ] 余额 HTML 选择器稳定性；失败语义（`errorStatus` vs 抛错）
- [ ] `cardNumber` 真实字段来源与脱敏 fixture 规则
- [ ] 流水字段名真机对照表 + PII 扫描通过后再进 `fixtures/`
- [ ] 真实账号仅人工；**禁止 CI 打真实 IDS/v8scan**

开发态实现对账户页缺失真实卡号/余额、流水缺失金额/时间一律 fail-closed，不使用学号或占位值冒充。
字段映射兼容探针 `resultData.rows` 和上游当前 `resultData[]`，但正式发布前仍必须用人工脱敏响应校准。

---

## 1b. `grades.list` — 绩点尺度现状（契约 1.1）

**状态：** `emits` 已对齐 `elecon.grades.list@1.1`；**`gradePointScale` / `gradePointSource` 均未声明**。

契约 1.1（ADR-001 §3.5 改写，见核心仓 `contract/CHANGELOG.md` 2026-09-08 条）把**课程级绩点**判给
adapter：可以由学校来源直接给出，也可以由 adapter 按校本换算表派生，两者用 `gradePointSource` 区分；
列表级 `gradePointScale` 声明量纲，本体据此决定能否聚合 GPA。

**西电当前一个绩点字段都拿不到。** ehall 成绩接口（`xscjcx.do`）返回的行里只有总成绩 `ZCJ`、学分 `XF`、
课程性质等；核心仓探针 `adapters_tests/XIDIAN/ehall/scores.py` 的字段映射亦无绩点项。因此：

| 字段 | 现状 | 理由 |
|---|---|---|
| `items[].gradePoint` | 不产出 | 来源无此字段 |
| `items[].gradePointSource` | 不声明 | 无 `gradePoint` 可标注来源 |
| `gradePointScale` | **不声明** | 该字段的语义是「本次数据中 `items[].gradePoint` 所用的尺度」。无一条 item 带 `gradePoint` 时声明尺度，是在为不存在的数背书 |

**这不是遗漏，是 fail-closed 的正常结果**：本体的 GPA 展示按 ADR-001 §3.5 对尺度缺失 fail-closed，
西电本就无绩点可聚合，行为无变化。

**要让西电显示 GPA，只有两条正路**（都需人工先行，不得由实现方自行补齐）：

1. **adapter 侧派生** —— 落地西电校本的分数→绩点换算表，产出 `gradePoint` 并标
   `gradePointSource: "adapter-derived"`、`gradePointScale: "<实际制式>"`。
   **阻塞点**：核心仓联动文档只写了「西电为 4.3 制，**需人工确认**」，换算表本身尚无权威来源。
   换算表是**学校规章**，签进 official bundle 后错了会静默产出错误的绩点——**必须人工核定教务处口径后再落**，
   不得按经验值凑。
2. **接 `gpa.summary`** —— 取学校侧官方汇总（该 capability 已在 registry 注册，`@1.1` 起带
   `gradePointScale`）。需先逆向西电是否有对应接口；本仓目前无任何 adapter 声明该 capability。

---

## 2. `classroom.buildings` / `classroom.available` ✅

**状态：** 已实现（契约 ADR-019；adapter `0.3.0+`）  
**探针：** `adapters_tests/XIDIAN/ehall/empty_classroom.py`  
**AppId：** `4768402106681759`  
**凭证：** 复用 `ehall-session`（与 grades/schedule/exam 相同）

| 接口 | 作用 |
|---|---|
| `.../kxjas/modules/kxjas/jxlcx.do` | 教学楼列表 → `classroom.buildings`（`JXLDM`/`JXLJC`/`XXXQMC`） |
| `.../rqzhzcjc.do` | 日期 → 周次 `ZC` + 星期 `XQJ` |
| `.../cxjsqk.do` | 教室占用；`JC1`–`JC11` 含 `"1_"` → `sections[]` |

### 2.1 已落地 params / emits（ADR-019）

- **`classroom.buildings`**：discovery；可选 `campus` 过滤
- **`classroom.available`**：`date` 必填；`buildingId` 或 `building` 二选一；`term` 可选（缺省走 `dqxnxq`）；`sectionStart`/`sectionEnd` 节次窗口；可选 `onlyAvailable` / `room` / `roomId`
- **emits**：`items[].sections[{index,occupied,label?}]`（西电 11 节）；`status`/`occupied` 按窗口聚合（§2.5）

### 2.2 Manifest / 测试

- capability 已声明；`network.allow` / `ehall-session` 未改
- fixture：`fixtures/classroom.buildings.json`、`fixtures/classroom.available.json`
- 核心 smoke：`server` → `npm run smoke:xidian-classroom`

### 2.3 残留（非阻塞）

- [ ] 真机对照 `JASMC`/`JASDM`/`LC` 字段稳定性
- [ ] 研究生是否同 App（首版仅本科 E-Hall，与 exam 一致）
- [ ] UI 节次选择器对接（宿主侧）

---

## 3. `library.loans`

**探针：** `adapters_tests/XIDIAN/library/borrow.py`  
**链：** CAS → `hyytsgxzs.xidian.edu.cn`（`userId`+`token`）→ API `shuwo.xidian.edu.cn`

| 接口 | 作用 |
|---|---|
| CAS target `.../casLoginDo.html?libraryId=5&openId=...&source=xdbb` | 登录；页内 `postMessage` JSON |
| `POST .../borrow/getBorrowList.html` | 当前借阅 |
| `renewBook` / `search` | **无对应 capability**；v1 不做写操作/检索 |

### 3.1 期望 emits 映射

**`elecon.library.loans`（必填：`items[]` 的 `bookId,title,borrowedAt,dueAt`）**

| 目标字段 | 探针字段 | 备注 |
|---|---|---|
| `bookId` | `barcode` | |
| `title` | `book_name` | |
| `borrowedAt` | `borrow_date` | 归一 RFC3339；格式待真机确认 |
| `dueAt` | `return_date` | 同上 |
| `renewCount` | `renew_count` | 可选 |
| `location` | `location` | 可选 |
| `author` / `callNumber` / `branch` | — | 列表接口可能无 |
| `overdue` | 可由 `dueAt` vs now 推导 | 可选 |
| `renewable` / `renewalMax` | — | 探针无则省略 |

### 3.2 Manifest / 凭证（期望）

```text
network.allow +=
  https://hyytsgxzs.xidian.edu.cn/*
  https://shuwo.xidian.edu.cn/*
credentials.library-session = { scope: 上述域或拆分, type: cookie 或 token 注入方式（待裁定） }
```

`userId` + `token` 为会话密钥：**不得**作为 adapter 可见长期字段写入 emits。

### 3.3 人工审阅清单（library）

- [ ] 真机验收 CAS target 中固定 `openId=` 是否仍必需（探针已脱敏；**禁止臆造真实 openId 提交**）
- [ ] 校准 `library-session` 的 CAS `service` / success URL（mint plan 现为占位）
- [ ] `userId`/`token`：cookie 注入 vs 核心表单字段注入 vs 每请求核心附加
- [ ] 双域 allow 与 credential scope 是否重叠、收割判据是否清晰
- [ ] 日期格式、空借阅列表、续借失败是否影响只读 loans
- [ ] ORIGIN 仍标「待完成」——**先探针绿灯再写 adapter**
- [ ] 脱敏 fixture + PII（姓名以外的读者号等）

---

## 4. `energy.usage`（冻结）

**探针：** `adapters_tests/XIDIAN/energy/meter.py`  
**域：** `xxcapp.xidian.edu.cn` OAuth → `ignypt.xidian.edu.cn`  
**约束：** **必须校园网**；请求 AES-CBC（固定 key/iv）+ 每请求 `GetSignature`（timestamp/signature）

### 4.1 Schema

`elecon.energy.usage` / params `from`/`to` 较松，映射余量/历史不难：

| 目标 | 探针 |
|---|---|
| `type: electricity\|water` | `MediumCode` 2=电 1=水 |
| `reading` / `usage` | `LastNum` / 历史 `use_num` 等 |
| `from` / `to` | 查询窗口 |

### 4.2 为何不进当前 milestone

| 因素 | 说明 |
|---|---|
| 网络 | 非校园网不可达；客户端无统一 WebVPN 策略 |
| 签名 | mint 计划明确 energy **默认不静默 mint**（ADR-017 §2.8） |
| 会话 | `NodeID` + 签名头需核心模型，非单纯 cookie |
| 安全 | 固定 AES 密钥属校方实现；仍需审查日志与表号脱敏 |

### 4.3 人工审阅清单（energy，远期）

- [ ] 产品是否支持「仅校园网/VPN」能力开关
- [ ] 可见 WebView vs 签名钩子（PR-6）路径选择
- [ ] allow：`ignypt` + `xxcapp` 整链
- [ ] 校内脱敏 fixture 流程
- [ ] **在未通过前：不在 `manifest.json` capabilities 中声明**

命名 header、固定 body 和不透明句柄注入已形成 Proposed ADR-029。在该 ADR 经人工接受并完成双端
Broker/golden 前，不能把 AES、OAuth code、用户标识、NodeID 或 signature 复制进 QuickJS adapter。

---

## 5. 聚好联空调（冻结）

**探针：** `adapters_tests/XIDIAN/aircon/control.py`  
**域：** `gxkt.juhaolian.cn`  
**接口：** `GET /api/device/direct/state?imei=...`、`POST /api/device/direct/command`

探针当前要求 `x-access-token`，IMEI 是设备标识。即使部分环境暂时只凭 IMEI 可控，也必须为未来操作
凭据保留 Broker 注入空间，不能把 token 放进 params、manifest 或 adapter。命名 header 见 Proposed
ADR-029；`climate.devices/status/command`、用户确认、禁重试和结果未知语义见 Proposed ADR-030。

探针中的原始 JSON command、进程内定时器和三次重试不得迁入正式 adapter。正式接入前不在 manifest
声明 climate capability；CI 永远只使用 fake transport，不访问真实设备。

---

## 横切纪律（所有候选能力）

1. **红线 #1**：不在 adapter / fixture / 日志中出现真实 cookie、ticket、openid、token、密码。  
2. **红线 #5**：adapter 不登录、不 mint、不读 cookie jar；只 `ctx.fetch` + 归一化。  
3. **脱敏 fixture** 必过 PII scanner；真实账号测试仅人工，不进 CI。  
4. **发布门禁**：`npm run check` → 核心 smoke（fake transport）→ 人工安全审查 → 签名 bundle / catalog。  
5. **不要**把 `ids/login.py`、AES 密钥用途说明以外的「自登录」或验证码求解复制进 `index.js`。

---

## 建议落地顺序

| 序 | 工作 | 主导 | 阻塞 |
|---|---|---|---|
| 0 | card `card-session`（cookie 型）专项裁定 | **人工** | 红线 #1 |
| 1 | `classroom.available` params / 语义 ADR | contract | 红线 #6 |
| 2 | `classroom.available` fetch + fixture + smoke | adapter | 步骤 1 |
| 3 | `card.transactions` + `card.balance` 开发态 + fake smoke | 核心 + adapter | 已完成；待真机字段校准/签名发布 |
| 4 | `library.loans` 真机校准 → mint → adapter | 核心 + adapter | 探针验收 |
| 5 | `energy.usage` 保持文档/探针 only | — | 校园网产品决策 |
| 6 | 评审 ADR-029/030 后接空调 status/command | 核心 + contract + adapter | 凭证与 actuator 门禁 |

---

## 接入通用步骤（沿用）

1. 核心完成对应 ref 的登录/mint/注入 smoke。  
2. 固定 params、emits schema、credential scope、脱敏 fixture。  
3. 本仓实现 capability，`npm run check`。  
4. 核心沙箱：注入、隔离、失败语义、QuickJS。  
5. 人工安全审查后，才进正式 bundle / digest / 签名 / catalog。
