# 学习通人工签到验证码 · 2026-11-14

实现边界见 [ADR-112](../../../docs/adr/adr_112_chaoxing_manual_checkin_challenge.md)。本记录区分协议观察、代码实现和真实签到验收。

## 证据

- 公开读取[官方加载器](https://captcha.chaoxing.com/load.min.js)，本次 SHA-256 为 `6c3ab0d67425966c93488a07256cd88c6c32d8a00fd1d8390ff1a9877889542f`。仅临时保存在本机，不提交或分发官方实现。REA 惰性语法分析存在混淆/动态属性覆盖缺口，之后只对字符串表查表部分作受限解析，没有在 Node 中执行整个远端包。
- 加载器可观察到 `initCXCaptcha(options, ready, error)`、`captchaId/element/type/mode/onVerify` 参数，`rotate` 和 `embed` 值，以及成功后把服务 `extraData` 解析成对象并调用 `onVerify(null, data)`、验证失败调用 `onVerify(true, null)`。官方组件要求先有 jQuery；使用官方静态站点已有资源。
- 无账号读取 `/newsign/preSign` 只返回登录提示，不能据此声称已验证真实活动的官方签到表单。实现不打开业务签到页，而在 `/captcha/get/conf?captchaId=…` 只读配置响应文档中构建容器并加载组件；网页没有签到参数或账号凭据注入。
- `validate_<32位hex>` 响应、`enc2` 和 `validate` 表单字段依据本地 `Quasar-core@6fc6edd` 的协议事实独立实现。没有复制/翻译其 GPL 实现，没有引入识别算法、坐标数据或依赖。验证码 ID 是公开的服务配置值。严格完整响应被解释为挑战步骤；初始实现时此解释尚待学校验证，11月15日获得下述一个真实活动样本。参考实现本身不构成签到成功证据。

## 实现

一次初始请求后先独立查考勤；已确认成功立即结束。只有精确挑战响应且明确未签到，才打开人工验证码。超时/重定向/空响应/模糊文本/状态读取失败均不能触发续提。人工关闭或验证码失败不续提。完成后重新验证原账号、活动类型/班级/要求及考勤状态；长时间验证导致二维码超过30秒时，只允许重新扫码同一活动。字段变化或新码仍过期则停止。

一次调用最多两次签到请求：初始挑战请求和一次最终续提。第二次再要求挑战也不循环；只有独立考勤确认才显示成功。验证码票据、enc2、二维码和坐标仅留在当前调用，不写入日志、缓存、凭据或输出。图片、人脸和未知附加要求仍拒绝。

新增声明 `captcha.chaoxing.com` 与 `mobilelearn-static.chaoxing.com`，与增强包0.14.0一起重新授权。复用现有官方网页网络能力，不宣称解决所有 WebView 子资源/worker 出网覆盖问题。

## 独立设备探针

ADR-118 已删除 V1 DEV-SIDELOAD 变体；当前所有入口使用 `com.ncclab.elecon`，以下命令只用于独立模拟器或无用户数据的测试设备，避免覆盖常用安装。

生成的编译输入直接来自生产 `checkin_captcha.js`。独立入口没有账号、活动或原生HTTP实现；能力只返回固定状态，不输出验证码票据。它不进入主应用路由或资产，测试组件也不随正常构建打包。

```sh
# 仓库根目录
node school-scripts/xidian-chaoxing/research/captcha-device.mjs /tmp/elecon-captcha-define.json
cd client
flutter build apk --debug --no-pub --target-platform android-arm64 \
  --target lib/dev/chaoxing_captcha_smoke.dart \
  \
  --dart-define-from-file=/tmp/elecon-captcha-define.json
adb install -r build/app/outputs/flutter-apk/app-debug.apk
adb shell am start -n com.ncclab.elecon/com.ncclab.elecon.MainActivity
```

先确认测试标识没有需要保留的数据。点击 `Open official CAPTCHA`，人工完成验证应退出并显示 `CAPTCHA_COMPLETED`；原生关闭应显示 `CAPTCHA_CLOSED`，不提交签到。背景撤销应报 `invocation_cancelled`。测试结束仅卸载本次创建的独立安装；主应用另用 `lib/main.dart` 构建并保留数据更新。

11月14日独立探针在授权Android设备显示官方旋转图和滑块；该探针没有使用账号或提交真实活动。11月15日真实业务验证见下节。完整实施与剩余验收维护在[统一实施计划](../../../docs/planning/implementation.md)，组件显示或合成回调不代替真实结果。

## 2026-11-15 真实活动证据

用户手动操作授权Android测试机，ADB仅用于读取净化日志/用户保留的脱敏弹窗及开发安装，不代用户发起签到。以下为UTC+8时间，原始材料仅留本机，不提交账号、活动ID、二维码、坐标、Cookie、设备标识或挑战票据。

| 观察 | 证据及含义 |
| --- | --- |
| 08:54之前最终提交失败 | POST返回HTTP200、固定分类`unrecognized/text`，独立考勤仍未签到；临时弹窗明确显示“请使用学在西电app参与签到”。HTTP成功不等于业务接受。 |
| 09:01:20 初次提交 | 完整响应精确匹配挑战格式，日志`kind=verification_required, shape=challenge`；独立考勤明确未签到，随后进入阶段15（人工验证码）。 |
| 09:01:27 交互返回 | 进入阶段16，按实际模块重验原账号、考勤、活动及要求；此时距扫描不足30秒，没有覆盖重新扫码分支。 |
| 09:01:28 续提与核验 | 当次第二个、也是最后一个POST响应`success`，独立考勤位变为1，最终`status=confirmed`。从调用开始约10967毫秒；这是调用耗时，不是性能基准。 |

实测包为本科增强包0.14.0，规范digest：`594773a06415b5fa933d293bee150d4cfd312fb55c6f27c944b57dc132f73f53`。它在既有编译模块外包了一层临时签到上下文，仅对此次调用、以下固定origin请求设置User-Agent：

```text
请求范围（不是新增Origin请求头）: https://mobilelearn.chaoxing.com
User-Agent: Elecon/0.14.0 com.chaoxing.mobile.xuezaixidian/ChaoXingStudy_1000149_6.3.7_android_phone_6005_249
```

协议标识来自本机原版接口资料和Quasar参考配置，独立使用公开字段，没有复制其GPL实现。账号域请求不改；原POST的`X-Requested-With: XMLHttpRequest`和preSign Referer保留；验证码WebView也没有改User-Agent。没有加入设备型号、schild、phoneId、反模拟证明或位置转换。临时包装还保留未知结果后的脱敏弹窗，不增加HTTP请求、不持久保存正文，不改变挑战或续提条件。

观察支持“缺少学校客户端标识导致本轮被拒绝”的定位；由于对比覆盖整段签到origin请求，不能进一步断言只改最终POST就足够、所有标识字段都必要、或已还原服务端检查算法。验证码通过后独立核验成功，也不代表今后其他活动或版本均适用。

本记录保存实测事实与最小协议差异，不将`/tmp`临时包变成生产入口。后续0.14.1已将相同标识纳入签到模块和构建夹具，不包含临时正文弹窗；设备替换与剩余验收只在[统一实施计划](../../../docs/planning/implementation.md)维护。现有SDK23和签到schema1.1足以承载该HTTP修正，不需要新增核心特例、扩大网络范围或改动输出契约。

## 2026-11-15 核心解耦审查

范围为当前工作区的签到脚本、临时客户端标识差异、SDK23浏览器桥/运行时、前台签到页和共用文案；基于代码阅读与上节净化日志，不是全仓安全审计或人工合并签收。本轮没有修改生产代码或重新运行全部产品测试。审查采用[当前架构](../../../docs/architecture.md)、ADR-055、ADR-111和ADR-112的既有边界。

### 审查当时的发现（后续修复状态见统一实施计划）

1. **P1：通过实测的修复尚未进入可重建源码。** [checkin.js](../src/checkin.js)的`checkinProbe.context.fetch`原样转发请求，`submitScanned.submit`只设置Content-Type、XMLHttpRequest及Referer；[account.js](../src/account.js)创建的通用HTTP客户端也没有学校客户端User-Agent。重新使用仓库打包器会丢失这次成功所需的已验证差异。这是交付缺口，不能通过修改核心默认User-Agent补救：应在增强包签到模块内按固定origin设置标识，覆盖初次和续提，账号/消息/其他学校不受影响；构建夹具与正式包同步后再替换临时包。现有SDK已经支持请求头，不需要新核心接口。
2. **P2：原生签到页把账号入口绑定到消息能力。** [checkin_section.dart](../../../client/lib/ui/features/checkin/checkin_section.dart)的`actions`以是否声明`messages.session`决定登录按钮，点击固定调用该能力的`operation: login`，结果也按消息账号解释。只提供签到和标准账号声明的增强包不会得到这个入口；同时提供独立消息账号的包则会把用户引向消息登录。当前学习通共用同一业务账号掩盖了该假设，但标准签到组件不能依赖所有服务都这样组织。建议按当前来源的账号声明/会话依赖接入已有[通用账号登录入口](../../../client/lib/ui/login/script_session_login.dart)，保留明确的旧包兼容分支；不要要求签到作者额外实现消息能力。此项不表示账号设置页不可登录。
3. **P2：共享签到文案写死学习通品牌。** [中文资源](../../../client/lib/l10n/app_zh.arb)和[英文资源](../../../client/lib/l10n/app_en.arb)中的`checkinUnknown`、`checkinUnsupported`、`checkinQrInvalid`等固定指向学习通/Chaoxing；[标准签到组件](../../../client/lib/ui/features/checkin/checkin_section.dart)对所有provider使用这些字符串。另一学校脚本合法接入相同schema时，用户会得到错误的核验应用指引。建议使用“对应签到服务”等通用文案，或复用已有可验证的服务展示名；不得把源站任意正文直接透传到共用UI。其他语言及生成资源需一并同步。

后两项是既有页面耦合，本次User-Agent调试没有新增它们。发现的实施顺序与状态只维护在[统一实施计划](../../../docs/planning/implementation.md)。

### 已确认的职责边界

| 层 | 当前归属及依据 |
| --- | --- |
| 学校协议 | [checkin.js](../src/checkin.js)决定二维码格式、端点、活动要求、位置字段、设备协议字符串、精确挑战识别、账号重验、最多一次续提与独立考勤确认；客户端标识也应留在这里。 |
| 验证码适配 | [checkin_captcha.js](../src/checkin_captcha.js)持有官方origin、公开captchaId、加载器、页面DOM、旋转类型、完成回调和票据格式；向宿主传通用interact参数，不向页面传账号Cookie、二维码或位置。 |
| 宿主执行及网页 | [runtime.dart](../../../client/lib/core/scripts/runtime.dart)约束SDK/声明、交互次数、独立等待预算、并行宿主操作与秘密净化；[browser_interaction.dart](../../../client/lib/core/scripts/browser_interaction.dart)验证声明来源/主文档、超时、文档代际和结果形状；[页面呈现器](../../../client/lib/ui/scripts/script_browser_page.dart)提供原生退出。这些路径没有学习通端点、captchaId、validate/enc2业务解释或服务User-Agent特例。 |
| 原生领域页面 | [ForegroundRequestSection](../../../client/lib/ui/features/query/foreground_request_section.dart)只在按钮操作时执行，核对安装digest/身份和取消；[CheckinSection](../../../client/lib/ui/features/checkin/checkin_section.dart)展示schema状态及通用位置输入。核心知道`attendance.checkin`领域契约是合理职责，不等于应该知道学习通二维码或请求协议；上面的账号入口和品牌文案是需要消除的额外假设。 |

全客户端关键字检索命中的[学习通独立设备探针](../../../client/lib/dev/chaoxing_captcha_smoke.dart)是显式开发target，未接入生产路由；不能把测试夹具中的服务域名当作核心生产分支。正式探针`probe/1`仅由宿主校验有界数值语法，阶段/标志的学校含义由脚本和作者说明维护。

### 限制与后续验证要求

SDK23复用的官方WebView仍有ADR-111已记载的子资源/worker网络覆盖限制；同源页面JS也不是独立权限沙箱。上面的职责检查不证明这些限制已解决，不应将其宣传成完整的网页网络隔离。

正式修复至少验证：实际学校模块与编译包的初次/续提请求均有预期标识；非签到调用、非目标origin和验证码WebView不被修改；精确挑战才允许一次续提，未知响应/传输失败不重发，独立考勤仍是成功依据；生产包没有临时正文弹窗。页面解耦则应使用“仅签到+账号声明”和“签到/消息分属不同账号”的合成provider验证入口，并覆盖通用文案。以上为修复验收建议，不是本轮已执行的测试结果。
