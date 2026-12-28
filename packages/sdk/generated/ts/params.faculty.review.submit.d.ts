// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsFacultyReviewSubmit {
  /** 同来源教师ID。 */
  teacherId: string;
  /** 同来源搜索结果教师显示名；当教师目录与评价服务分离时供学校脚本对齐目标教师。 */
  teacherName: string;
  /** 课程名称，去除首尾空白。 */
  subject: string;
  /** 用户主动输入的评价纯文本。 */
  content: string;
  /** 用户明确提交的总体评分。 */
  rating: ParamsFacultyReviewSubmitRating;
  /** 可选课程难度评分（遵循列表 dimensions.difficulty 声明范围）；未选择或来源不支持时省略。 */
  difficultyScore?: number;
  /** 可选「是否愿意再选」；未选择或来源不支持时省略。 */
  wouldTakeAgain?: boolean;
  /** 可选评价标签标识列表（来自列表 dimensions.tags.options）；未选择或来源不支持时省略。 */
  tags?: string[];
  /** 本次显式投稿的幂等标识；同内容重试必须沿用。 */
  requestId: string;
}

export interface ParamsFacultyReviewSubmitRating {
  /** 与教师评价列表声明一致的总体评分制式。 */
  kind: "thumbs" | "thumbsNeutral" | "stars5" | "percent100";
  /** thumbs / thumbsNeutral 制式下用户选择的态度。 */
  sentiment?: "good" | "neutral" | "bad";
  /** stars5（整星 1–5、半星 0.5–5）或 percent100（0–100）制式下用户选择的总体分数。 */
  score?: number;
}
