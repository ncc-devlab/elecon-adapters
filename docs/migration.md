# 迁移到受信学校源码包

本次迁移依据核心仓的现行架构、ADR-118、ADR-130、ADR-133，以及 `docs/planning/implementation.md` 的“2026-11-21 · elecon-adapters 公开仓迁移提案”。仓库继续承担社区贡献入口；SDK、业务契约、HTML 标准库和作者 CLI 从核心单向镜像。正式学校验证、宿主安装验收和发布者签发分别进行，不由离线测试结果代替。

## 固定基线与工作区

| 内容 | 版本或位置 |
|---|---|
| 公开仓迁移前提交 | `e0ccfb358b5fa851778c1d2a32bb9fe1a09d7cdb` |
| 旧镜像记录 | `d8370926f235e8130e8a4123b0c8ed8d94951c4f-dirty`，仅作为历史来源 |
| 当前核心提交 | `f25b5074d9d4948178d914ed10f2246c6553f9d3` |
| 本机旧版保留分支 | `archive/pre-source-packages-20261125` |
| 迁移分支 | `refactor/source-packages` |
| 实施工作树 | `../elecon-adapters-refactor` |

原 `elecon-adapters` 工作区中的五个未提交西电文件保留原样；本机忽略的 `adapters_tests/`、`TODOList.md` 与旧 `dist/` 也不参与迁移提交。保留分支记录的是已提交基线，不包含五个未提交文件。核心仓只读，没有改动其实现、发布包、工作流、密钥或安装状态。

旧文件可从上述提交或保留分支查看，例如：

```bash
git show e0ccfb358b5fa851778c1d2a32bb9fe1a09d7cdb:adapters/school-xidian/index.js
```

分支是本机引用；向远端交接时应保留完整提交历史，并由维护者决定是否一并推送归档引用。迁移不删除旧提交或改写历史。

## 运行与发布边界

旧 V1 `manifestVersion`、`adapterId`、`requestGraph`、`ssoMint`、`masker.json`、Broker、bundle/catalog 与其 validator 不再是当前贡献接口。当前包使用 `manifest.id`、`manifest.version`、`schoolId`、`sdkVersion`、网络来源和能力声明；普通 ES 模块编译成单个 ESM，再由镜像工具生成 `elecon-script/4`。当前格式支持 SDK28、SDK29，字段以本次镜像中的 schema 和 SDK 为准。

受信脚本可以通过宿主处理当前学校身份的凭据、HTTP 和可见浏览器。学校流程留在脚本，宿主维护用户批准的 digest、身份、网络与取消边界。不能把旧“纯解析脚本不得访问凭据”检查迁移为当前脚本的通用规则，也不能让 Node 专有模块或未处理的本地 import 混入交付入口。

离线检查只使用合成数据；测试签名在临时目录生成独立 Ed25519 密钥并清理。Git 提交不签名的许可与应用源码包的签名是两个独立事项，不能据此生成可跳过宿主验签的安装包。正式发布沿用发布者固定公钥，记录版本、完整公钥、指纹、内容 digest、来源与许可证；用户仍需导入并批准具体版本。

旧学校身份和凭据不自动映射到新包。不得因为旧目录叫 `school-xidian`，就把它的凭据搬入本科或研究生的新学校身份。

## 学校内容去向

| 迁移前内容 | 本次处理 |
|---|---|
| `school-helloworld` | 用当前受信源码示例替代 V1 parser 入口。示例只证明作者流程和合成输出。 |
| `school-fudan` | 按当前 manifest、能力实现和离线测试列出支持范围；旧覆盖清单中的研究项不视为已支持。 |
| `school-thu` | 私有登录流程、课程和校园卡等须具备当前凭据语义及合成回归才可恢复声明，不能仅改 manifest 字段后沿用旧能力表。 |
| `school-xjt` | 公开通知及挑战流程按当前源码实现与合成测试核对；端点和挑战策略的真实有效性另行验证。 |
| `school-xidian` | 活跃维护位置为核心 `school-scripts/xidian/`；公开仓不复制签发该身份。旧包留在 Git 历史。 |
| 学习通增强包 | 活跃维护位置为核心 `school-scripts/xidian-chaoxing/`；公开仓不复制签发该身份。 |

