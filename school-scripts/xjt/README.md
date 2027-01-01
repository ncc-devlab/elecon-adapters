# 西安交通大学适配器

两个学段同属 `school.id = xjtu`，宿主按各自的 `schoolId` 隔离缓存和登录状态。

| 学段 | 包 ID | schoolId | 已接入的只读功能 |
|---|---|---|---|
| 本科生 | `school-xjtu` | `xjtu` | 公开通知、学期、学期起始日与周次、周课表、考试、成绩 |
| 研究生 | `school-xjtu-postgraduate` | `xjtu_postgraduate` | 公开通知、学期、周课表、跨学期成绩 |

## 教务查询

公开通知无需登录。查询个人教务数据时，在学校网页完成登录，进入对应教务系统后点击**已完成登录**。
本科包通过个人课表响应验证登录，研究生包通过课表页的学期选择器验证。
两个包仅申请 `browser` 权限。认证网页可跳转到 `org.xjtu.edu.cn` 和 `login.xjtu.edu.cn`，
只读教务请求分别限于 `jwxt.xjtu.edu.cn` 与 `gmis.xjtu.edu.cn`。

### 本科

- `term.list` 读取当前学期与可选学期，`includePast=false` 只返回当前学期。
- `calendar.academic` 读取教务系统提供的开学日，按北京时间推算周次。不推测结束日、假期或调休。
- `schedule.week` 按周次位图筛课，保留教师和地点。日期已知时根据当日选用夏季或冬季作息。
- `exam.list` 按学期读取考试。校内时间转换为 UTC。缺失的教室和座位留空。参考项目把“待定”、非法日期或异常时间区间视为整批错误，以保留上次成功结果，此包沿用这一行为。
- `grades.list` 查询所选学期的有效成绩，未传 `term` 时查询当前学期。单次结果达到 1000 条时报告异常，避免展示可能截断的数据。未确认绩点满分制，暂不聚合。

### 研究生

- `term.list` 从课表页提取春秋学期，`schedule.week` 只读取课程的字符串数据，不执行网页脚本。
- **自动计算周次**需要在脚本设置的“研究生学期和开学日期”中填写学期代码、空格和第一周起始日，如 `2026-2027-1 2026-09-07`。示例为合成日期，请按[学校校历](https://dean.xjtu.edu.cn/xxfw/xl.htm)填写。换学期后请同步更新。直接传入 `week` 时不需要设置，未配置或学期不符时仅返回节次，不猜测上课日期和时间。
- 旧电子校历缺少可用日期，当前未声明研究生 `calendar.academic`。尚无可靠研究生考试来源，未声明 `exam.list`。
- `grades.list` 默认查询全部学期，返回 `term=all`。成绩页没有可靠的逐课学期信息。宿主首次打开成绩页时默认不传学期，手动筛选具体学期会返回参数错误。

两个包的参考成绩记录均未提供可靠课程号，`courseId` 使用带 `derived-` 前缀的本地标识，依据课程名、学分、类别和学期或考核日期派生。同名且属性完全相同的记录可能共享标识，各条成绩原样保留。未出分和零分分别表示。

## 公开通知

| 学段 | 包 ID | 列表范围 | 详情地址 |
|---|---|---|---|
| 本科生 | `school-xjtu` | [教务处首页](https://dean.xjtu.edu.cn/)“通知公告”的各列 | 同源 `/info/<栏目>/<文章>.htm` 或 `/content.jsp?...wbnewsid=<文章>` |
| 研究生 | `school-xjtu-postgraduate` | [研究生院“培养工作”](https://gs.xjtu.edu.cn/tzgg/pygz.htm)及其历史页 | 同源 `/info/1146/<文章>.htm` |

### 查询方式

- `notice.list` 默认读取首页。两个来源均归入 `academic`，其他合法分类不发请求，直接返回空列表。原生通知页默认省略 `size`，按 `hasNext` 和 `page` 逐页读取。
- 本科包默认一次读取教务处首页两栏并去重。首页只给月日时省略 `publishedAt`，以免跨年误判。
- 研究生包按源站页码从 1 开始翻页。首页只需一次 GET。历史页先读取首页核对倒序归档编号，再直接读取目标页，最多两次 GET。旧归档印出的总页数可能不同，因此按剩余页数和“下页”链接校验。当前仅覆盖培养工作。
- 自定义分页时，每次均传相同的正整数 `size` 和从 1 起的 `page`。本科包在首页内分页。研究生院源站每页条数不固定，指定 `size` 后会从首页起依次去重、连续取数，每次查询最多读取 4 个源站页面。如果目标区间需要读取更多页面，会返回 `notice_use_native_pagination` 参数错误。需要完整翻阅历史归档时请省略 `size`。
- `notice.detail` 必填列表返回的 `id`，建议同时传入 `url`。省略 `url` 时，本科包在首页重新查找该条，研究生包按本栏目固定路径定位。只输出纯文本和同源下载附件。

两个包都不跟随重定向，拒绝跨来源链接和文章 ID 不一致的详情参数。页面维护、限流或挑战页会报告服务不可用。栏目、分页或详情布局异常会报告响应无效，不会清空正常缓存。

## 参考与验证

教务适配依据 XJTUToolBox 中的 `jwxt/schedule.py`、`jwxt/school_course.py`、`jwxt/score.py`、
`gmis/schedule.py`、`gmis/schedule_parser.py`、`gmis/score.py`、`schedule/schedule_service.py`
与 `schedule/xjtu_time.py`。校历可用性参考 `jwxt/calendar.py`，考试异常行为参考
`test/schedule/test_schedule_service.py`，研究生院栏目参考 `notification/sources.json`。

在仓库根目录运行以下命令。所有测试使用合成数据，不访问学校网站。

```bash
node --test school-scripts/xjt/tests/academic.test.mjs
node --import @elecon/cli/register-stdlib --test school-scripts/xjt/tests/teaching.test.mjs
node scripts/run-tests.mjs xjt
npx elecon verify school-scripts/xjt --json
```

个人教务读取目前仅经离线验证。发布前仍需校方网页登录、真实宿主查询与签发验证。
源码校验不会更新 `signed/`。
