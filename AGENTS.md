# elecon-adapters 工作约定

- 当前路线是 `elecon-script/4`、SDK28/29；入口见 README 与 CONTRIBUTING。
- `vendor/` 只能由固定干净核心提交的镜像脚本更新，不手改契约或签名实现。
- `adapters/` 只放当前源码候选和合成示例；旧 V1 历史通过 Git 引用查阅。
- 保留已有工作区改动和忽略的本机研究材料；不提交真实账号、凭据、设备标识或发布密钥。
- 验证用 `npm ci`、`npm run check`、`npm run build`；学校测试全部离线。
- 自动回归、真实学校验证、设备验证、人工审阅与发布分别报告，不互相替代。
- AI 辅助提交带 `Assisted-by: Codex`；本轮允许不签名提交，不推送远端。
