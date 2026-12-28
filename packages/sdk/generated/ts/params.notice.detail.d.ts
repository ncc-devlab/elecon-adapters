// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsNoticeDetail {
  /** 来自 notice.list 的稳定通知标识。 */
  id: string;
  /** 来自 notice.list 的源站通知详情链接；可省略由脚本按 id 定位。 */
  url?: string;
}
