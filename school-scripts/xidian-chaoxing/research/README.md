# 课表来源与性能比较

原研究：2026-11-05；测量工具与设备探针更新：2026-11-10。

2026-11-10 同设备已有会话的三轮有限对照中，候选周接口读取更快，但存在排课数量、教学班标识和教师文字差异；环境、数值及限制见[专项报告](../../../docs/research/schedule_channel_performance_2026_11_10.md)。现有教务方案同时返回整学期和调停补课结果，并支持缓存切周，不能只比较一次周接口耗时就替换默认来源。

## 2026-11-11 · 学在西电逆向结果复查

读取所有者提供的 `~/projects/xuezaixidian` 中课表、IM、认证、作业、考试、调试与Quasar映射说明及脱敏样例。文档中的180群、6/20展示缓存上限、IP限制来自已有分析，不能直接当成本轮同步测量。可借鉴协议事实，不复制Quasar GPL实现或反编译代码。

| 证据与建议 | elecon 当前结论 |
|---|---|
| `lessonTimeConfigArray` 尾部空串、`timeConfig` 周次/校区选择 | 尾部空串导致0.8.0整套钟点失效；保留已有0.8.1修复，并在0.9.0实现已核对的周次/校区选择。核心已有timeStart/timeEnd，学校负责节次到钟点换算；缩略图不以节次数字推导时长。 |
| 单周接口与整学期接口 | 当前getMyLessons只证明所查周；新研究文档记录getAllLessons有IP限制，不能假设可用，也不能把weeks字段投射成所有周完整课表。宿主按ADR-108仅准备可见周。 |
| 群详情description JSON的courseInfo.coursename | 已补精确群ID下的课程名优先级，避免课程群落到成员姓名拼接；不需要新增课程列表/成员扫描来取课程群名。 |
| classId → gas/clazz → chatid，或description.courseInfo反查课程 | 适合后续课表到群的标准实体关联；教学课程号与超星courseId/classId不同，带尾空格的`courseid `需按原始协议处理。尚未新增“课表点击跳群”接口。 |
| 官方客户端本地会话优先、按queue的实时MSync、历史按需读取 | elecon已有受保护本地归档与前台协议实现；本轮将文字/头像分开；各后端原有状态核验继续保留。历史仍按需，未新增后台任务、通知或可靠增量声明。ACK/nextKey的外部记录是继续审计的线索，不单凭文档就扩大后台授权。 |
| 作业stu-work、单课程考试task-list与详情元数据 | 可作为后续独立能力的来源，403不表示没有任务，原始enc_task只在学校脚本内保存；不进入答题/提交链路。需单独定义状态、截止时间与课程实体契约。 |
| Cookie按域/path、可选资料IP限制、App UA差异 | 已有Cookie Jar继续遵守边界；不复制设备指纹或导出凭据。受限资料可缺失，不能以认证失败撤销已验证会话。 |

公开H5 `https://kb.chaoxing.com/res/app/curriculum/js/schedule.js` 于2026-11-11核对：周配置项为weeks/timeConfig；校区通过extend.currentCampusId和校区名称MD5选择；非零earlyMorningSection的不同详情分支仍有索引歧义。本地快照SHA-256：`3956aa41d6a57d73ca69e56097f7a7e816f4378a4f4960f723c3cd6e173e3a7c`。仅提取字段、选择和索引事实，未将前端源码纳入产物。多个无法确定的校区、重复周配置及晨读未知仍不猜时刻。

真机只读观察：更新前0.8.0净化日志中，消息目录两次成功耗时1592/1700ms，后续整批补全多次约3831–4838ms、常见每批12请求。安装修复客户端和0.9.0增强包后，首轮文字补全的连续样本为1739/1677/2009/1772/1513/1975/2202ms，每批3请求；这是不同工作量的阶段拆分，不是源站或Flutter渲染加速倍数。设备上已看到明确的课程群名，课表显示14:00–15:35等钟点区间，未点击的8/9/11/12周有预览。本机保留原网络/VPN配置；没有统一冷启动、源站负载或点击到首屏计时，不能外推p95或服务质量。原始日志/截图仅留本机临时目录，不提交学生数据、名称列表、设备标识或凭据。

本轮0.9.0没有引入新依赖或网络来源；已有来源完整性限制继续保留。最终自动验证、构建与设备范围统一见[实施计划](../../../docs/planning/implementation.md)。

## 证据与范围

本地 `~/projects/Quasar-core` 基线 HEAD 为 `96f36b38a2b01b810a2b45d66f0364183a4b7b87`；本次使用的 `research/xidian/` 是该仓尚未提交的工作区内容，并非该提交内文件。阅读时 `DATA_SOURCES.md` SHA-256 为 `e2f0598883aca570ef67c5f33b210916069322453611fb4d6fab2bfa9376bf31`，`README.md` 为 `23dcb6c3972cabb1039808e338faa6157b66715dc5ffae9503a307d227f97514`。仅使用数据源、参数和响应字段事实，没有复制 GPL Go 或反编译实现、账号或抓包正文。

