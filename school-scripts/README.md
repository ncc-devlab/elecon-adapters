# school-scripts/ — 官方适配器源码目录

所有包均基于 `@elecon/sdk` 显式 `defineAdapter` / `defineVariants` 声明（零手写 `manifest.json`），并通过 `@elecon/cli` 校验与打包：

- `xidian/`：西安电子科技大学本/研官方基础包（`school-xidian-undergraduate`、`school-xidian-postgraduate`，MPL-2.0）
- [fudan/](fudan/) 提供复旦本研成绩和公开通知，以及本科教务（`school-fudan`、`school-fudan-postgraduate`）
- [xjt/](xjt/) 提供西交本研教务和公开通知（`school-xjtu`、`school-xjtu-postgraduate`）
- [thu/](thu/) 提供清华本研教务和 THU Info 公告（`school-thu`、`school-thu-postgraduate`）
- [_shared/](_shared/) 存放以上三校共用的网页登录、凭据隔离、只读请求和离线用例，编译时随各包一起打包
- `helloworld/`：离线合成示例包（`example-hello`，仅作开发示例，不进入官方学校目录）
