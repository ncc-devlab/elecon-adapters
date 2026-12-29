# school-scripts/ — 官方适配器源码目录

所有包均基于 `@elecon/sdk` 显式 `defineAdapter` / `defineVariants` 声明（零手写 `manifest.json`），并通过 `@elecon/cli` 校验与打包：

- `xidian/`：西安电子科技大学本/研官方基础包（`school-xidian-undergraduate`、`school-xidian-postgraduate`，MPL-2.0）
- `fudan/`：复旦大学本科生院公开通知（`school-fudan`）
- `xjt/`：西安交通大学教务处公开通知（`school-xjtu`，列表 + 详情）
- `thu/`：清华大学 THU Info 公开公告（`school-thu`，列表 + 详情）
- `helloworld/`：离线合成示例包（`example-hello`，仅作开发示例，不进入官方学校目录）
