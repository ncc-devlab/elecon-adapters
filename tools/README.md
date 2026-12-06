# tools/ — 当前源码作者与契约工具

| 目录 | 用途 |
|---|---|
| `src/script/` | 源码打包、学校包构建、Ed25519 签名与合成 smoke |
| `src/schema/` | 领域 schema 精确版本验证，供当前源码测试复用 |
| `src/codegen/` | 领域及 SDK 生成物，输入为 contract 单一源 |
| `src/scanner/` | 入库合成/脱敏数据扫描 |

在仓库根执行：

```bash
npm ci
npm run typecheck
npm run scripts:check-sdk -w tools
npm run smoke:all
npm run codegen -w tools
npm run scan -w tools
npm run scripts:package -w tools -- --manifest adapters/_template/trusted/http/manifest.json --source adapters/_template/trusted/http/index.js --out /tmp/example.eleconpkg
npm run scripts:sign -w tools -- --help
```

需要携带模型或字典时，使用 `--assets` 指向映射文件。命令行里的文件参数相对于调用目录；映射内的源文件相对于 `--root` 指定的项目根。签发和准备时默认根为 manifest 所在目录，外部签回时可显式复用同一根。完整例子见[离线资产模板](../adapters/_template/trusted/offline-assets/)。

作者用法见[快速开始](../docs/wiki/quick-start.md)和[源码签名](../docs/wiki/package-signing.md)。签名绑定发布身份，安装/更新仍须批准具体 digest；签名本身不授予执行和凭据权限。

[ADR-118](../docs/adr/adr_118_source_only_host_ownership.md) 删除 V1 validator、bundle/catalog/revocation 签发、PKCS#11 旧包装、release gate/bootstrap 转换和发行台账工具。当前源码软件签名与外部签名器接口保留。历史发行事实见[档案](../docs/archived/2026-11-17/README.md)，不再运行旧发布命令。
