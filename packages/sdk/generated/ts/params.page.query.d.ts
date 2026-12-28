// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsPageQuery {
  /** 同包页面声明的只读查询标识（小写字母、数字、点与下划线）。 */
  query: string;
  /** 同包页面编码的本次查询参数，最多 8192 个 Unicode 码点，缺省为空；由包解释。 */
  input?: string;
}
