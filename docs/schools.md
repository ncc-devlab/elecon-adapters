# 学校迁移与维护位置

迁移基线为公开仓 `e0ccfb358b5fa851778c1d2a32bb9fe1a09d7cdb`。旧 V1 代码保存在 Git 历史与本地 `archive/pre-source-packages-20261125` 引用中；当前源码包不沿用其 Broker/Masker、原生登录或 catalog 分发机制。

| 学校/示例 | 现行位置与状态 | 撤下或待完成 |
|---|---|---|
| 复旦 | [`school-fudan`](../adapters/school-fudan/README.md)，SDK28 候选 `community-fudan-notices`；只有公开通知首页 | 许可、维护者与真实页面验证；教务、研究生、校园卡等未迁移 |
| 西交 | [`school-xjt`](../adapters/school-xjt/README.md)，SDK28 候选 `community-xjt-notices`；只接受无挑战的公开通知 HTML | 许可、维护者、真实页面验证；遇 JS 挑战明确失败，旧伪造指纹握手未迁移 |
| 清华 | 暂无活动包；旧 `adapters/school-thu` 已从源码发现范围撤下 | 通知实际依赖 WebVPN 登录，旧代码依赖已退役的 Broker 凭据注入；缺少 tracked 合成夹具及可信会话流程，不能声称已迁移 |
| 西电 | 核心仓 `school-scripts/xidian/`，本科/研究生基础包；增强包在 `school-scripts/xidian-chaoxing/` | 本仓不复制签发同一包 ID，不把旧社区 V1 包映射成核心包；版本、获取方式和发布公钥以核心的学校 README 与签名手册为准 |
| hello | 使用本仓当前合成示例及 `vendor/adapters/_template/trusted/` | 旧 V1 school-helloworld 不再作为脚手架 |

复旦与西交新包 ID 明确区别于旧 adapter ID，避免暗示格式迁移会自动继承旧身份、凭据或发布者授权。SDK28 和 `/4` 是当前实现的作者接口，包签名、客户端批准具体 digest 以及真实学校验证是不同步骤。

## 清华待迁移证据

历史代码声明通知、成绩、课表、校园卡余额与流水，但没有提交对应的合成回归。通知入口通过 WebVPN 访问校内门户，不能称为公开无凭据通知。其输出曾使用当前 schema 不接受的 `category: campus`；课表和金额等映射也需要逐字段复核。替换 manifest 不能补齐认证与业务正确性。

重新接入时先选一个只读能力，按当前 SDK 编写学校登录与会话核验，准备成功、会话失效和响应漂移的合成 fixture，校验精确输出 schema，再声明该能力。源码来源与许可也需补齐；本轮未新建一个空有能力声明的清华包。

## 证据和许可

本轮学校测试仅请求模拟 `fetch`。通过表示实现能处理仓内合成样本；不代表当前源站、真实账号、设备平台或人工审查通过。复旦历史样本为合成数据，西交已改用小型合成结构样本；旧录制页面和协议试验留在历史中，本机忽略的研究材料仍留原处。

迁移前三校目录及公开仓根均未附源码许可证。复旦历史文档提及 DanXi 请求方向，但未确认具体派生范围；不能直接套用核心 MIT 或第三方的许可证。候选包的 `LICENSE.md` 明确记录这些未知项，维护者确认权利和许可之前，不把离线通过标记成已获发布授权。
