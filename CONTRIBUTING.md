# 贡献学校源码包

本仓只接受 `elecon-script/1` 源码包。开始前先阅读 [README.md](./README.md)、[AGENTS.md](./AGENTS.md) 与 `school-scripts/_template/` 下与你的场景对应的模板。

## 1. 新增或修改包

一个包至少包含：

```text
school-scripts/<name>/
  manifest.json
  src/index.js
  README.md
  tests/*.test.mjs
```

- `sdkVersion` 固定为 `1`；能力 `schemaVersion` 固定为 `"1.0"`。
- `id`、`schoolId` 一经发布不得更改；升级只递增三段版本号。
- 网络范围必须精确到 `https://host[:port]`，不得使用通配符或任意域名。
- 源码是普通 ES 模块，导出与 manifest `capabilities[].id` 同名的 `capabilities` 入口。
- 只使用宿主提供的 `fetch` / `Request` / `Response` / `Headers` / `URL`、全局 `elecon` 与 `elecon:html`；不要依赖 Node 原生模块或完整 DOM。

## 2. 测试

- 测试只使用合成 HTML/JSON，不得提交真实学生信息、Cookie、学号、手机号或抓包原文。
- 覆盖正常列表、空列表、页面结构变化、HTTP/重定向失败、参数非法与重复/越权链接。
- 运行：

```bash
npm run check
npm run test:xidian        # 修改西电基础包时
npm run test:chaoxing      # 修改学习通增强包时
```

## 3. 打包与版本

```bash
# 西电
npm run package:xidian
npm run package:xidian-chaoxing

# 社区单包
npm run scripts:package -w tools -- \
  --manifest school-scripts/<name>/manifest.json \
  --source school-scripts/<name>/src/index.js \
  --out dist/<id>.eleconpkg
```

- 发布密钥不得提交；CI 只做静态校验与测试，不签名。
- 同一 `id + schoolId + version` 的包内容必须完全稳定；任何字节变化都要先递增版本。
- 发布前由维护者核对清单、能力、网络范围、许可证与 `digest`。

## 4. 核心镜像

`contract/`、`tools/`、`school-scripts/_template/`、`school-scripts/test-support/` 与测试用 `client/assets/stdlib/html.bundle.js` 来自核心仓的固定快照，不接受直接修改。

- 同步必须指定核心提交，且只读取该提交：`npm run sync:sdk -- --core ~/projects/elecon --commit <sha>`
- 同步结果与来源记录在 `SDK_REVISION.json`
- CI 运行 `npm run check:sdk-revision`；手动修改镜像路径会直接失败
- `contract/` / `tools/` 的变更先进入核心，再由维护者发起同步 PR
