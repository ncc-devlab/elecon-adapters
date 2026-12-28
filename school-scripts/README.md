# school-scripts/ — 社区适配器源码目录

所有包均基于 `@elecon/sdk` 显式 `defineAdapter` / `defineVariants` 声明（零手写 `manifest.json`），并通过 `@elecon/cli` 校验与打包：

- `xidian-chaoxing/`：西电学习通（学在西电）本/研增强包（MPL-2.0）
- `xidian-community/`：西电社区包（TLSNotary pIDS + `xidian.one` 评教，MPL-2.0）
- `xidian-vpn/`：西电纯 JS aTrust VPN 隧道包（薄配置壳，核心协议直接依赖通用社区库 `elecon-vpns/atrust/elecon`，MPL-2.0 / MIT）
- `fudan/`：复旦大学本科生院公开通知（社区包）
- `xjt/`：西安交通大学教务处公开通知（社区包）
- `thu/`：清华大学 THU Info 公开公告（社区包）
- `helloworld/`：离线合成示例包
