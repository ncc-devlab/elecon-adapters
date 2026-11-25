# 西安交通大学教务处公开通知

状态：**SDK28 社区候选包，只支持直接返回通知 HTML 的页面；合成离线验证通过，未现场验收、未签名发布，许可待确认。** 包 ID 为 `community-xjt-notices`，与退役 V1 `school-xjt` 身份分开。

| 项目 | 范围 |
|---|---|
| 能力 | `notice.list`，输出 `elecon.notice.list@1.1` |
| 来源 | `https://dean.xjtu.edu.cn/`，首页一次只读 GET |
| 网络 | 仅该 HTTPS origin；不跟随重定向，不登录、不读写凭据 |
| 参数 | `page` 省略或为 1；正整数 `size` 限制本页输出；`category` 过滤本页分类 |
| 支持结构 | `div.tz` 的「通知公告」区，同源 `/info/<栏目>/<文章号>.htm` 链接 |
| 限制 | JS 反爬挑战返回 `notice_challenge_required`，不继续握手；分页未实现 |

旧 V1 spike 的固定 Chrome/Linux 指纹、`ctx.setEphemeralCookie`、Broker jar 和服务器回放均已撤下。当前脚本不会将挑战或维护页误报为「零通知」，不会执行站点 JS、提交挑战或重试。真实站点若要求挑战，本包当前不可取数；需单独设计并验证当前受信浏览器流程后才可扩大支持范围。

从仓库根运行 `npm run check`。`fixtures/notices.html` 是重新编写的合成结构样本；测试模拟 `fetch`，覆盖正常及空列表、只取通知区、安全链接、日期缺失、HTTP/网络失败、挑战、页面变化和参数，并校验业务 schema。旧录制页面与挑战令牌未迁入现行包，可从 Git 历史查看。

尚未进行真实学校请求、当前客户端导入或签名发布。来源与许可证状态见 [LICENSE.md](LICENSE.md)，各校迁移记录见 [schools.md](../../docs/schools.md)。
