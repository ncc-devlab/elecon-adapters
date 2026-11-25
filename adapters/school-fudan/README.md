# 复旦大学本科生院公开通知

状态：**SDK28 社区候选包，仅有合成离线验证；未现场验收、未签名发布，许可待确认。** 包 ID 为 `community-fudan-notices`，与退役 V1 `school-fudan` 身份分开；不会迁移旧学校身份或凭据。

| 项目 | 范围 |
|---|---|
| 能力 | `notice.list`，输出 `elecon.notice.list@1.1` |
| 来源 | `https://jwc.fudan.edu.cn/9397/list.htm`，只读首页一次 GET |
| 网络 | 仅 `https://jwc.fudan.edu.cn`；不跟随重定向，不登录、不读写凭据 |
| 参数 | `page` 省略或为 1；`size` 为正整数时限制本页输出；`category` 过滤本页分类 |
| 输出 | 本科生院教学通知；没有可靠日期时省略 `publishedAt` |
| 错误 | HTTP/重定向失败、列表容器变化显式报错；未知页面不会解释为空通知 |

解析仅接受 `.wp_article_list` 内同源的文章路径，排除导航、脚本链接和重复文章。支持 WebPlus `c…a<文章号>/page.htm` 及历史合成夹具的 `/info/<栏目>/<文章号>.htm`。这只是依据已有结构的实现，不能证明当前真实页面仍采用这些选择器。日期仅使用夹具已有的 `data-date`；不猜测网页缺失的发布时间。

从仓库根运行 `npm run check`。测试用模拟 `fetch` 和合成 HTML，覆盖正常列表、参数、相对地址、重复链接、非法日期、页面变化及 HTTP/网络失败，并校验业务 schema。它们不请求学校网站。

`fixtures/notice.list.json` 是迁移前保留的合成样本；其中 `responses.page` 只是测试输入，不再表示宿主代取请求。源码现在通过普通 async handler 主动调用 SDK 全局 `fetch`。

教务成绩、课表、统一认证、研究生、校园卡等尚未迁移，不在清单中。来源和许可证状态见 [LICENSE.md](LICENSE.md)，各校迁移记录见 [schools.md](../../docs/schools.md)。发布前仍需维护者、许可确认、真实公开页面核对和当前宿主导入验证。