当前学校支持范围以各包 README、manifest 与测试为准。版本固定的核心维护包如下；此表记录来源，不代表此仓库可使用其发布私钥，也不是远端下载服务。

| 核心 manifest | 包 ID | 学校 ID | SDK | 基线版本 |
|---|---|---|---|---|
| `school-scripts/xidian/manifest.json` | `school-xidian-undergraduate` | `xidian_undergraduate` | 28 | 0.44.12 |
| `school-scripts/xidian/postgraduate.manifest.json` | `school-xidian-postgraduate` | `xidian_postgraduate` | 28 | 0.44.12 |
| `school-scripts/xidian-chaoxing/manifest.json` | `enhancement-xidian-undergraduate-chaoxing` | `xidian_undergraduate` | 29 | 0.21.1 |
| `school-scripts/xidian-chaoxing/postgraduate.manifest.json` | `enhancement-xidian-postgraduate-chaoxing` | `xidian_postgraduate` | 29 | 0.21.1 |

获取这些包应沿用核心维护者的交付渠道，并按核心 `docs/wiki/package-signing.md` 核对公钥及基础包依赖。核心检出路径不作为公开仓的运行依赖。

## 五个西电未提交文件的核对

以下只读核对于 2026-11-25 完成，没有把这些未提交内容移入迁移提交。

| 原工作区文件 | 本地变化 | 核心现状与去向 |
|---|---|---|
| `adapters/school-xidian/index.js` | 通知优先读完整 `title`；回落时排除日期块；从 JSP 的 `wbnewsid` 提取 ID | 核心 `school-scripts/xidian/src/notices.js` 已有等价逻辑，且额外过滤 script/style 文本。保留本地改动，不在公开仓重复维护西电脚本。 |
| `adapters/school-xidian/fixtures/notice.list.json` | 加入日期块位于链接内、缺 title、JSP 新闻 ID 的合成条目 | 核心 `tests/notices.test.mjs` 覆盖相同场景。额外将本地六条 fixture 输入核心解析器：六条结果的 `id/title/url/publishedAt/category` 全部相同；`source` 从“教务处”变为“西电教务处”，核心另返回 `sourceSystem: xidian-jwc`。这是有明确差异的等价场景核对，不是全输出逐字节相同。 |
| `adapters/school-xidian/manifest.json` | 旧版本升为 0.5.5；增加 xxcapp 与成功 URL；固定 CAS service；缩小 IDS cookie scope | 核心当前网络表包含 xxcapp；`src/browser_login.js` 和 `src/campus.js` 从官方 OAuth 入口发起，跟随受限跳转，从最终页 hidden openid 取令牌；不使用旧 SSO mint 固定配方。旧 0.5.5 不是当前本科/研究生包版本，不自动迁移身份或 cookie。 |
| `adapters/school-xidian/README.md` | 明确 card-session 对应 v8scan openid query credential | 核心 `src/campus.js` 已将 openid 作为当前学校会话数据处理，并在查询 URL/请求体中使用；现行受信源码不沿用 Broker 的不透明 query credential 模型。保留旧说明作为历史。 |
| `adapters/school-xidian/COVERAGE.md` | 记录 CAS service、OAuth 连续跳转和 openid 获取经验，同时夹杂 cookie 型建模表述 | 文档内“cookie 型”与后续“openid query”互相矛盾，不整体迁入新指南。核心已有 hidden openid 与超过八跳的合成回归，采用官方 OAuth 入口；旧观察只作为待维护者复核的历史证据。 |

核对时核心 `node --test school-scripts/xidian/tests/notices.test.mjs` 的 7 个合成用例通过；构建在内存执行，未写入核心目录。校园卡部分为源码及现有测试的只读核对，没有访问学校系统、使用真实凭据或进行设备操作。自动核对不替代原改动作者的确认。