研究记录将 `GET https://kb.chaoxing.com/curriculum/getMyLessons?role=4` 标为实测，默认当前周，可指定 week/schoolYear/semester；`getAllLessons` 整学期接口仍标为 H5 推导。记录没有可比较的耗时样本，也未证明超星同步了全部临时调课、停课、补课。课程列表的课程封面不是群图像。

2026-11-10 再次只读核对上述本地文档：`README.md` 第 23–60 行及 `DATA_SOURCES.md` 第 98–150 行明确将 **`xyt.learning.xidian.edu.cn` 标为学在西电首页 H5 的真实入口**，路径为 `http://xyt.learning.xidian.edu.cn/ydd/index`，经学校 IDS CAS 跳到 `/ydd/login`；其首页课表的数据接口是 `kb.chaoxing.com/curriculum/getMyLessons`。因此本轮的“xyt”指门户及其课表数据链路，不把 `learning.xidian.edu.cn` 的其他服务或学习通在线课程列表当成同一接口。这是对现有研究文档的核对，不是本轮重新登录或源站抓包。只提取入口、参数、字段名等协议事实，没有复制外部实现或真实记录。

本项目当前本科课表在 [academic.js](../../xidian/src/academic.js) 中执行：打开课表应用、取得学期起点、基本排课、调停补课；缺省学期/周次、登录恢复和分页还可能增加请求。结果包含 `termWeeks`，宿主 [课表缓存](../../../client/lib/core/scripts/data_cache.dart) 可在相同身份、来源和有效缓存内直接切周。本次没有改变其生产代码或注册候选课表能力。比较工具目前只覆盖本科教务；研究生需单独验证。

## 可复跑合成结果

从仓库根目录运行：

```sh
node school-scripts/xidian-chaoxing/research/schedule-compare.mjs
```

工具运行实际 `scheduleWeek` 模块和独立候选请求；默认每个请求注入 50 ms 延迟、3 次串行样本、两来源交替顺序、并发 1。合成学期仅一门课、一次基本排课页、无调课；现有会话，不包含登录、不命中宿主业务缓存。2026-11-05 本机 Node 24 样本如下，**不是学校测速，也不是手机 QuickJS 性能**：

| 路径 | 每次请求 | 响应体合计 | 3 次耗时 / ms | 中位数 / ms | 数据范围 |
|---|---:|---:|---|---:|---|
| 当前本科教务模块 | 4 | 391 B | 232.09 / 203.30 / 203.34 | 203.34 | 整学期，含调课合并 |
| 超星 `getMyLessons` 候选 | 1 | 236 B | 52.05 / 51.02 / 50.77 | 51.02 | 单周；调课覆盖未知 |
| 当前宿主缓存内切周 | 0 | 0 B | 未计时 | — | 上次成功取得的整学期；沿用原时效 |

这里的差异主要由注入的网络延迟决定；不能将约 4 倍的模型差异写成实际提速。冷登录还要比较 CAS/超星登录、Cookie 建立与失效恢复；缓存命中时当前方案无需出网。`getAllLessons` 未验证之前，不假设它同样只需一次请求就能提供与教务等价的整学期数据。

## 有效会话下的有限真实比较

`--live` 是独立 Node 调试探针，只支持直连和已有会话，不经过手机宿主及 APPTunnel，不自动登录、读取设备库或持久化凭据，不输出账号、课程、Cookie、URL 参数或响应正文。需要操作者在本机为同一学生准备 `ELECON_BENCH_SESSIONS` 环境变量；其 JSON 键为 `xidian.auth:ehall` 与 `xidian.services:chaoxing`（可附 `xidian.auth:ids`），值分别为当前两个脚本已验证的 session record 对象，格式见 [session.js](../../xidian/src/session.js) 和 [service_session.js](../../xidian/src/service_session.js)。不要把变量值写入命令行参数或提交到仓库。

```sh
node school-scripts/xidian-chaoxing/research/schedule-compare.mjs \
  --live --term 2026-2027-1 --week 9 --cx-year 2026 --cx-semester 1 --samples 3
```

默认最多 3 轮，可设置 1–5 轮；总请求上限 100，单次超时 10 秒，重定向逐跳检查固定 origin，失败不自动重跑。输出每轮总时长、请求数/响应字节数、中位数、学期起点是否相同、课程条数及明确的完整性未知状态。两边的账号对应关系须由操作者确认，学期起点和条数相同不能证明课程完全一致。超星业务失败、登录 HTML 或年份/学期不匹配不会被当作快速成功。

### 逐请求指标与字段覆盖

2026-11-10 起，每轮增加 `requestRows`：固定端点标签、毫秒数、HTTP 状态、响应体字节数和固定结果分类；输出不包含 URL、查询参数、请求/响应头、记录值或服务端异常文字。未知端点统一标为 `other`，不会将未知路径直接打印。时间从调用 fetch 到取得完整响应体，包含调度/网络/读取及少量探针开销；手机宿主的 fetch 已缓冲响应体，这个值不能解释为纯源站耗时或 TTFB，也没有分离 DNS/TCP/TLS。

