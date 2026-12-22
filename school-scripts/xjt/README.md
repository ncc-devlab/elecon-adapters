# 西安交通大学教务处公开通知（社区）

状态：**社区候选包，仅有合成离线验证与匿名公开页面核对；未签名发布，许可待确认。** 包 ID 为
`community-xjt-notices`，与已退役的 V1 `school-xjt` 身份分开；不会迁移旧学校身份或凭据。

| 项目 | 范围 |
|---|---|
| 能力 | `notice.list`、`notice.detail`，分别输出 `elecon.notice.list@1.0`、`elecon.notice.detail@1.0` |
| 列表来源 | `https://dean.xjtu.edu.cn/`，只读首页一次 GET |
| 详情来源 | 同源 `/info/<栏目>/<文章>.htm`，或由列表给出的同源 `content.jsp?...wbnewsid=<id>` |
| 网络 | 仅 `https://dean.xjtu.edu.cn`；不跟随重定向，不登录、不读写凭据 |
| 参数 | `page` 省略或为 1；`size` 为正整数时限制本页输出；`category` 过滤本页分类 |
| 详情 | `id` 必填；可选 `url`（必须同源且文章 id 一致） |
| 错误 | HTTP/重定向失败、挑战页、目标栏目/详情布局变化、非法 URL 均显式报错 |

列表解析只接受「通知公告」栏目内同源的文章路径（`/info/<栏目>/<文章>.htm` 与
`content.jsp?...wbnewsid=<文章>`），排除导航、脚本链接、重复文章与非法日期。挑战页
（`challengeId` / `dynamic_challenge`）不会被当作空列表；旧 V1 固定浏览器指纹方案已废弃。
详情只读取正文与同源下载附件，并把 HTML 转为纯文本；`content.jsp` 若被学校要求登录而返回 302，
会显式失败而不是伪造正文。

测试使用合成 HTML，不请求学校网站。2026-12-22 匿名核对过真实列表/详情页（见
`elecon-adapters-tests/xjtu/docs/evidence/`）。发布前仍需维护者、许可确认、真实公开页面复核与当前
离线宿主导入验证。
