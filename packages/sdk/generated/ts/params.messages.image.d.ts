// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsMessagesImage {
  /** 本次核验的远端服务账号 ID；须与请求账号一致。 */
  accountId: string;
  /** 源站会话 ID；由 serviceId/accountId/conversationKind 共同限定。 */
  conversationId: string;
  /** group 群聊，direct 私聊；相同 ID 的不同类型不合并。 */
  conversationKind: "group" | "direct";
  /** 源站稳定消息 ID；十进制大整数保留字符串。 */
  messageId: string;
  /** 请求图片规格：thumbnail 用于聊天气泡内缩略图预览（源站不支持时脚本可回退返回原图），original 用于点击放大查看；缺省等同 original。 */
  variant?: "thumbnail" | "original";
}
