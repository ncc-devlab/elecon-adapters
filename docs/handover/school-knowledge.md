# 学校知识汇总

本文件只保留**与具体提交无关、可被当前或未来实现复用**的学校事实：端点、页面结构、认证前置、已知失败语义、契约缺口与许可线索。所有内容均来自两个 worktree 的文档/源码，已标注来源；没有新增真实请求。

> 共同前提：以下选择器、字段与跳转链都是**当时快照的证据**，不是源站当前稳定性的保证。真实学校行为须另行验收。

## 复旦

来源：`elecon-adapters-refactor@5e5eb54:adapters/school-fudan/README.md`、`docs/schools.md`、`LICENSE.md`。

| 项 | 内容 |
|---|---|
| 范围 | 仅本科生院公开通知首页；包 ID 为 `community-fudan-notices`（与旧 `school-fudan` 分离） |
| 端点 | `https://jwc.fudan.edu.cn/9397/list.htm`，单次只读 GET |
| 网络 | 仅 `https://jwc.fudan.edu.cn`；不跟随重定向、不登录、不读写凭据 |
| 参数 | `page` 省略或为 1；正整数 `size` 限制本页条数；`category` 过滤本页分类 |
| 解析 | 只接受 `.wp_article_list` 内同源文章路径；排除导航、脚本链接与重复文章 |
| 路径形态 | WebPlus `c…a<文章号>/page.htm`；历史合成夹具的 `/info/<栏目>/<文章号>.htm` |
| 日期 | 只使用夹具已有的 `data-date`；网页缺失时不猜测 `publishedAt` |
| 失败 | HTTP/重定向失败、列表容器变化显式报错；未知页面不得解释为空通知 |
| 未迁移 | 教务成绩、课表、统一认证、研究生、校园卡 |
| 许可 | 目录无 LICENSE/NOTICE；历史说明提到 DanXi 的请求方向，但未证明派生关系，**不能标为已获分发许可** |

## 西安交大

来源：`elecon-adapters-refactor@5e5eb54:adapters/school-xjt/README.md`、`docs/schools.md`、`LICENSE.md`。

| 项 | 内容 |
|---|---|
| 范围 | 仅教务处公开通知首页；包 ID `community-xjt-notices` |
| 端点 | `https://dean.xjtu.edu.cn/`，首页单次只读 GET |
| 网络 | 仅该 HTTPS origin；不跟随重定向、不登录、不读写凭据 |
| 支持结构 | `div.tz` 的「通知公告」区；同源 `/info/<栏目>/<文章号>.htm` 链接 |
| 参数 | `page` 省略或为 1；正整数 `size`；`category` 过滤本页分类 |
| 挑战页 | JS 反爬挑战返回 `notice_challenge_required`，明确失败，不继续握手、不执行站点 JS、不重试 |
| 分页 | 未实现 |
| 已撤下 | 旧 V1 spike 的固定 Chrome/Linux 指纹、`ctx.setEphemeralCookie`、Broker jar、服务器回放 |
| 夹具 | `fixtures/notices.html` 为重新编写的合成结构样本；旧录制页面与挑战令牌未迁入 |
| 许可 | 目录无 LICENSE/NOTICE；当前源码与夹具为本轮重写，仍待维护者确认权利 |

## 清华

来源：`elecon-adapters-refactor@5e5eb54:docs/schools.md`「清华待迁移证据」。

旧 `school-thu` 声明过通知、成绩、课表、校园卡余额与流水，但**没有 tracked 合成回归**。关键阻断：

- 通知入口经 WebVPN 访问校内门户，不能称“公开无凭据通知”。
- 旧实现依赖已退役的 Broker 凭据注入。
- 输出曾使用当前 schema 不接受的 `category: campus`。
- 课表与金额映射需要逐字段复核。

重新接入的最小路径：先选一个只读能力，按当前 SDK 写学校登录与会话核验，准备成功、会话失效、响应漂移三类合成 fixture，校验精确输出 schema，再声明该能力；同时补齐来源与许可。

> 注：本仓 `main` 仍保留旧 `school-thu@0.2.0`，声明 5 个能力。它是迁移前状态，不代表已满足上述条件。

## 西电

### 当前核心位置

来源：`elecon@ae035229:school-scripts/xidian/`、`school-scripts/xidian-chaoxing/`。

| 包 | 版本 | SDK | 说明 |
|---|---|---|---|
| `school-xidian-undergraduate` | 1.0.0 | 1 | 本科基础包 |
| `school-xidian-postgraduate` | 1.0.0 | 1 | 研究生基础包 |
| `enhancement-xidian-undergraduate-chaoxing` | 1.0.0 | 1 | 学习通增强，依赖本科基础包公钥与 `[1.0.0, 2.0.0)` |
| `enhancement-xidian-postgraduate-chaoxing` | 1.0.0 | 1 | 学习通增强，研究生 |

