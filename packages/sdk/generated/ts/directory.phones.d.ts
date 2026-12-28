// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface DirectoryPhones {
  /** 当前返回的公开电话条目（local 模式下为全量目录，script 模式下为基线默认条目或当前检索页结果）；空数组仅表示已确认无匹配或无默认条目，不表示请求失败。 */
  items: DirectoryPhonesItems[];
  /** 目录入口的绝对 HTTP(S) URL，供用户核对来源。 */
  sourceUrl: string;
  /** 作者最后核对公开来源的日历日 YYYY-MM-DD（远端即时检索目录无人工核验日时可省略）；不是抓取时间或学校对电话有效性的确认。 */
  verifiedDate?: string;
  /** 搜索参数处理模式：local 表示宿主在当前目录结果上直接本地过滤（省略默认 local，适用于内置静态表或运行时已拉取全量目录）；script 表示宿主将用户提交的搜索词与分页参数发送给脚本查询。 */
  search?: "local" | "script";
  /** 电话查询来源系统或目录名称，纯文本；省略表示不单独标注来源系统名称。 */
  sourceSystem?: string;
  /** 脚本显式声明的可选分类列表（例如 script 模式下基线 items 为空或仅含常用电话时供分类筛选）；省略时由宿主按基线 items 的 category 聚合。 */
  categories?: string[];
  /** 当前查询页码，从 1 开始；仅脚本分页检索时返回，省略表示未分页。 */
  page?: number;
  /** 是否还有下一页查询结果；省略表示无后续分页。 */
  hasNext?: boolean;
  /** 当前检索条件下的匹配电话总条数；省略表示来源未提供总数。 */
  total?: number;
}

export interface DirectoryPhonesItems {
  /** 学校和当前包内稳定的电话条目标识；同名服务或不同校区不得混合。 */
  id: string;
  /** 公开服务或办公室名称，纯文本。 */
  name: string;
  /** 学校提供的分类或所属单位，纯文本；客户端不预设学校类别。 */
  category: string;
  /** 可拨号码：3–15 位数字，可有前导加号；地区号由脚本明确补全，不含分机、USSD 或 URI。 */
  phone: string;
  /** 此号码的公开来源绝对 HTTP(S) URL，供核对；省略时沿用顶层目录 sourceUrl，不是脚本网络授权。 */
  sourceUrl?: string;
  /** 来源明确的校区，纯文本；省略表示来源未提供，不按号码猜测。 */
  campus?: string;
  /** 公开办公地点，纯文本；省略表示未知。 */
  address?: string;
  /** 公开服务范围、时间或分机说明，纯文本；省略表示未提供，不自动执行分机。 */
  note?: string;
}
