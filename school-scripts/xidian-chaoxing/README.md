# 西电学习通增强包

包含本科 `enhancement-xidian-undergraduate-chaoxing` 与研究生 `enhancement-xidian-postgraduate-chaoxing`，分别使用 `schoolId = xidian_undergraduate` / `xidian_postgraduate`。当前基线统一为 `elecon-script/1`、`sdkVersion = 1`、能力契约 `schemaVersion = 1.0`。

本包通过 manifest `dependencies` 绑定对应学段基础包的公钥和版本区间 `[1.0.0, 2.0.0)`；安装/更新前需先安装并启用对应基础包。功能包括学习通账号会话派生与本地退出、学习通知首页卡片、群聊与私聊会话、历史分页、纯文本发送、受控零出网包内签到页、消息卡片考勤预览，以及本科可选的学在西电周课表来源。不内置于应用资产，不自动替换基础包默认来源。

## 学习通账号与登录

学习通账号由增强包声明，登录入口提供显式官方网页登录：脚本使用受控 `ctx.browser.interact` 等待用户处理学校验证，采集目标域名 Cookie 并调用源站接口（如 `getUserImToken`）独立核验目标身份后才保存；关闭或超时不保存新会话，不自动重试登录。关闭/过期后返回基础包登录引导，不读取根密码、不打开隐藏网页或自动解答验证码。

具名会话图提供跨包 IDS 根会话依赖：

- 超星 `web` 会话与环信 `im` 会话是独立节点，`im` 过期只触发下次聊天重新换取 IM 票据，不影响 IDS、课表或通知会话；
- 子账号本地退出持久阻断自动派生，需用户明确重新连接；根账号换人/退出时级联撤销依赖节点与业务缓存；
- 本科课表来源声明 `query.prefetch` 计划，仅按已验证学校响应中的 `queryableWeeks` 提供完整学期/周参数和游标，不猜测学期周数；默认不自动登录或提交写操作。

## 包内签到页、云盘页与设备输入

`pages[]` 中的 `{ id: "checkin", template: "package", asset: "assets/checkin.html" }` 与 `{ id: "clouddisk", template: "package", asset: "assets/clouddisk.html" }` 打开零外部出网本地页面（并在首页生成通用卡片入口）：Android/iOS 对等挂载子资源、严格 CSP/请求拦截、拒绝符号链接，并通过受限 `window.eleconPage` 桥访问同包 storage 数据集、同包只读查询（`page.query`）、扫码/拍照与前台动作（`page.action`）。

- **学习通云盘（`assets/clouddisk.html`）**：基于已验证的学习通 `web` 会话自动获取 `/api/token/uservalid` 临时 `_token`，经无副作用只读能力 `page.query` 完成目录浏览（`/api/getMyDirAndFiles`）、目录选择（`/api/getDirs`）、容量查询（`/api/info`）、关键字检索（`/api/searchByName`）与回收站列表（`/api/recyclebin/list`）；所有写操作与文件传输均仅由前台用户手势经 `page.action` 触发，涵盖新建文件夹、重命名、移动、删除、回收站恢复/彻底删除/清空、在线预览（受控 `ctx.browser.interact`），以及基于 `deviceInputs: ["file"]` 的不透明句柄上传（`ctx.ui.pickFile` + `ctx.files.uploadMultipart` 流式直传至 `/upload/uploadfile`）与下载（实时解析 `/api/getDownloadUrl` / `/api/objectid2DownloadUrl` / `/api/extfilesInfo` 临时签名链接并由 `ctx.files.downloadFile` 经系统保存对话框导出，全程不向脚本暴露本机路径，过期签名自动刷新一次）。

- 页面不设顶部签到/签退手动下拉框，由脚本依据扫码解析结果与源站活动类型自动识别签到（`activeType = 2`）与签退（`activeType = 74`）；扫到不支持的二维码时在结果区明确提示并提供一键重扫按钮。常用地点保存在当前包的 `checkin-preferences` 持久数据集（`savedPlaces`，最多 16 项），记录标签、地址、经纬度、坐标系（`bd09`/`gcj02`/`wgs84`）与来源（`manual`/`map`），兼容迁移旧纯文本列表。提交时脚本执行「固定地点优先、按需回退」：活动要求定位（`ifopenAddress === 1`）时若用户提供了固定地点坐标则零定位权限转换至 BD-09 提交，仅未提供固定坐标时才按需请求 `ctx.ui.getCurrentPosition()`。签到设备码在「设置 → 脚本设置」与签到页共享编辑同一 `checkinDeviceCode` 记录，实际提交给 `stuSignajax`（留空时回退确定性派生值）。
- 打开页面、选点、保存偏好、取消扫码均不提交考勤；只有用户手势点击提交才调用同包 `page.action`，结果未知时提示核实，不自动重放、不加入首页预加载。
- 需要验证码时仅在官方挑战组件中由用户完成；脚本在收到精确挑战响应且明确未签到后打开人工挑战，关闭/超时不续提；验证通过后按同一账号、活动、要求再次核验并至多续提一次，最终以独立考勤查询确认。人脸/照片/未知要求不由脚本伪造，普通拍照不能替代活体 SDK，需要时提示在官方 App 完成（见 [活体 SDK 研究](../../docs/research/chaoxing_face_liveness_sdk.md)）。
- IM 中的签到活动与各类指令消息（作业、随堂测验、话题讨论、群公告、待办事项、云盘文件、课程分享、群禁言/提示等）均返回 `kind: "command"` 与脚本自定义 `commandLabel` 标签、不透明 `webRef`，不依赖核心业务预设。点击后由 `messages.open` 统一先经 `ctx.browser.interact({ asset: "assets/command_view.html" })` 打开零出网包内详情页展示结构化字段与正文；仅当消息对应受信官方域名页面（`*.chaoxing.com` / `*.xidian.edu.cn`）且用户主动点击操作按钮时，才再打开受控官方网页作为辅助查看（现代签到官方页同时支持地图选点并直接保存至统一 `checkin-preferences / savedPlaces`）。消息页签到卡片展示查询时的个人考勤状态，只读、不猜未读、不自动提交。

