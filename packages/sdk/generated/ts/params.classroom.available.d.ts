// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsClassroomAvailable {
  /** 查询日历日 YYYY-MM-DD */
  date?: string;
  /** 学期标识，如 2025-2026-2；省略=当前学期（若源站需要） */
  term?: string;
  /** 教学周序号 */
  week?: number;
  /** 星期 1=周一 … 7=周日 */
  weekday?: number;
  /** 区域名称或校内分区 code（可选，校作用域） */
  zone?: string;
  /** 教学楼展示名；模糊匹配时 adapter 自定，优先用 buildingId */
  building?: string;
  /** 教学楼校内 id/code（如西电 JXLDM） */
  buildingId?: string;
  /** 教室展示名过滤 */
  room?: string;
  /** 教室校内 id */
  roomId?: string;
  /** IANA 时区；调用方可选提示；权威声明在 adapter emits */
  timeZone?: string;
  /** true=只返回当日全部节次均空闲的教室；默认 false=返回楼内全部教室分节列表 */
  onlyAvailable?: boolean;
  /** query.controls 同来源字段值，最多32项/32KiB UTF-8；仅同包声明表单时使用。学校脚本重验字段和组合，不提升为其他宿主参数；省略保留标准参数行为。 */
  filters?: Record<string, string | number | boolean | string[] | ParamsClassroomAvailableFiltersValue>;
}

export interface ParamsClassroomAvailableFiltersValue {
  /** 同日开始墙钟时刻，HH:mm；必须早于end。 */
  start: string;
  /** 同日结束墙钟时刻，HH:mm；不含该时刻。 */
  end: string;
}
