# 案例 1：公开门户 HTML 解析与极限容错（`example1.sandbox.elecon.app`）

适合 **入门第一站**，零登录、零高危权限，示范如何编写生产级 HTML 公开抓取适配器。

## 覆盖的核心模式与边界

| 能力 | 演示要点 | 靶场对应故障/边界 |
|---|---|---|
| `notice.list` | `elecon:html` 解析、`title` 属性回退文本、中文日期转 RFC3339、同源路径归一化、URL 去重、过滤 `javascript:` 与站外钓鱼外链 | `empty`（合法空表）、`changed`（抛 `invalidResponse`）、`503`（透传 `Retry-After`）、`challenge`（识别 WAF 校验页）、`redirect-offsite`（拒绝跳往未声明域名） |
| `notice.detail` | `readableText({ skip: ["script", "style", ".attachments"] })` 清理脏标签、提取同源安全附件、识别限权跳转登录墙 | `private-403`（302 登录墙转 `authRequired`） |
| `directory.phones` | 电话号码去连字符并满足 `^\+?[0-9]{3,15}$` 契约正则、丢弃空白/非法条目 | `bad-empty` 脏数据过滤 |

## 本地预览与验证

```bash
# 免真机一键在浏览器预览（实时连线 example1.sandbox.elecon.app + v1.0 Schema 校验）
npx elecon preview ./examples/01-portal-notices --live

# 静态编译检查 + 离线单测
npx elecon check ./examples/01-portal-notices
node --import @elecon/cli/register-stdlib --test ./examples/01-portal-notices/tests/adapter.test.mjs
```