## 消息、通知与课表

- **学习通知**：`notice.list` / `notice.detail` 通过官方 PC 通知接口 `https://notice.chaoxing.com/pc/notice/getNoticeList` 读取当前账号收件通知，使用 `idCode/sendTag` 去重，正文转纯文本供本地详情；不标记已读、不调用通知发送或环信消息，访问限制不撤销有效账号。
- **会话与消息**：`messages.conversations` 返回目录与群/联系人；`messages.enrich` 在每批最多 8 个实体、共享预算内渐进补全标题、头像、内容摘要与排序信息。显式群名优先，其次课程群详情中的课程名，最后按成员名称生成占位名；头像只从声明的图片域名读取，无 Cookie/IM token，单图与总字节有上限，失败保留默认图标。
- **群发权限与发送**：发送前脚本只读核验当前个人禁言、群禁言与白名单豁免；缺失字段、网络或权限限制保持 `unknown`，核心不允许对未知/禁言会话发送。发送仅纯文本一次，只有匹配服务器确认才显示已发送，确认丢失保留结果未知并允许手动刷新核实，不自动重发、无持久发件箱。
- **归档**：消息归档与账号头由宿主存入每 Profile 的 `state.sqlite`，按学校、包 digest、服务账号与 `group/direct` 隔离；每来源/账号最多 4 MiB、2000 条消息、500 个会话，保留最近 30 天。查看不标记已读、不推断完整远端历史，离线可读已加载记录。
- **本科周课表来源**：调用 `https://kb.chaoxing.com/curriculum/getMyLessons` 读取已验证单周，核对学习通账号主体与本地连接账号一致；`currentWeek/term` 采用学校响应，拒绝猜测跨学期/假期。`lessonTimeConfigArray` 尾部空串修复、周次/校区精确选择与时间未知保持既定规则；空结果仅表示该来源该周，不替代教务来源。`queryableWeeks` 仅来自响应 `curriculum.maxWeek`，不声明各周有无课程或整学期完整性。
- **课程封面/头像与协议**：图片走声明的 HTTPS 来源且不跟随任意重定向；学习通群/资料接口按官方 Web SDK 文档独立实现，不引入 SDK、GPL 实现或坐标表。消息发送使用环信固定 REST/WebSocket 端点，IM token 只发送对应服务域名。

所有网络 origin 均在包配置中显式列出（含 `*.chaoxing.com`、`*.xidian.edu.cn`、`a1-vip6.easemob.com`、`*.cldisk.com`、`api.map.baidu.com`、`*.bdimg.com` 与 `wss://im-api-wechat-vip6.easemob.com`），更新须用户重新批准 digest。

## 构建与验证

在仓库根目录执行：

```sh
npm ci
npm run scripts:chaoxing -w tools -- --out-dir school-scripts/xidian-chaoxing/signed
```

生成 `signed/enhancement-xidian-undergraduate-chaoxing.eleconpkg` 与 `signed/enhancement-xidian-postgraduate-chaoxing.eleconpkg`（`elecon-script/1`，由本地发布密钥签发，缺少私钥时校验已提交产物并比对重建载荷）。本地构建与签名验证：

```sh
node --import school-scripts/test-support/register-stdlib.mjs --test school-scripts/xidian-chaoxing/tests/*.test.mjs
npx tsx tools/src/script/chaoxing.smoke.ts
cd client
bash tool/flutter_test.sh fvm flutter test
```

协议研究记录见 [research/README.md](research/README.md)、[签到验证码研究](research/checkin-captcha.md)与[群成员/头像研究](research/group-members.md)。合成测试与受限设备探针不等同于真实学校登录、签到或全部平台验收；源码与包更新须重新批准 digest，并分别记录自动回归、真机与人工安全审阅。
