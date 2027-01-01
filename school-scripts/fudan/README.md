# 复旦大学适配器

两个包同属 `school.id = fudan`。公开通知无需登录。个人教务数据由用户在对应的学校网页授权后按需读取。

| 学段 | 包 ID | 版本 | schoolId | 公开通知 |
|---|---|---|---|---|
| 本科生 | `school-fudan` | 1.2.0 | `fudan` | [本科生院通知公告](https://jwc.fudan.edu.cn/9397/list.htm) |
| 研究生 | `school-fudan-postgraduate` | 1.1.0 | `fudan_postgraduate` | [研究生院通知公告](https://gs.fudan.edu.cn/tzgg/list.htm) |

## 通知列表和详情

- `notice.list` 按 WebPlus 表格行或列表项提取标题和日期，去重后归入 `academic`。支持 `category` 过滤。未提供或非法日期会省略。
- `page` 从 1 开始，不传 `size` 时直接访问指定源站页。传入 `size` 时，实际每页条数以源站单页容量为上限，小页按偏移量跨源站页取数。连续翻页时请保持相同的 `size`，以 `hasNext` 判断是否还有下一页。
- `notice.detail` 接收列表里的 `id` 和 `url`，解析公开正文与同源附件。如果只传文章号，脚本仅回查首页，较早通知需要原链接。
- 直接链接到 PDF 的通知使用站内文件路径作为稳定 ID。列表保留公告标题，详情以文件名为标题并提供附件链接，脚本不会下载文件。
- 只允许 `.htm` 向同一路径的 `.psp` 跳转一次。部分本科通知需要登录，脚本拒绝跨站跳转，保留列表原文入口。网页结构变化、错误页码和源站维护会报错，避免用空结果覆盖旧缓存。

## 登录与只读查询

两个包都需要 `browser` 权限。在 Elecon 里选择相应的账号入口，完成校方网页登录和学校要求的验证，进入对应业务页面后点击 **已完成登录**。宿主会验证该服务的只读响应。登录可访问学校身份站点 `uis.fudan.edu.cn` 和 `id.fudan.edu.cn`。各业务站分别授权，按自己的域和路径使用会话，不互传账号或个人信息。

| 账号 | 业务站点 | 已接入的能力 |
|---|---|---|
| 本科教务 | `fdjwgl.fudan.edu.cn` | `term.list`、`calendar.academic`、`schedule.week`、`exam.list` |
| 本科成绩（数据中心） | `my.fudan.edu.cn` | `grades.list`，按学年学期筛选或查询全部学期 |
| 研究生成绩 | `yzsfwapp.fudan.edu.cn` | `grades.list`，仅查询全部学期 |

- 本科教务从课表页读取默认学期和学期起止日。可识别的学年学期统一表示为 `2024-2025-1` 这样的标识，其余学期保留教务编号。考试按学期起止日筛选，时间从上海本地时刻转换为 UTC。
- 教务周从周日开始，周日课程归入前一个周一制教学周。学期首个周日位于第 1 周之前。起始日缺失或并非周日时，省略推算的周界和课程日期。当前教学周无法确定时需要明确指定 `week`。
- 本科成绩通过数据中心只读 POST 表单按页查询，每页最多 100 条，最多 20 页。按学期查询时使用与教务相同的学年学期标识，无需读取另一个账号。研究生成绩源没有学期字段。两个成绩源均不提供当前学期，省略 `term` 时返回 `all`（全部学期）。未发布的分数保留空值，成绩缺学分或分页不完整时显式报错。
- 研究生课表仅保留 [离线转换](src/academic.js) `mapGraduateSchedule`。参考实现的课表入口为 HTTP，缺少可核实的 HTTPS 服务和学期起点，因此未声明研究生课表能力。

数据结构与日期语义参考 DanXi 的 `lib/model/time_table.dart` 及 `lib/repository/fdu/` 下的 `time_table_repository.dart`、`edu_service_repository.dart`、`data_center_repository.dart` 和 `graduate_exam_repository.dart`。

## 验证

教务和登录仅做了合成数据验证。还需实机核对网页登录路径、服务授权范围及源站实际响应。若浏览器只提供当前路径的会话记录，其他动态教务路径可能仍需重新授权。

在适配器仓库根目录运行以下离线检查。

```sh
node --import @elecon/cli/register-stdlib --test school-scripts/fudan/tests/academic.test.mjs school-scripts/fudan/tests/portals.test.mjs
node scripts/run-tests.mjs fudan
npx elecon verify school-scripts/fudan --json
```
