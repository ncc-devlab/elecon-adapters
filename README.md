# elecon-adapters（官方开源学校适配器仓）

本仓库托管 Elecon **官方维护并开源接收外部 PR 修复**的学校适配器包（`elecon-script/1`，`sdkVersion = 1`，`schemaVersion = "1.0"`），通过 npm 消费 `@elecon/sdk` 与 `@elecon/cli` 完成静态校验、离线单测与打包签发。

> **边界说明**：本仓库仅收录合规、公开可读的官方学校适配器包；涉及商业 VPN 协议、第三方网课增强或独立社区 UGC 服务的非官方扩展包不在此仓库托管，亦不进入 `elecon.app` 官方索引。

## 仓内包一览

| 路径 | Package ID | 说明 |
|---|---|---|
| `school-scripts/xidian/` | `school-xidian-undergraduate` / `school-xidian-postgraduate` | 西安电子科技大学本/研官方基础包（教务、课表、成绩、考试、空教室、通知、一卡通、图书馆、水电空调、黄页、教师检索；MPL-2.0） |
| [`school-scripts/fudan/`](school-scripts/fudan/) | `school-fudan` / `school-fudan-postgraduate` | 复旦大学本研公开通知与成绩，本科学期、校历、课表和考试 |
| [`school-scripts/xjt/`](school-scripts/xjt/) | `school-xjtu` / `school-xjtu-postgraduate` | 西安交通大学本研公开通知、学期、课表和成绩，本科校历与考试 |
| [`school-scripts/thu/`](school-scripts/thu/) | `school-thu` / `school-thu-postgraduate` | 清华大学本研学期、校历、课表、成绩和 THU Info 公开公告 |
| `school-scripts/helloworld/` | `example-hello` | 离线合成示例包（不进入官方目录） |

### 复旦、西交和清华的教务接入范围

以下是源码声明的能力。教务部分使用参考项目和合成数据开发，尚未用校方账号实测。选择对应学段安装，各学段的 `schoolId` 独立。六个包均支持免登录的通知列表和详情。

| 学校与学段 | 学期 | 校历 | 课表 | 成绩 | 考试 |
|---|---|---|---|---|---|
| 复旦本科 | 有 | 有 | 周课表 | 全部或指定学期 | 有 |
| 复旦研究生 | — | — | 仅离线解析 | 全部 | — |
| 西交本科 | 有 | 有 | 周课表 | 按学期 | 有 |
| 西交研究生 | 有 | — | 指定周次，或配置学期与开学日 | 全部 | — |
| 清华本科 | 有 | 有 | 主课表、可选二级课表、夏季选课课表 | 按学期 | — |
| 清华研究生 | 有 | 有 | 主课表、夏季选课课表 | 按学期 | — |

查询个人数据时，在校方网页完成授权并点击“已完成登录”。[共用的账号模块](school-scripts/_shared/academic.js)只向该业务站点发起核验和读取请求，后台查询不会打开登录页。复旦本科的教务与成绩需分别授权。各校的入口、设置和限制见上表对应的项目文档。

运行 `npm test -- _shared fudan xjt thu` 可执行三校离线用例，`npm run summary` 可核对各包权限和网络范围。

## 模拟靶场与 3 套参考案例（`examples/`）

配合公开合成靶场 [`https://sandbox.elecon.app`](https://sandbox.elecon.app)（`example1/2/3.sandbox.elecon.app`），[examples/README.md](./examples/README.md) 提供 3 套覆盖公开 HTML 容错、CAS SSO + AES-CBC + 双会话 DAG + 极端教务、网页交互认证 + 设置项 + 写操作幂等性 + 零出网本地页的可运行范本，支持 `npx elecon preview ./examples/<case> --live` 本机免真机预览。

## 常用命令

```bash
npm ci
npm run check          # 静态校验全部官方包与参考案例 + 运行全量离线单元测试
npm run summary        # 生成 Manifest 与权限面审查表

# 免真机一键在浏览器预览参考案例
npx elecon preview ./examples/01-portal-notices --live
npx elecon preview ./examples/02-cas-academic --live
npx elecon preview ./examples/03-interactive-write --live

# 升级 @elecon/sdk 与 @elecon/cli（全门禁与升级自检）
npm install -D @elecon/sdk@latest @elecon/cli@latest
npx elecon doctor school-scripts --since <旧版本>
npx elecon verify school-scripts --json

# 使用通用签名脚本构建官方签名包（外部 PR CI 不持有私钥；密钥不存在时 fail-closed）
npm run sign -- --target xidian --key <path/to/official-packages.pem>
npm run sign -- --target all --key <path/to/official-packages.pem>
# 同步西电随行预置包到客户端目录：
npm run sign -- --target xidian --key <path/to/official-packages.pem> --sync-client <path/to/elecon/client/assets/school-scripts>
```

AI Agent 协作规则见 [AGENTS.md](./AGENTS.md) 与 `.agents/skills/`，人类贡献者最短路径见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 开源协议与品牌说明

- 本仓库默认以 **MIT License**（见根目录 [LICENSE](./LICENSE)）开源，覆盖仓库工具脚本、`examples/` 参考案例、`.agents/skills/` 以及未单独声明子目录协议的学校适配器（如 `fudan`、`thu`、`xjt`、`helloworld` 及后续新增官方适配器）。
- **单包协议例外**：`school-scripts/xidian/` 保留既有 **MPL-2.0** 协议与上游致谢声明（详见 [school-scripts/xidian/LICENSE](./school-scripts/xidian/LICENSE) 与 [DISTRIBUTION.md](./school-scripts/xidian/DISTRIBUTION.md)）。
- **品牌保留**：`Elecon` 名称、Logo 及 `elecon.app` 官方标识不在代码开源许可授权范围内。
