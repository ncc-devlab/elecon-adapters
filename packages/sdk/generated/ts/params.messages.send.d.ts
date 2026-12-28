// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsMessagesSend {
  /** 本次核验的远端服务账号 ID；须与请求账号一致。 */
  accountId: string;
  /** 源站会话 ID；由 serviceId/accountId/conversationKind 共同限定。 */
  conversationId: string;
  /** group 群聊，direct 私聊；相同 ID 的不同类型不合并。 */
  conversationKind: "group" | "direct";
  /** 调用方生成的请求关联 ID（不透明字符串，客户端默认生成非零十进制整数以兼容整型后端）；同次点击保持不变，绝不自动重发；后端不需要时可省略。 */
  clientId?: string;
  /** 用户明确发送的非空纯文本，最多 4000 字符；不可全为空白。 */
  text: string;
}