核心本科包当前声明 29 项能力（含 `notice.detail`、`card.qr`、`faculty.*`、`energy.*`、`climate.*`、`directory.phones`、`profile.me`、`classroom.prefetch` 等），研究生 24 项，增强包 13/11 项。社区仓**不应复制签发同一包 ID**。

### 旧 SDK2 实现的可复用协议事实

来源：`elecon-trusted-scripts@33bcdc4a:school-scripts/xidian/README.md`、`docs/reference/xidian_script_update.md`。

参考实现为本机 `traintime_pda@e780e4d0`（2026-10-14）；当时数据包 `school-xidian@0.6.0`（11 个标准能力，无浏览器要求），登录包 `school-xidian-login@0.1.0`（`generic.section`）。

| 能力 | 行为要点 | 当时的限制 |
|---|---|---|
| `notice.list` | 主动取教务处 HTML，内置 HTML parser | 仅首页，未伪造分页 |
| `schedule.week` | 本科 `SKZC` / 研究生 `ZCBH` 位图；本科调停补课与部分节次变更；实际校历日期 | 未排课程没有周时段 |
| `grades.list` | 本科/研究生字段分离；等级/数值/0 分；重修来源；有界完整分页；按学期过滤 | 不猜 GPA/绩点；构成明细未建模 |
| `exam.list` | 本科安排与待安排；研究生发布过滤；中国墙钟转 UTC | schema 无结束时刻；待安排保持未知 |
| `classroom.buildings` / `available` | 楼宇发现；日期或周/星期；节次/时间窗；缺节次保持未知 | 两种角色都查 E-Hall 公共教室应用 |
| `card.balance` | 明确余额标签；整数分 | 输出强制 `cardNumber`；源未给出时需用户提供，否则 `card_number_required` |
| `card.transactions` | JSON `beginDate/endDate/tradeType/openid`；日期数组；本地分页；收入/支出分类 | 默认近 30 天；本地分页不冒充服务端分页 |
| `library.loans` | 超星 CAS → 新 OPAC；JWT header/cookies、预热、groupCode；有界分页 | 不自动续借；不逐书扇出封面 |
| `term.list` | 仅来源明确的当前学期 | 未证实历史列表接口 |
| `calendar.academic` | 本科开始日期 / 研究生 `QSRQ` | 不猜结束日期、假期、教学周总数 |

认证与会话要点：

- 共享 `xidian.auth` 命名空间，键为 `ids`、`ehall`、`yjspt`、`card`、`library`；每条是带版本的 JSON 会话 `{version, service, cookies, data, updatedAt}`。
- 服务票据按目标重新取得，不复用一次性 ST；IDS Cookie 可跨目标复用。
- 校园卡 openid 保留约 5 分钟；认证失败最多刷新重试一次；取消或输入错误不重试。
- HTTP 200 也可能掩藏业务失败：`card` 曾返回 200「应用未注册 —— 不允许使用认证服务来认证您访问的目标应用」；openid 可能出现在更靠后的跳转上（本仓 `COVERAGE.md` 记录 2026-09-13 实测）。
- 网络：manifest 精确声明 origin，无通配；HTTP 最多 20 次请求（含跳转）；分页有上限，达到上限显式报错。
- 时间预算：脚本交互约 100 秒、总预算 120 秒；参考企业微信重发冷却可达 120 秒，长 MFA 是宿主边界而非协议问题。

### 能力缺口（当时的分类）

来源：`elecon-trusted-scripts@33bcdc4a:docs/reference/xidian_script_update.md`。

| 目标 | 结论 |
|---|---|
| 卡片无真实卡号 | 宿主网络/脚本足够；是 `card.balance`/`card.transactions` 输出契约的必填性缺口，需另开契约决策，不能造假值 |
| 未排课程、考试结束时刻、成绩构成 | 请求与解析足够；标准输出没有对应结构，需业务契约扩展，不能塞进现有字段 |
| 历史学期 | 不缺宿主 API；参考只证实当前学期接口，不能靠推算制造历史 |
| 图书搜索/详情/续借 | HTTP 足够；缺少 `library.search`/详情/续借写操作与用户交互，只读能力不得触发续借 |
| 水电加密查询 | 普通 JS 可随包实现 AES/签名/OAuth；需校园网、表具选择与字段契约；`LastNum` 不能冒充累计 `reading` |
| 体育、实验、学习进度、校园网余额 | HTTP/JS 能处理已见协议；需要各自领域 schema，不能硬塞进学业成绩 |
| 空调指令、付款码、宿舍水操作 | 需要业务模型、设备/身份选择与确认流程；当时未迁入任何设备控制或付款行为 |
| 无人工 HTTP 密码/MFA 登录 | 可实现协议，但不宜把校本流程搬回核心；当时以官方可见页面完成 |
| 长于两分钟的认证、可信设备延续 | 属宿主边界；需要认证续接/稳定导航等待/错误码与 ADR |

