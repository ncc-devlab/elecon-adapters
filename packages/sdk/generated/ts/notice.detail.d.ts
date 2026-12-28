// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface NoticeDetail {
  /** 通知的校内作用域标识。 */
  id: string;
  /** 通知标题。 */
  title: string;
  /** 通知原文网页 HTTP(S) URI；省略表示源站不提供独立网页地址。 */
  url?: string;
  /** 通知正文纯文本；省略表示源站不提供。 */
  content?: string;
  /** 通知正文结构化排版块列表（段落、小标题与经排版可行性核验的二维数据表格）；省略时按纯文本 content 渲染。 */
  blocks?: NoticeDetailBlocks[];
  /** 通知最后更新时间，RFC3339/UTC；省略表示源站不提供。 */
  updatedAt?: string;
  /** 通知附件列表；省略表示源站不提供。 */
  attachments?: NoticeDetailAttachments[];
}

export interface NoticeDetailBlocks {
  /** 排版块类型：正文段落、小标题或数据表格。 */
  kind: "paragraph" | "heading" | "table";
  /** 段落或小标题纯文本；表格块省略。 */
  text?: string;
  /** 小标题层级（1–4）；非小标题块省略。 */
  level?: number;
  /** 表格标题说明；无标题或非表格块省略。 */
  caption?: string;
  /** 表格顶部表头行数；省略表示无明确表头行。 */
  headerRowCount?: number;
  /** 归一化二维表格纯文本矩阵（已展开跨行跨列且各行等宽）；非表格块省略。 */
  rows?: string[][];
}

export interface NoticeDetailAttachments {
  /** 附件名称。 */
  name: string;
  /** 附件资源 HTTP(S) URI。 */
  url: string;
  /** 附件大小，单位为字节；省略表示源站不提供。 */
  sizeBytes?: number;
  /** 附件的 MIME 类型；省略表示源站不提供。 */
  mimeType?: string;
}
