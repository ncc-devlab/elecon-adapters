// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsDirectoryPhones {
  /** 用户提交的电话检索关键词（名称、部门、校区或号码）；省略表示拉取基线目录或仅按分类分页浏览，仅在基线目录声明 search 为 script 时由宿主发送。 */
  query?: string;
  /** 按学校分类或所属单位筛选；省略表示全部类别，仅在 search 为 script 时由宿主发送。 */
  category?: string;
  /** 从 1 开始的查询页码；省略默认为 1。 */
  page?: number;
  /** 单页返回条数上限；省略由脚本采用默认分页大小。 */
  size?: number;
}
