# 复旦大学本科生院公开通知（`school-fudan`）

状态：**官方适配器包（离线合成验证通过；发布前需复核真实公开页面与签名签发）。** 包 ID 为 `school-fudan`，`schoolId` 为 `fudan`。

| 项目 | 范围 |
|---|---|
| 能力 | `notice.list`，输出 `elecon.notice.list@1.0` |
| 来源 | `https://jwc.fudan.edu.cn/9397/list.htm`，只读首页一次 GET |
| 网络 | 仅 `https://jwc.fudan.edu.cn`；不跟随重定向，不登录、不读写凭据 |
| 参数 | `page` 省略或为 1；`size` 为正整数时限制本页输出；`category` 过滤本页分类 |
| 错误 | HTTP/重定向失败、列表容器变化显式报错；未知页面不会解释为空通知 |

解析仅接受 `.wp_article_list` 内同源的文章路径，排除导航、脚本链接和重复文章。支持 WebPlus `c…a<文章号>/page.htm` 及历史合成夹具的 `/info/<栏目>/<文章号>.htm`。这只是依据已有结构的实现，不能证明当前真实页面仍采用这些选择器。

测试使用合成 HTML，不请求学校网站。来源和许可证状态仍需维护者确认；发布前需核对真实公开页面与当前离线宿主导入流程。
