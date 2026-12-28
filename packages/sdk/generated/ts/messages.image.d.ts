// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface MessagesImage {
  /** 图片编码格式，必须与字节魔数匹配。 */
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  /** 图片文件的标准 base64，解码后最多 2.5 MiB（2,621,440 字节）。 */
  base64: string;
}