## 来源与许可

迁移前公开仓的已跟踪文件中没有根 LICENSE，也未发现学校目录的 LICENSE/NOTICE/COPYING。不能从核心仓的 MIT 推断旧公开仓内容也被授予 MIT；不能把“来源可追溯”写成“已经获准重新分发”。本次新增说明应区分既有代码、重新实现、第三方协议参考和镜像资产，并保持已有版权文字。

复旦历史说明提到 DanXi selector，核心的复旦研究说明记录其请求结构来源为 DanXi；这不能单独证明当前 JS 的复制关系或许可证。学校包的正式分发需要维护者核实对应来源和权利。西电核心源码明确使用 MPL-2.0，并另含睿思 BSD-3-Clause 来源说明；它们不因公开仓改造而变成 MIT。此处记录仓内证据，不替权利人补授许可。

## 验收与交接

仓内技术验收应从不依赖核心检出、共享 `node_modules` 或发布私钥的干净快照运行：

1. `npm ci` 使用已提交锁文件；旧 broker-primitives file dependency 和 V1 校验器入口全部退出。
2. `npm run check` 发现当前包，验证 manifest/SDK/重复身份，构建单 ESM，扫描源码和 fixture，并执行合成测试；空包集、错误声明或不可解析入口明确失败。
3. 临时密钥签发后 `inspect` 验证 `/4` 清单和逐文件内容，篡改载荷必须失败；随包资产按原文字节进入签名。
4. 学校用例覆盖已声明能力的正常输出、失败语义与必要的输入约束；结果符合对应 schema，测试不连接学校。
5. 核对镜像固定提交、生成文件和依赖，构建结果不泄漏本机绝对路径、秘密或未声明的运行依赖。

当前宿主导入/批准示例、真实学校行为、设备兼容、人工安全审阅和正式签发是独立验收。本轮的本地重构和测试不代表这些事项已经完成。若未来加入包依赖，应同时验证同校、固定公钥和版本范围匹配及不匹配两条路径，不能只证明依赖 JSON 通过 schema。

### 本次已完成的本地验证

2026-11-25，在 Node.js 24.19.0、npm 11.17.0 下，将迁移文件复制到独立临时目录，不带 Git 元数据、核心检出、node_modules 或密钥，重新执行 `npm ci`、`npm run check`、`npm run build`。三包构建及 **39 项回归全部通过**，作者数据扫描为 0 errors / 0 warnings，依赖审计为 0 vulnerabilities。另核验核心公开 `/4` 跨语言签名向量，并按贡献指南为 hello 使用临时新密钥签发与 inspect。

独立审查发现并修复了资产映射中合法 `__proto__` 路径被普通对象吞掉的问题；回归确认它与 `constructor` 经构建、重读、签发和验签完整保留。检查没有在工作树生成持久私钥。CI 已配置 Node 20/22/24；本地实际运行版本为 24，远端 CI 尚未触发。

上述结果证明独立作者工具链与合成业务路径，不证明真实学校、客户端设备导入、人工签收或发布完成。

**远端合并前置：核心镜像工作流尚未改造。** 此次只读检查确认核心 `.github/workflows/mirror-adapters.yml` 仍在更新 vendor 后直接提交并 `git push`，没有在公开仓候选 PR 上运行整套新检查。用户限定核心只读，因此本轮没有更改或暂停这个工作流，也没有调整远端仓库设置。正式切换前由维护者将它改为候选分支/PR，或暂缓自动推送；后续镜像应在同一候选变更内更新 pin、依赖锁文件并完成干净验收。这是远端交接约束，不阻止本地独立工作树的实现与验证。

如需回退，整体回退迁移提交中的 vendor、工具、包、锁文件、CI 和指南，使用保留历史定位旧状态。回退仓库文件不会撤销宿主已记录的公钥绑定、最高版本或用户批准，也不恢复已退役 V1 的客户端执行能力。
