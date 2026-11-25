# 贡献学校源码包

社区包使用 `elecon-script/4`；以镜像内的 [包 schema](vendor/contract/script-package.schema.json)、[SDK 类型](vendor/contract/script-sdk/types.d.ts) 和 [能力注册表](vendor/contract/capability/registry.json) 为接口依据。当前支持 SDK28/29。开发中的提案不能作为已实现 API 使用。

## 创建与检查

从 `adapters/school-helloworld` 复制一个无网络示例，或参考 `vendor/adapters/_template/trusted/` 中的 HTTP、浏览器、资产等模板。每个活动包目录包含：

```text
adapters/school-example/
  manifest.json       包身份、版本、学校、SDK、网络和能力
  index.js            导出 capabilities 的 ES 模块入口
  src/                可选的内部模块
  asset-map.json      可选的逻辑路径 → 本地文件映射
  fixtures/           合成或脱敏输入
  tests/*.test.mjs    离线业务测试
  README.md           来源、能力范围、限制、验证情况
  LICENSE             经权利人确认的许可证（历史候选另行说明缺口）
```

设置自己的 `id`、`schoolId`、`name` 和版本。用准确的 capability `schemaVersion` 声明实际支持范围。不要把旧 `adapterId`、`trustTier`、`requestGraph`、凭据配方或 `masker.json` 填进新清单；目录名不决定包身份。

```bash
npm ci
npm run check
npm run build -- --adapter=school-example
```

`npm run validate` 只校验和编译，不执行学校模块；`npm test` 执行明确编写的合成测试。使用 `scripts/test-support.mjs` 中的模块加载与 schema 断言帮助函数，模拟 HTTP、凭据和浏览器端口，验证正常输出、协议变化和错误传播。测试不能访问真实学校、账号或设备。普通 HTTP、学校登录和当前授权身份的凭据属于受信脚本可用 API；不要沿用 V1 的纯解析禁令。宿主仍限制声明的网络、身份、资源与取消。

只把宿主支持的模块交给运行时。内部模块在构建时合并，`elecon:html` 留给宿主；Node 内置模块与未解析的第三方依赖不能进入源码包。`check` 不生成持久私钥，签名回归只使用临时测试密钥。

## 只读资产

`asset-map.json` 使用核心工具原生格式，例如：

```json
{"assets/labels.json":"data/labels.json"}
```

文件必须位于包目录内。构建交接物包含重写后的映射与资产，签发时将 `--assets` 指向构建目录的映射。程序通过 `elecon.assets` 读取签名表中的逻辑路径；修改资产也是包更新。随附资源的许可证应一并映射。体积和路径约束由核心原生打包器执行。

## 签发与交接

先构建，审核 `dist/<目录>/manifest.json`、单个 ESM 和资产，再使用自己的固定发布密钥。下面以合成示例为例，所有命令在本仓根执行：

```bash
npm run build -- --adapter=school-helloworld
npm run scripts:sign -- sign \
  --manifest dist/school-helloworld/manifest.json \
  --source dist/school-helloworld/index.js \
  --root dist/school-helloworld \
  --key .elecon/keys/hello.pem \
  --out dist/hello-1.0.0.eleconpkg
npm run scripts:sign -- inspect --package dist/hello-1.0.0.eleconpkg
```

有资产时添加 `--assets dist/<目录>/asset-map.json`。CLI 直接使用镜像的签发实现；`--help` 展示 `keygen`、`prepare`、`assemble` 和 `inspect`。已有单 ESM 的作者也可使用 `scripts:package`，参数与镜像工具一致；常规社区项目应先走本仓构建。

`sign` 在指定密钥不存在时创建 Ed25519 PEM 文件，权限 0600；它是未加密私钥，后续更新必须保留同一发布者身份。`.elecon/`、PEM、密钥和构建包均被 Git 忽略。工具拒绝覆盖已有输出；重新构建时更换输出名或只删除旧产物。**不提交发布私钥，不使用 CI 密钥作为正式发布者。**

交接记录应包含包 ID、学校、版本、SDK、内容 digest、公钥指纹、源码来源、许可证及已完成/未完成的验收。`inspect` 验证签名、文件和清单，不能验证学校业务正确性。宿主导入后仍需用户检查并批准当前 digest；安装还固定学校、公钥和最高版本。

SDK26 起的依赖按同校包 ID、公钥和版本范围声明。存在依赖的包须在真实宿主验证满足/不满足的安装路径；本仓当前三个包没有依赖，不伪造依赖宿主验收。

## 数据、来源与评审

提交合成或完整脱敏的夹具。禁止真实学生信息、票据、Cookie、设备标识、原始私密抓包；扫描器是辅助检查，人工仍需审阅来源与脱敏质量。公开仓不接收本机忽略的研究材料。

为改动的行为增加有意义的正常/失败回归，不仅断言实现细节。新学校先交付有证据的最小能力，再逐项扩大范围。来源和许可不清的历史代码只能标为候选，不能自行补一个许可证当作已获授权。

修改 `vendor/` 必须来自固定干净核心提交的整组镜像，同时检查依赖和锁文件。不要手改 SDK、schema 或签名实现。核心内置西电四包继续由原维护位置签发，同一 ID 不在两个仓库分别发布。