`fieldCoverage` 只对当前请求周统计固定字段的 `present` 与 `nonEmpty` 数量。ehall 统计实际脚本归一后的字段，候选统计源响应字段；这种阶段差异在输出中明确标记。可发现教师、地点、课程号、日期等是否返回值，但不能据此证明值正确、两个来源课程一一对应或变更完整。候选 `courseNo` 与 `courseId` 分别统计，不能未经核对当成同一实体标识。

### 仅计数的语义对照

0.2.0 增加 [schedule-semantics.js](schedule-semantics.js)。两源记录只在当前进程/设备内连接，返回固定键和数值，不返回课程名称、教师、地点、标识符、日期原值或其散列。首先核对 ehall 学期起点与候选 `firstWeekDate` 按 Asia/Shanghai 得到的日期，再检查请求周、每行日期是否在该周窗口、星期与日期是否对应、节次是否合法。**学年/学期参数被接口回显不能证明其业务含义；本地文档仅记载 semester 可取 1/2/3，没有证明 1 通用地代表秋季。** 本实验只能根据双方实际日期窗口支持当前样本的对应关系。

日期窗口相同时，先以课程号或归一名称加星期/节次作一对一匹配，再对仍未匹配的记录尝试同星期、仅课程的唯一候选；多候选不强制配对。名称相同而课程号不同仍可能进入启发式匹配，因此 `byName` 与各字段 `equal/different/*Missing` 必须一并解释，不能当作实体等价证明。匹配键相等也不代表日期相同：应同时查看双方 `inRequestedWindow`、`dateMatchesExpectedDay` 与匹配后的 `fields.date`。日期窗口不一致时跳过配对，剩余条数不能解释为该来源漏课。

ehall 归一结果的状态分为 `none`、`canceled`、`modified`、`unknown`，其中 modified 另统计 rescheduled/makeup。当前生产模块会删除停课段，故归一 canceled=0 不代表没有停课；`academicChanges` 另统计源调停补课响应中的停课/调课行数及所选周涉及数。源 SKZC/XSKZC 使用 ehall bitmap 语义，候选 weeks 使用其列表/范围语义，不将字符串 `10` 混同解释。源变更行数也不等于被删除课程数（可能是部分节次或多周变更）。`periodCoverage` 比较同名且课程号/课序号无冲突的课程占用节次集合，帮助区分相邻段合并与实际课时缺失；它同样是启发式，不代替变更完整性验收。

### 临时设备研究包

与 Node 共用 [schedule-metrics.js](schedule-metrics.js)，通过实际 SDK20/QuickJS 运行 [schedule-device.js](schedule-device.js)。构建命令：

```sh
node --import tsx tools/src/script/schedule_probe.ts --out-dir /tmp/elecon-schedule-probe
```

生成包 ID 为 `research-xidian-schedule-probe`，绑定 `xidian_undergraduate`；只有 `generic.section` 能力，没有首页预加载、卡片或后台任务，也不修改生产包。省略并行声明以保留学校独占调度。它复用同校已有教务和学习通会话，不进行密码登录；仍需通过现有源码安装授权，安装时不选择替换默认来源，实验后删除本包。

工作台参数 `{"channel":"ehall"}` 或 `{"channel":"xyt"}` 分别执行一次；0.2.0 的空参数默认先 xyt 后 ehall，`{"order":"ehall-first"}` 或 `{"order":"xyt-first"}` 可显式交替，两源各自保留成功或失败结果。只有两源成功时输出语义对照，否则 `computed=0`。固定学期 `2026-2027-1`、第 10 周、候选年份 `2026`、学期 `1`；改变实验窗口应修改源码后重新打包授权。通用结果表和 `schedule_probe` 日志仅含固定标签、数值及字段覆盖统计，失败不输出原始异常，也不自动重新执行。结果未命中宿主业务缓存；不能据此测得普通课表页面的缓存命中速度。

Node 合成测试覆盖逐请求时钟/字节汇总、字段存在与非空的区别、异常净化、两渠道失败隔离、日期/节次/缺课差异、歧义不强配、源停课被生产模块移除后的计数及请求顺序。Flutter 测试构建同一研究包并在真实 QuickJS 中用合成响应检查五次请求、实际语义匹配及脱敏输出；它不等于设备网络或学校源站验收。

真实验收仍需同账号、同学期/周、同网络及设备环境，分别记录已有会话的首次加载、冷登录、缓存命中和切周；逐项核对日期、节次、课程、停课/补课/换教室。2026-11-05 的原研究未取得可复用的已授权调试会话；2026-11-10 的上述工具验证仍只使用合成数据。真实设备结果另记于上述专项报告；研究包已在实验后移除，再据完整性与耗时决定是否增加候选生产能力。
