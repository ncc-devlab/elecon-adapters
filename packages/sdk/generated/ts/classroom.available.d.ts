// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ClassroomAvailable {
  /** 实际采用的查询日历日，格式为 YYYY-MM-DD；未使用日历日轴时省略。 */
  date?: string;
  /** 实际采用的学期标识；未使用或来源未提供时省略。 */
  term?: string;
  /** 实际采用的教学周序号，从 1 开始；未使用教学周轴时省略。 */
  week?: number;
  /** 实际采用的星期序号，1=周一至 7=周日；未使用时省略。 */
  weekday?: number;
  /** IANA 时区；adapter 声明；用于解释各节次墙钟起止时刻。 */
  timeZone?: string;
  /** 空教室数据的来源系统名称或标识；缺失表示来源未提供。 */
  sourceSystem?: string;
  /** 空教室数据在来源系统中的更新时间，格式为 RFC3339/UTC；缺失表示来源未提供。 */
  updatedAt?: string;
  /** 学校脚本可选声明的分节状态图例说明列表（按展示顺序，state 不重复）；颜色由宿主主题统一校准（脚本不传颜色值），省略时宿主展示默认 6 状态标准图例。 */
  legend?: ClassroomAvailableLegend[];
  /** 符合查询条件的教室列表；无匹配教室时可为空数组。 */
  items?: ClassroomAvailableItems[];
  /** 学校脚本实际采用的字段值；缺失表示来源不提供回显，不可猜测为请求原值。 */
  appliedFilters?: Record<string, string | number | boolean | string[] | ClassroomAvailableAppliedFiltersValue>;
  /** 实际查询条件范围的完整性证据；缺失表示完整性未知，不是完整或空结果。 */
  coverage?: ClassroomAvailableCoverage;
}

export interface ClassroomAvailableLegend {
  /** 跨校通用的标准分节状态语义标识：free=空闲、course=上课、exam=考试、borrowed=在借、occupied=通用占用兜底、unknown=未知。 */
  state: "free" | "course" | "exam" | "borrowed" | "occupied" | "unknown";
  /** 可选图例短标签，纯文本（不含颜色值）；省略时使用宿主对应状态的多语言标准名称。 */
  label?: string;
  /** 可选的学校来源状态含义补充说明（如『含调课排课』『教室屏蔽或教务保留』），纯文本。 */
  description?: string;
}

export interface ClassroomAvailableItems {
  /** 教室所属区域代码或标识（如校区、教学区、楼群）；无分区学校或来源未提供时省略。 */
  zone?: string;
  /** 教室所属区域的展示名称；缺失时回退至 zone。 */
  zoneLabel?: string;
  /** 教学楼展示名；禁止空串；未知填 "-" */
  building: string;
  /** 教学楼在校内系统中的标识或代码；缺失表示来源未提供。 */
  buildingId?: string;
  /** 教室展示名；禁止空串；未知填 "-" */
  room: string;
  /** 教室在校内系统中的标识；缺失表示来源未提供。 */
  roomId?: string;
  /** 楼层，字符串以兼容「B1」「东3」等 */
  floor?: string;
  /** 教室容纳人数，单位为人；缺失表示来源未提供。 */
  capacity?: number;
  /** 教室设备名称列表；缺失表示来源未提供设备信息。 */
  equipment?: string[];
  /** 当日教学节次上的聚合占用；false=全天已知节次均未占用，true=当日存在占用节次。 */
  occupied?: boolean;
  /** available=当日全部节次空闲；occupied=当日全部节次占用；partial=当日部分节次占用；unknown=无法判定 */
  status?: "available" | "occupied" | "partial" | "unknown";
  /** 按学校当日教学节次（1..N，至多 24 节）划分的分节占用列表，不建模课间、午休或晚间非课程空窗期；缺失表示该校未提供分节粒度。 */
  sections?: ClassroomAvailableItemsSections[];
  /** 学校教室类型；缺失表示未知，不生成通用默认类型。 */
  roomType?: ClassroomAvailableItemsRoomType;
  /** 教学布置的座位容量，单位人；缺失表示未知，不能以0代替或继承考试容量。 */
  teachingCapacity?: number;
  /** 考试布置的座位容量，单位人；缺失表示未知，不能以0代替或继承教学容量。 */
  examCapacity?: number;
}

export interface ClassroomAvailableAppliedFiltersValue {
  /** 同日开始墙钟时刻，HH:mm；必须早于end。 */
  start: string;
  /** 同日结束墙钟时刻，HH:mm；不含该时刻。 */
  end: string;
}

export interface ClassroomAvailableCoverage {
  /** 是否已完整覆盖实际采用条件的查询范围；true不等于查询全校，false表示仅部分结果。 */
  complete: boolean;
  /** 可选纯文本范围和不完整原因说明；不用于推断未返回教室的状态。 */
  description?: string;
}

export interface ClassroomAvailableItemsSections {
  /** 节次序号，从 1 开始，最大为 24。 */
  index: number;
  /** 该节次是否被占用。 */
  occupied: boolean;
  /** 跨校通用的标准分节状态语义：free=空闲、course=上课（含调补课）、exam=考试、borrowed=在借、occupied=通用占用兜底、unknown=未知；省略时由宿主按 occupied 推导，颜色由宿主主题统一校准。 */
  state?: "free" | "course" | "exam" | "borrowed" | "occupied" | "unknown";
  /** 展示用，如「第3节」 */
  label?: string;
  /** 该节墙钟起点，推荐 HH:mm；解释时区见顶层 timeZone */
  timeStart?: string;
  /** 该节墙钟终点，推荐 HH:mm */
  timeEnd?: string;
  /** 学校脚本提供的本节状态依据或占用原因，纯文本；缺失表示来源未提供。 */
  reason?: string;
}

export interface ClassroomAvailableItemsRoomType {
  /** 学校提供的教室类型名称，不据名称推断设备或用途权限。 */
  label: string;
  /** 学校作用域的类型代码；缺失表示来源未提供，不能以label替代。 */
  code?: string;
}
