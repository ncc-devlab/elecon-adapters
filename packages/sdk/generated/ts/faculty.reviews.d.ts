// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface FacultyReviews {
  /** 与请求相同的教师ID，属于搜索来源。 */
  teacherId: string;
  /** 评价来源对应的教师显示姓名，纯文本；当教师目录与评价服务分离时供脚本对齐与核对，缺失时沿用搜索结果姓名。 */
  teacherName?: string;
  /** 总体评价打分制式声明，由脚本作者按学校评价服务选择，驱动列表展示、统计摘要与投稿控件。 */
  ratingScale: FacultyReviewsRatingScale;
  /** 扩展评价维度与表单选项声明，由脚本按学校评价服务声明，驱动多维列表展示、统计摘要与投稿控件；省略表示仅使用基础评分与正文。 */
  dimensions?: FacultyReviewsDimensions;
  /** 当前页评价；空表示本次查询无记录。 */
  items: FacultyReviewsItems[];
  /** 评价服务的展示名称。 */
  sourceLabel: string;
  /** 评价服务HTTPS来源。 */
  sourceUrl: string;
  /** 下一页不透明游标；缺失表示无后续。 */
  nextCursor?: string;
  /** 本教师在来源指定查询范围内全部公开评价统计，不受分页影响；缺失表示未提供，不等于零。 */
  statistics?: FacultyReviewsStatistics;
}

export interface FacultyReviewsRatingScale {
  /** 总体评分制式：thumbs（赞/踩）、thumbsNeutral（赞/中评/踩）、stars5（5星制：whole 为 1–5，half 为 0.5–5）、percent100（百分制 0–100）。 */
  kind: "thumbs" | "thumbsNeutral" | "stars5" | "percent100";
  /** 仅 stars5 生效：whole（一星步进 1–5）或 half（半星步进 0.5–5）；省略默认 whole。 */
  starStep?: "whole" | "half";
}

export interface FacultyReviewsDimensions {
  /** 课程难度评分维度声明；省略表示评价来源不支持课程难度打分。 */
  difficulty?: FacultyReviewsDimensionsDifficulty;
  /** 「是否愿意再选」维度声明；省略表示评价来源不支持该维度。 */
  wouldTakeAgain?: FacultyReviewsDimensionsWouldTakeAgain;
  /** 受控评价标签维度声明；省略表示评价来源不支持标签选择。 */
  tags?: FacultyReviewsDimensionsTags;
  /** 该教师在评价来源中已有的课程名称候选列表，供投稿表单快捷点选，用户仍可自由输入新课程名称；省略表示未提供候选。 */
  subjects?: string[];
}

export interface FacultyReviewsItems {
  /** 来源内稳定评价ID。 */
  id: string;
  /** 来源课程名；未注明时由来源明确标注。 */
  subject: string;
  /** 评价纯文本，不作为HTML执行。 */
  content: string;
  /** 与顶层 ratingScale 对应的总体评分结果。 */
  rating: FacultyReviewsItemsRating;
  /** 可选课程难度评分（遵循 dimensions.difficulty 量表，数值越高表示难度越大）；缺失表示本条未评价难度。 */
  difficultyScore?: number;
  /** 可选作者是否愿意再选该教师课程；缺失表示本条未作答。 */
  wouldTakeAgain?: boolean;
  /** 可选本条评价附带的标签标识（优先按 dimensions.tags.options 匹配展示文案）；缺失表示无标签。 */
  tags?: string[];
  /** 评价发布时间，RFC3339；不是抓取时间。 */
  createdAt: string;
}

export interface FacultyReviewsStatistics {
  /** 当前范围全部公开评价数量，单位条。 */
  total: number;
  /** 当前范围全部公开好评数量，单位条（thumbs / thumbsNeutral 提供）。 */
  good?: number;
  /** 当前范围全部公开中评数量，单位条（thumbsNeutral 提供）。 */
  neutral?: number;
  /** 当前范围全部公开差评数量，单位条（thumbs / thumbsNeutral 提供）。 */
  bad?: number;
  /** 当前范围总体平均分（stars5 为 0–5，percent100 为 0–100）。 */
  average?: number;
  /** 参与总体平均分计算的评价数量，单位条；缺失表示未单独区分分母。 */
  ratedOverallCount?: number;
  /** 当前范围课程难度平均分（遵循 dimensions.difficulty 量表）；缺失表示未提供或无难度样本。 */
  averageDifficulty?: number;
  /** 参与课程难度平均分计算的评价数量，单位条；缺失表示未提供。 */
  ratedDifficultyCount?: number;
  /** 选择「愿意再选」的评价数量，单位条（须与 wouldTakeAgainTotal 同时提供）。 */
  wouldTakeAgainCount?: number;
  /** 对「是否愿意再选」作答的评价总数，单位条；须满足 wouldTakeAgainCount <= wouldTakeAgainTotal <= total。 */
  wouldTakeAgainTotal?: number;
  /** 当前范围高频标签汇总；缺失表示未提供。 */
  topTags?: FacultyReviewsStatisticsTopTags[];
}

export interface FacultyReviewsDimensionsDifficulty {
  /** 课程难度量表最低分（通常为 1，表示非常轻松）。 */
  min: number;
  /** 课程难度量表最高分（通常为 5，表示非常硬核），须大于 min。 */
  max: number;
  /** 课程难度步进值（0.5 或 1）；省略默认 1。 */
  step?: number;
  /** 投稿时课程难度是否选填；省略或 true 表示选填，false 表示必填。 */
  optional?: boolean;
}

export interface FacultyReviewsDimensionsWouldTakeAgain {
  /** 投稿时「是否愿意再选」是否选填；省略或 true 表示选填，false 表示必填。 */
  optional?: boolean;
}

export interface FacultyReviewsDimensionsTags {
  /** 单条评价最少须选择的标签数量；省略或 0 表示标签选填，大于等于 1 表示必填且须小于等于 maxSelect。 */
  minSelect?: number;
  /** 单条评价最多可选择的标签数量。 */
  maxSelect: number;
  /** 可供选择与展示的受控标签词典，id 在列表内唯一。 */
  options: FacultyReviewsDimensionsTagsOptions[];
}

export interface FacultyReviewsItemsRating {
  /** 态度评级：thumbs 使用 good/bad；thumbsNeutral 使用 good/neutral/bad。 */
  sentiment?: "good" | "neutral" | "bad";
  /** 总体数值评分：stars5 整星为 1–5、半星为 0.5–5，percent100 为 0–100。 */
  score?: number;
}

export interface FacultyReviewsStatisticsTopTags {
  /** 高频标签标识。 */
  id: string;
  /** 可选标签展示文本；缺失时按 dimensions.tags.options 查找，均缺失则展示 id。 */
  label?: string;
  /** 该标签在当前范围评价中的出现次数，单位次。 */
  count: number;
}

export interface FacultyReviewsDimensionsTagsOptions {
  /** 来源内稳定的受控标签标识，投稿时原样回传。 */
  id: string;
  /** 按当前语言本地化后的标签展示文本，纯文本。 */
  label: string;
  /** 可选标签情感极性，供原生界面区分柔和徽章样式。 */
  polarity?: "positive" | "neutral" | "negative";
}
