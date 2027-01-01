# 西电受信学校脚本

包含两个统一学校包：本科 `school-xidian-undergraduate`（`schoolId = xidian_undergraduate`）与研究生 `school-xidian-postgraduate`（`schoolId = xidian_postgraduate`）。当前基线统一为 `elecon-script/1` 签名包、`sdkVersion = 1`、业务能力 `schemaVersion = 1.0`；构建产物由本地发布密钥签发，更新须用户重新批准 digest。

本科和研究生是两个独立授权学校身份，教务路由由安装的学校包绑定，不再由共享 IDS 记录中的 `role` 决定。两者分别保存身份、凭据和缓存。统一包内置同包登录、查询、控制与账号会话声明，不依赖额外登录包或 `actions` 通道。

## 调试与本地检查

排查登录或业务查询时，可按时间对照[IDS 登录现场记录](research/ids-login.md)与[可信浏览器调研记录](research/ids-device-trust-notes.md)。

在 `elecon-adapters` 仓库根目录运行静态校验与全量离线回归：

```sh
npm run check
npx elecon check school-scripts
npm test -- xidian
```

- **离线回归**用[包内夹具](tests/fixtures/)驱动实际学校模块；Node 用例覆盖认证、Cookie 轮换、取消、最小权限与业务归一化，不发起真实学校网络请求。
- **登录后 Android 页面检查**可由[包内 Python 入口](tests/android/post_login.py)读取[中文页面清单](tests/fixtures/android-pages.zh.json)，连接测试设备并在 Debug App 解锁目标 Profile、批准待测包、完成学校认证后核验页面控件；不写入真实 Cookie 或个人数据。

## 认证与账号

### 统一认证（IDS）根会话

本科与研究生账号页通过会话图的 `acquireIds` 登录。IDS 是独立根会话：状态检查只做无交互核验，显式登录由用户触发，成功后经 IDS `accountSetting` 等服务端接口确认稳定主体，再按需换取教务、校园卡、图书馆、水电或隧道子会话；根登录不再以教务服务可用作为成功条件。

- **保存密码与 HTTP 登录**：用户在账号页点击登录并使用保存密码时，脚本先读取无 `service` 登录页隐藏字段、上报浏览器指纹、查询 `checkNeedCaptcha`；需要时在脚本内解码 `openSliderCaptcha` 基线 JPEG/PNG alpha、求解滑块缺口、生成拟真轨迹并用 AES-128-CBC 签名与 `verifySliderCaptcha`，再以同一会话提交加密密码并独立核验 IDS 身份。滑块最多尝试三次；连续被拒、MFA、表单变化、指纹失败或网络故障回退到可见官方页面。已送达的密码不重放，明确拒绝或锁定直接结束本次尝试。
- **可见官方页面与 MFA**：默认入口打开无 `service` 的 HTTPS IDS 官方登录页，通过 `ctx.browser.interact` 完成交互；账号密码、滑块、MFA 由学校页面处理，脚本不读取密码或验证码、不代提交主认证请求。进入桌面或移动个人中心后，由脚本通过 `accountSetting` 独立核验全局认证后再保存 `ids`。页面校验失败时，即使出现 CASTGC 也不记为登录成功。
- **可信浏览器设备标识**：可见 WebView 完成登录或 MFA 且 IDS 独立核验后，脚本采集 `localStorage["browser_fingerprint"]` 与 `navigator.userAgent` 成对写入 `ids-http-device` 持久数据集；纯 HTTP 登录优先复用该真实标识，缺失时再生成临时值。旧会话中已绑定本次账号的标识可在成功登录时迁入。只有 IDS 核验通过且本次调用成功，宿主才提交设备状态。学校继续决定 MFA 时机，Cookie 仍由凭据库管理。手机浏览器不提供硬件唯一设备 ID，跨重新登录的设备信任由学校页面与服务端决定。
- **网页登录兜底**：用户可主动选择「使用学校网页登录」，在官方页面完成认证；网页可完成人工登录，无法证明本次原生输入已被接受时保留已核验的网页会话。保存密码时可选择下次直接使用，绑定当前批准包；失败或包更新后重新显示输入选择。远端无头 WebView 与过期后的无人值守密码恢复不在此包内实现。
- **账号身份与换号**：账号图获取主会话时复用本次登录已有的服务端核验结果，宿主随后用保存会话独立核验。发现不同主体时撤销旧教务、校园卡、图书馆、水电与相关会话，清除旧业务缓存；正常票据轮换不当作换人。子账号本地退出设自动派生阻断，需明确重新连接。