同一次核对还发现并修复了真实 QuickJS 绑定的 `STRING_ROPE` 跨桥缺陷（长拼接字符串被误判/置空）。这是绑定层问题，不是学校协议问题；合成 Node 测试无法发现。

### 本仓 `COVERAGE.md` 的既有结论

`adapters/school-xidian/COVERAGE.md` 记录了：

- `notice.list`、`schedule.week`、`grades.list`（本科，`@1.1`）、`exam.list`（本科）、`classroom.*`（本科）、`card.*`（开发态）已接入。
- `library.loans` 为 P2–P3，字段映射干净但 CAS/openId/双域待真机校准。
- `energy.usage`、`climate.*` 冻结；`climate` 依赖当时 Proposed 的 ADR-029/030。
- `cardNumber` 探针未稳定提取，**禁止用学号或占位值代替**。
- 研究生成绩跨域 SSO 未接；绩点字段来源缺失。

### 西电五个未提交文件

本仓工作区当前有 5 个未提交修改（`git diff --stat`：97 insertions / 18 deletions），本轮**原样保留**。来源核对见 `elecon-adapters-refactor@5e5eb54:docs/migration.md`「五个西电未提交文件的核对」：

| 文件 | 本地改动 | 与核心 `school-scripts/xidian/` 的关系 |
|---|---|---|
| `index.js` | 通知优先读完整 `title`；回落时排除日期块；从 JSP `wbnewsid` 提取 ID | 核心 `src/notices.js` 已有等价逻辑，并额外过滤 script/style 文本 |
| `fixtures/notice.list.json` | 加入日期块在链接内、缺 title、JSP 新闻 ID 的合成条目 | 核心 `tests/notices.test.mjs` 覆盖同类场景；六条输入的核心输出 `id/title/url/publishedAt/category` 一致，但 `source` 变为「西电教务处」并多返回 `sourceSystem: xidian-jwc` |
| `manifest.json` | 版本 0.5.0 → 0.5.5；增加 `xxcapp` 与成功 URL；`card-session` service 改为 `xxcapp` 的长 CAS 跳转；IDS cookie scope 收窄到 `/authserver/*` | 核心当前网络表已含 `xxcapp`；核心 `src/browser_login.js`/`campus.js` 从官方 OAuth 入口跟随受限跳转，从最终页 hidden openid 取令牌，不使用旧 SSO mint 固定配方 |
| `README.md` | 说明 `card-session` 对应 v8scan openid query credential | 核心现行受信源码不使用 Broker 的不透明 query credential 模型 |
| `COVERAGE.md` | 记录 CAS service、OAuth 连续跳转与 openid 获取经验 | 文档内「cookie 型」与「openid query」表述互相矛盾；核心已有 hidden openid 与超过八跳的合成回归，旧观察只作历史证据 |

结论：这些改动**没有新事实需要迁入核心**；保留它们不会影响本仓，但也不应据此声称核心缺少对应能力。

## 学习通增强

来源：`elecon@ae035229:school-scripts/xidian-chaoxing/README.md`、`elecon-trusted-scripts@33bcdc4a:school-scripts/xidian/README.md`。

当前核心 `1.0.0` / `elecon-script/1` / `sdkVersion = 1`，提供：

- 学习通账号会话派生与本地退出；通知首页卡片；群聊/私聊会话、历史分页、纯文本发送。
- 受控零出网包内扫码签到页（`attendance.checkin`），本科包另提供显式可选的学在西电周课表。
- 通过 `dependencies` 绑定对应角色基础包 ID、发布者公钥与 `[1.0.0, 2.0.0)`。

历史限制（当时记录，当前需重新核对）：

- 需要实测定位、人脸或其他学校专有核验时，仍应使用学校 App；普通 WebView 可用的官方采集入口未确认。
- 「签到设备码」只能确认协议字段，学校是否支持手填绑定流程未核实；不得把用户手填值作为已验证设备身份发送。
- 地图预览使用 `apimaponline0`–`3.bdimg.com`、`api.map.baidu.com`、`captcha-b.chaoxing.com` 等来源；坐标与地点名称语义分离。

## hello 示例

- 迁移版：`community.hello`，SDK28，仅 `notice.list` 合成输出，无网络/浏览器/账号。
- 本仓 `main`：`school-helloworld@0.2.0`，能力为 `app.announcement`，仍走 `elecon-bundle/3`。
- 两者身份不连续；示例只证明作者流程，不证明宿主导入或真实学校支持。

## 跨校共通规则

- 只读展示/预取不得触发写操作；副作用结果未知时不自动重发。
- 夹具必须合成或脱敏；不得提交真实学生数据、凭据、设备标识或带 token 的 URL。
- 学校包不复制登录/加密逻辑到 adapter；认证流程留在学校脚本或宿主边界内。
- 契约缺字段时明确报错或省略可选字段，不用 0、空数组、占位 ID 伪造。
- 真实学校验证、设备导入、人工安全审阅与签名发布是四项独立验收，互不替代。
