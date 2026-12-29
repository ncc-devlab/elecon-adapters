# 清华大学 THU Info 公开公告（`school-thu`）

状态：**官方适配器包（合成离线验证与匿名公开接口核对通过；发布前需复核真实公开接口与签名签发）。** 包 ID 为 `school-thu`，`schoolId` 为 `thu`。

| 项目 | 范围 |
|---|---|
| 能力 | `notice.list`、`notice.detail`，输出 `elecon.notice.list@1.0` / `elecon.notice.detail@1.0` |
| 来源 | `https://app.cs.tsinghua.edu.cn/api/announce?page=<n>&version=0.0.0`（THU Info App 公开公告） |
| 网络 | 仅 `https://app.cs.tsinghua.edu.cn`；不跟随重定向，不登录、不读写凭据 |
| 列表参数 | `page` 正整数；`size` 1–100；`category` 省略或 `admin` 则返回公告，其他分类返回空 |
| 详情参数 | `id` 必填；按有界分页（最多 8 页）查找 id 并返回标题/正文 |
| 错误 | HTTP/重定向失败、非数组/非 JSON 页面结构变化、缺失文章、非法参数均显式报错 |

来源是 THU Info 客户端公开公告接口，**不是**教务处/信息门户新闻。信息门户新闻、校历、成绩、课表、
校园卡、图书馆等接口位于清华 WebVPN/统一身份之后，见
`elecon-adapters-tests/thu/docs/interface-inventory.md`，本包不声明这些能力。

测试使用合成 JSON，不请求学校网站。2026-12-22 匿名探测确认公开接口分页返回 5/4/0 条（见
`elecon-adapters-tests/thu/docs/evidence/`）。发布前仍需维护者、许可确认、真实公开接口复核与离线
宿主导入验证。