### 具名会话与网络

统一包使用 `xidian.auth` namespace，键为 `ids`、`ehall`、`yjspt`、`card`、`library` 等；完整地址包含 `schoolId`，两校即使 namespace/key 相同也不会串用。每条记录为带版本的 JSON 会话 `{ version, service, cookies, data, updatedAt }`，`data` 保存源站真实标识/令牌；地址不因脚本升版改变。凭据地址的并发约束由会话依赖推导，公共只读能力声明空地址可并行，身份相关或重叠地址调用保持串行。

- 教务默认：本科 `ehall`，研究生 `yjspt`；可显式选择 `card`（使用 `ctx.browser.interact({ onCheck })` 采集隐藏 `openid`）或 `library`（经 IDS 换取 OPAC JWT）。研究生查询公共教室时可额外登录 `ehall`，本科拒绝登录 `yjspt`。`studentId` / `cardNumber` 是可选配置，不放入业务运行结果。
- 校园网接入（直连校园网/系统 VPN 或纯 JS 隧道包）及睿思论坛/社区评教等扩展能力由独立社区扩展包提供，不在官方基础包内托管。
- 所有出网 origin 在 package 声明中按变体精确列出（不使用 `*.xidian.edu.cn` 通配符）；没有公共代理、TLS 绕过或旧登录通道。默认 IDS 入口为 HTTPS；教务保留学校实际声明的 `http://ehall.xidian.edu.cn` 跳转，跨源敏感 POST 不自动重放。
- 受控 WebView 打开与关闭时清理应用 WebView Cookie/存储；脚本只得到声明 URL 的 Cookie 快照，不导出完整浏览器库。

## 能力范围

| 能力 | 当前行为 | 边界 |
|---|---|---|
| `notice.list` / `notice.detail` | 教务处公开通知列表与详情 HTML 解析 | 公开内容，不引入个人凭据 |
| `schedule.week` | 本科 `SKZC`/研究生 `ZCBH`、调停补课、实际校历日期、学校 IANA 时区与节次时间；整学期结果可本地切周 | 未排课程不编造周时段；来源精度不足时保持未知 |
| `grades.list` | 本科/研究生独立字段、等级与 0 分、重修来源、有界完整分页 | 不臆测绩点换算；不完整结果标记覆盖范围 |
| `exam.list` | 本科安排/待安排、研究生发布过滤；墙钟转 UTC | 缺结束时刻保持未知 |
| `classroom.buildings` / `classroom.available` / `classroom.prefetch` | 包内楼宇目录、实时目录校验、日期或周/星期、节次/时间窗口、教室类型、教学/考试容量、占用原因与覆盖说明；可规划未来 1–3 日只读预取 | 课间未知不算空闲；无容量不当作 0；预览不等同全校覆盖 |
| `query.controls` | `grades.list` 与 `classroom.available` 的声明式动态表单：学院/学期、校区/楼栋、房间、学校时段、类型、容量下限、时段筛选与按需选项加载 | 只在用户提交时应用；不弹登录、不触发命令 |
| `faculty.search` | 教师公开目录检索（不接入社区评教；教师评价与 pIDS 匿名认证由独立社区扩展包提供） | 公开查询无需登录 |
| `card.balance` / `card.transactions` / `card.qr` | 明确余额标签、整数分金额、交易流水本地分页；动态二维码返回 `expiresAt` 由客户端原生按显示期限续订并每次新建 QuickJS 读取 | 无卡号时显示校园卡账户，不猜卡号；不持久化二维码图片 |
| `library.loans` / `library.search` | 超星 CAS → 新 OPAC 借阅查询与公共 OPAC 检索；书目 ID 与借阅条码分离 | 不自动续借；不为每本书扇出封面请求 |
| `energy.meters` / `energy.usage` / `climate.devices` / `climate.status` / `climate.command` | 本科宿舍水电、空调设备与状态；控制由用户显式按钮触发一次，脚本可在同次调用内有界只读回查 | 命令不预加载/不自动重发；空调仅声明 `xidian.climate/device`，绑定存普通 `storage` 数据集，状态缓存仅展示 |
| `directory.phones` | 包内离线 JSON 资产（`assets/phone_directory.json` → `data/phone_directory.json`）按需读取，本地分类搜索，用户点击后 `tel:` | 不访问网络、不需要登录 |
| `term.list` / `calendar.academic` | 返回当前学期与校历，按北京时间计算教学周。`includePast` 可从成绩记录中提取历史学期 | 不推算未知的学期结束日期或假期 |
| `profile.me` | 返回源站确认的账号显示信息 | 姓名等仅来自已确认来源 |
| `account.session` | 学校会话状态检查与显式登录入口 | 前台显式操作；无任意跨平台退出 |

