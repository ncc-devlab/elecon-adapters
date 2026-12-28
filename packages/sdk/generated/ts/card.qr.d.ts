// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface CardQr {
  /** 学校返回的原始二维码文本载荷（与 imageBase64 至少提供一项；同时提供时宿主优先原生矢量绘制并适配主题色与深色模式）。仅供当前前台页面短时显示，不写缓存或日志。 */
  qrPayload?: string;
  /** 可选的二维码纠错等级（仅搭配 qrPayload 使用，缺省由宿主按 M 级生成）。 */
  qrErrorCorrection?: "L" | "M" | "Q" | "H";
  /** 学校返回的 PNG 图片标准 base64，不含 data URI 前缀；最多 256 KiB（与 qrPayload 至少提供一项）。仅供当前前台页面短时显示，不写缓存或日志。 */
  imageBase64?: string;
  /** 脚本取得二维码的时刻，RFC3339；不声称源站签发时刻。 */
  issuedAt: string;
  /** 客户端停止显示的截止时刻，RFC3339，须晚于 issuedAt；非学校承诺的有效期，宿主最多显示 60 秒。 */
  expiresAt: string;
  /** 学校声明的用途文字，例如校园身份或校园卡；缺失则不推断支付用途。 */
  purpose?: string;
}
