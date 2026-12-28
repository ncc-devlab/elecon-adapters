// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ExamList {
  /** 学期标识，如 2025-2026-2；缺失表示来源未提供。 */
  term?: string;
  /** 考试安排条目列表；缺失表示来源未提供考试安排。 */
  items?: ExamListItems[];
}

export interface ExamListItems {
  /** 校内作用域的课程标识；缺失表示来源未提供。 */
  courseId?: string;
  /** 考试对应的课程名称。 */
  courseName: string;
  /** 考试开始时刻，RFC3339/UTC；缺失表示来源未提供。 */
  examAt?: string;
  /** 考试结束时刻，RFC3339/UTC；缺失表示来源未提供结束时间。 */
  examEndAt?: string;
  /** 考试所在校区；缺失表示来源未提供。 */
  campus?: string;
  /** 考试所在楼栋；缺失表示来源未提供。 */
  building?: string;
  /** 考试所在教室；缺失表示来源未提供。 */
  room?: string;
  /** 考试座位号；缺失表示来源未提供。 */
  seat?: string;
  /** 考试性质或类型（如「期末考试」「期中考试」「补考」「重修」等）；宿主将其与考试时间分隔展示，缺失表示来源未提供。 */
  examType?: string;
  /** 可选的考试批次全称（如包含学年学期的教务考次名）；当源站同时包含学年学期与考试性质时保留完整原值，缺失省略。 */
  examBatch?: string;
  /** 考试状态：已安排、已变更、已取消、已完成或未知；缺失表示来源未提供。 */
  status?: "scheduled" | "changed" | "cancelled" | "completed" | "unknown";
  /** 考试安排变更原因；缺失表示来源未提供。 */
  changeReason?: string;
}