参数使用标准契约字段；查询类能力按需登录，缺少或失效会话时由同包登录流程完成验证后继续原查询，每个目标最多重登一次，取消、输入错误或业务解析错误不触发反复登录。Windows/Linux 可使用不需要网页的查询；可见浏览器桥仅 Android/iOS/macOS。

### 研究生学期码

研究生平台的 `getUserInfo.do` 可提供五位学期码，例如 `20251`。Elecon 将它与 `2025-2026-1` 视为同一学期，学期列表、成绩筛选、校历、课表、考试及共用空教室查询均使用完整学年标识。查询当前学期时，发给研究生平台的请求沿用源站提供的格式。手动选择学期时，按研究生平台的五位格式查询。共用的本科教务接口始终使用完整标识。

运行 `npm test -- xidian` 可验证两种格式、历史成绩筛选、校历与各项查询。测试使用合成响应，覆盖门户跳转到学期查询后继续读取业务数据的流程。若学校返回无法识别的学期或日期，查询会报告响应无效，保留已有缓存。

## 构建与签名打包

在 `elecon-adapters` 仓库根目录执行：

```sh
npm ci
npm run check
npx elecon build --project school-scripts/xidian
```

使用发布私钥签发正式 `elecon-script/1` 签名包（外部 PR CI 严禁触碰私钥）：

```sh
npm run sign -- --target xidian --key <path/to/official-packages.pem>
```

生成：

- `school-scripts/xidian/signed/school-xidian-undergraduate.eleconpkg`：本科统一包（含同包登录）。
- `school-scripts/xidian/signed/school-xidian-postgraduate.eleconpkg`：研究生统一包（含同包登录）。

本地模块按能力拆分为懒加载 ESM chunk，`elecon:html`/`elecon:net`/`elecon:crypto` 使用宿主内置模块，静态黄页作为离线包资产随包签名，输出保留 MPL 版权与来源说明。

同步客户端随行内置包：

```sh
npm run sign -- --target xidian --key <path/to/official-packages.pem> --sync-client <path/to/elecon/client/assets/school-scripts>
```

确认内置选校后，客户端安装或启用所选学段统一包；其他已批准包及来源绑定保留。可在「学校脚本」工作台切换能力来源或卸载包。

## 首次使用

1. 在首次选校页选择“西安电子科技大学（本科生）”或“西安电子科技大学（研究生）”，或在「设置 → 学校脚本 → 应用自带脚本」安装并切校。查看并确认统一包源码、身份与权限；两套可同时安装。
2. 首页查看成绩、课表等；缺有效会话时打开该学校认证页，完成后继续原查询。需要主动登录时可调用同包登录流程或传入学号，学号仅保存在当前学校授权身份。
3. 访问校园卡/图书馆按需登录对应服务；没有明确卡号时显示校园卡账户余额/流水。
4. 换号先登出，避免两个账号业务会话混用；切校保留凭据，登出清除当前学校全部命名空间凭据。不提供真实账号、默认密码或真实 openid。

## 来源与许可

本目录 JS 与测试以 **MPL-2.0** 分发，完整文本见 [LICENSE](LICENSE)。教务、登录、校园卡、图书馆模块按 Traintime PDA 提交 `e780e4d01ea740c979ff5c31b9db439dbc586864` 等参考源码的协议/字段适配并保留版权，不复制学生数据或用户配置。未新增第三方运行时依赖；构建复用 `@elecon/cli` 内置 esbuild（MIT），HTML/网络/加密复用宿主内置 `elecon:html`/`elecon:net`/`elecon:crypto`。分发内置包时保留[随包说明](DISTRIBUTION.md)、源码获取方式与许可证。

## 验证

```sh
npm run check
npm run summary
npm test -- xidian
```

测试全部使用合成响应与凭据，不请求真实学校，不等同于真实账号或原生设备验收；真机/真实账号、核心与安全人工审阅分别记录。
