// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

import type { CapabilitySpec } from "../../runtime.js";
import type { AccountSession } from "./account.session.js";
import type { CalendarAcademic } from "./calendar.academic.js";
import type { CardBalance } from "./card.balance.js";
import type { CardQr } from "./card.qr.js";
import type { CardTransactions } from "./card.transactions.js";
import type { ClassroomAvailable } from "./classroom.available.js";
import type { ClassroomBuildings } from "./classroom.buildings.js";
import type { ClassroomPrefetch } from "./classroom.prefetch.js";
import type { ClimateCommand } from "./climate.command.js";
import type { ClimateDevices } from "./climate.devices.js";
import type { ClimateStatus } from "./climate.status.js";
import type { DirectoryPhones } from "./directory.phones.js";
import type { EnergyMeters } from "./energy.meters.js";
import type { EnergyUsage } from "./energy.usage.js";
import type { ExamList } from "./exam.list.js";
import type { FacultyReviewSubmit } from "./faculty.review.submit.js";
import type { FacultyReviews } from "./faculty.reviews.js";
import type { FacultySearch } from "./faculty.search.js";
import type { ForumSession } from "./forum.session.js";
import type { GenericSection } from "./generic.section.js";
import type { GpaSummary } from "./gpa.summary.js";
import type { GradesList } from "./grades.list.js";
import type { LibraryLoans } from "./library.loans.js";
import type { LibrarySearch } from "./library.search.js";
import type { MessagesConversations } from "./messages.conversations.js";
import type { MessagesEnrich } from "./messages.enrich.js";
import type { MessagesHistory } from "./messages.history.js";
import type { MessagesImage } from "./messages.image.js";
import type { MessagesList } from "./messages.list.js";
import type { MessagesOpen } from "./messages.open.js";
import type { MessagesSend } from "./messages.send.js";
import type { MessagesSession } from "./messages.session.js";
import type { NoticeDetail } from "./notice.detail.js";
import type { NoticeList } from "./notice.list.js";
import type { PageAction } from "./page.action.js";
import type { PageQuery } from "./page.query.js";
import type { ParamsAccountSession } from "./params.account.session.js";
import type { ParamsCardTransactions } from "./params.card.transactions.js";
import type { ParamsClassroomAvailable } from "./params.classroom.available.js";
import type { ParamsClassroomBuildings } from "./params.classroom.buildings.js";
import type { ParamsClassroomPrefetch } from "./params.classroom.prefetch.js";
import type { ParamsClimateCommand } from "./params.climate.command.js";
import type { ParamsClimateStatus } from "./params.climate.status.js";
import type { ParamsDirectoryPhones } from "./params.directory.phones.js";
import type { ParamsEnergyUsage } from "./params.energy.usage.js";
import type { ParamsExamList } from "./params.exam.list.js";
import type { ParamsFacultyReviewSubmit } from "./params.faculty.review.submit.js";
import type { ParamsFacultyReviews } from "./params.faculty.reviews.js";
import type { ParamsFacultySearch } from "./params.faculty.search.js";
import type { ParamsForumSession } from "./params.forum.session.js";
import type { ParamsGenericSection } from "./params.generic.section.js";
import type { ParamsGpaSummary } from "./params.gpa.summary.js";
import type { ParamsGradesList } from "./params.grades.list.js";
import type { ParamsLibrarySearch } from "./params.library.search.js";
import type { ParamsMessagesConversations } from "./params.messages.conversations.js";
import type { ParamsMessagesEnrich } from "./params.messages.enrich.js";
import type { ParamsMessagesHistory } from "./params.messages.history.js";
import type { ParamsMessagesImage } from "./params.messages.image.js";
import type { ParamsMessagesList } from "./params.messages.list.js";
import type { ParamsMessagesOpen } from "./params.messages.open.js";
import type { ParamsMessagesSend } from "./params.messages.send.js";
import type { ParamsMessagesSession } from "./params.messages.session.js";
import type { ParamsNoticeDetail } from "./params.notice.detail.js";
import type { ParamsNoticeList } from "./params.notice.list.js";
import type { ParamsPageAction } from "./params.page.action.js";
import type { ParamsPageQuery } from "./params.page.query.js";
import type { ParamsQueryControls } from "./params.query.controls.js";
import type { ParamsQueryPrefetch } from "./params.query.prefetch.js";
import type { ParamsScheduleWeek } from "./params.schedule.week.js";
import type { ParamsTermList } from "./params.term.list.js";
import type { ProfileMe } from "./profile.me.js";
import type { QueryControls } from "./query.controls.js";
import type { QueryPrefetch } from "./query.prefetch.js";
import type { ScheduleWeek } from "./schedule.week.js";
import type { TermList } from "./term.list.js";

