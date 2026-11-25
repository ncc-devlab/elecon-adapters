# 离线源码示例

`community.hello` 是 SDK28 的合成示例，提供 `notice.list` 1.1。
不声明网络、浏览器或账号；模块拆分用于演示构建为单个 ESM。
这是新源码包身份，不接续 V1 `school-helloworld` 的安装或凭据。

在仓库根执行 `npm run check`、`npm run build -- --adapter=school-helloworld`。
随后按 [贡献指南](../../CONTRIBUTING.md) 用自己的密钥签发构建目录，
在支持 `/4` 的宿主中检查并批准导入。自动测试不等于宿主设备验收。

此目录为本次迁移新编写的合成示例，未复制旧学校协议代码。
仓库尚未统一授权历史学校代码，发布前按 [来源说明](../../THIRD_PARTY.md) 确认许可。