export interface AdapterCapabilityMap {
  /** 脚本声明账号状态及显式登录（ADR-066）；状态检查无交互，禁止预加载与缓存。 */
  "account.session"?: CapabilitySpec<ParamsAccountSession, AccountSession>;
  /** 获取校历 */
  "calendar.academic"?: CapabilitySpec<Record<string, unknown>, CalendarAcademic>;
  /** 获取一卡通余额 */
  "card.balance"?: CapabilitySpec<Record<string, unknown>, CardBalance>;
  /** 获取短时校园卡二维码图片（ADR-047；禁止预加载与持久缓存） */
  "card.qr"?: CapabilitySpec<Record<string, unknown>, CardQr>;
  /** 获取一卡通交易流水 */
  "card.transactions"?: CapabilitySpec<ParamsCardTransactions, CardTransactions>;
  /** 查询空教室 */
  "classroom.available"?: CapabilitySpec<ParamsClassroomAvailable, ClassroomAvailable>;
  /** 列出教学楼（空教室 discovery） */
  "classroom.buildings"?: CapabilitySpec<ParamsClassroomBuildings, ClassroomBuildings>;
  /** 空教室近期候选参数规划（只读离线生成） */
  "classroom.prefetch"?: CapabilitySpec<ParamsClassroomPrefetch, ClassroomPrefetch>;
  /** climate.command（ADR-040） */
  "climate.command"?: CapabilitySpec<ParamsClimateCommand, ClimateCommand>;
  /** climate.devices（ADR-040） */
  "climate.devices"?: CapabilitySpec<Record<string, unknown>, ClimateDevices>;
  /** climate.status（ADR-040） */
  "climate.status"?: CapabilitySpec<ParamsClimateStatus, ClimateStatus>;
  /** 学校公开电话黄页（ADR-084；只读目录，拨号由用户在宿主触发） */
  "directory.phones"?: CapabilitySpec<ParamsDirectoryPhones, DirectoryPhones>;
  /** energy.meters（ADR-040） */
  "energy.meters"?: CapabilitySpec<Record<string, unknown>, EnergyMeters>;
  /** 获取水电用量 */
  "energy.usage"?: CapabilitySpec<ParamsEnergyUsage, EnergyUsage>;
  /** 获取考试安排 */
  "exam.list"?: CapabilitySpec<ParamsExamList, ExamList>;
  /** 用户显式投稿；不可缓存或自动重放（ADR-113） */
  "faculty.review.submit"?: CapabilitySpec<ParamsFacultyReviewSubmit, FacultyReviewSubmit>;
  /** 来源维护归属的统一教师评价（ADR-119） */
  "faculty.reviews"?: CapabilitySpec<ParamsFacultyReviews, FacultyReviews>;
  /** 检索学校公开教师资料（ADR-050） */
  "faculty.search"?: CapabilitySpec<ParamsFacultySearch, FacultySearch>;
  /** forum.session（ADR-052；仅前台、不缓存） */
  "forum.session"?: CapabilitySpec<ParamsForumSession, ForumSession>;
  /** 通用兜底域：长尾/冷门校园数据，由本体渲染，adapter 只给数据+语义角色（见 ADR-001 §3.6） */
  "generic.section"?: CapabilitySpec<ParamsGenericSection, GenericSection>;
  /** 获取绩点汇总 */
  "gpa.summary"?: CapabilitySpec<ParamsGpaSummary, GpaSummary>;
  /** 获取学期成绩列表 */
  "grades.list"?: CapabilitySpec<ParamsGradesList, GradesList>;
  /** 获取当前借阅列表 */
  "library.loans"?: CapabilitySpec<Record<string, unknown>, LibraryLoans>;
  /** 检索书目（ADR-088） */
  "library.search"?: CapabilitySpec<ParamsLibrarySearch, LibrarySearch>;
  /** messages.conversations（ADR-098；前台消息、群名称与内联头像） */
  "messages.conversations"?: CapabilitySpec<ParamsMessagesConversations, MessagesConversations>;
  /** 前台会话可选信息的稀疏补全（ADR-099/108） */
  "messages.enrich"?: CapabilitySpec<ParamsMessagesEnrich, MessagesEnrich>;
  /** messages.history（ADR-061；前台消息） */
  "messages.history"?: CapabilitySpec<ParamsMessagesHistory, MessagesHistory>;
  /** 读取同来源消息图片（ADR-124） */
  "messages.image"?: CapabilitySpec<ParamsMessagesImage, MessagesImage>;
  /** messages.list（ADR-052；仅前台、不缓存） */
  "messages.list"?: CapabilitySpec<ParamsMessagesList, MessagesList>;
  /** 显式浏览同来源消息网页（ADR-123） */
  "messages.open"?: CapabilitySpec<ParamsMessagesOpen, MessagesOpen>;
  /** messages.send（ADR-061；前台消息） */
  "messages.send"?: CapabilitySpec<ParamsMessagesSend, MessagesSend>;
  /** messages.session（ADR-052；仅前台、不缓存） */
  "messages.session"?: CapabilitySpec<ParamsMessagesSession, MessagesSession>;
  /** 获取通知详情 */
  "notice.detail"?: CapabilitySpec<ParamsNoticeDetail, NoticeDetail>;
  /** 获取通知列表 */
  "notice.list"?: CapabilitySpec<ParamsNoticeList, NoticeList>;
  /** 包内页面同包前台动作（仅前台、不缓存、须用户手势逐次准入） */
  "page.action"?: CapabilitySpec<ParamsPageAction, PageAction>;
  /** 包内页面同包只读查询（不缓存、仅同包页面调用，不得发起写副作用） */
  "page.query"?: CapabilitySpec<ParamsPageQuery, PageQuery>;
  /** 获取当前用户资料 */
  "profile.me"?: CapabilitySpec<Record<string, unknown>, ProfileMe>;
  /** 同包只读查询表单（ADR-083/082；1.0保留ADR-071语义） */
  "query.controls"?: CapabilitySpec<ParamsQueryControls, QueryControls>;
  /** 学校提供完整只读补齐计划（ADR-109；面向课表/成绩/考试等标准查询） */
  "query.prefetch"?: CapabilitySpec<ParamsQueryPrefetch, QueryPrefetch>;
  /** 获取指定周课表 */
  "schedule.week"?: CapabilitySpec<ParamsScheduleWeek, ScheduleWeek>;
  /** 获取学年学期列表 */
  "term.list"?: CapabilitySpec<ParamsTermList, TermList>;
}
