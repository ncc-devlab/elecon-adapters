# Adapter 打包与发布链路

本文件整理自 `elecon-trusted-scripts@33bcdc4a:docs/reference/adapter_bundle_primer.md`、`adapter_release.md`、`signing_ceremony.md`。**bundle 格式与信任模型部分**在本仓 `main@e0ccfb3` 的 `elecon-bundle/3` 流程下仍然准确；**adapter bundle 的签发与分发执行部分**已失去核心工具链，因此先说明适用范围。

## 1. 当前可执行范围

| 环节 | 状态 |
|---|---|
| 作者侧 `npm run check`、`npm run bundle`、`npm run catalog` | ✅ 本仓可执行（`check` = validate + compile） |
| `elecon-bundle/3` 信封、digest v2、blob 寻址 | ✅ 与 `scripts/build-bundle.mjs` 一致 |
| 客户端验签顺序 | ✅ 格式规则仍适用 |
| 离线 Ed25519 签发 adapter bundle | ⚠️ **核心已无 `tools/src/signer`（仅保留 `elecon-script` 包的 `tools/src/script/sign.ts`）** |
| `client/assets/bootstrap`、`release/revocation.json` | ⚠️ **当前核心已移除** |
| 端点 D 上传与 `bootstrap:sync` / `dist:export` | ⚠️ 需维护者先恢复工具链 |

结论：**打包格式可照做，签名与分发步骤不能照抄旧 runbook**。当前核心 `elecon@ae035229` 的 `tools/src/` 只有 `codegen`、`scanner`、`schema`、`script`，没有 adapter bundle 专用的 `tools/src/signer`；也没有 `client/assets/bootstrap` 与 `release/`。`tools/src/script/sign.ts` 签的是 `elecon-script/1` 的 `.eleconpkg`，与 adapter 的 `elecon-bundle/3` 信封不是同一产物。本仓不保存私钥，也不应自行发明签名流程。

## 2. 交付物形态

作者交的是一个目录：

```text
adapters/school-<id>/
├── manifest.json      # 身份、能力、出网白名单、requestGraph、凭证 ref
├── index.js           # QuickJS 入口（末端纯解析或声明的 imperative）
├── masker.json        # official 包必需；rules 可为空，但文件不能缺
├── assets/…           # 可选运行时资产
├── fixtures/…         # 测试夹具，不进交付包
└── README.md          # 说明，不进交付包
```

交付给用户的是 **signed bundle**：被签名的 envelope + 按 SHA-256 寻址的文件字节表 + 分离式签名。

```jsonc
// envelope：被签名的对象
{
  "bundleFormat": "elecon-bundle/3",
  "adapterId": "school-yourschool",
  "adapterVersion": "0.1.0",
  "files": [
    { "path": "index.js",      "size": 4211, "sha256": "9f2c…" },
    { "path": "manifest.json", "size":  812, "sha256": "3ab0…" },
    { "path": "masker.json",   "size":  147, "sha256": "c751…" }
  ]
}
```

```jsonc
// 传输封套：gzip 仅压缩，不在签名范围内
gzip(JSON({
  "envelopeB64": "<envelope 字节的 base64>",
  "signature":   { "adapterId": "…", "adapterVersion": "…", "tier": "official",
                   "digest": "…", "signature": "…", "keyId": "…", "algorithm": "ed25519" },
  "blobs":       { "<sha256>": "<文件字节 base64>" }
}))
```

`digest = SHA-256(envelope 字节)`。catalog 只列 digest 与能力，**不写 URL**；客户端用自持 base URL 拼 `bundles/<digest>.json.gz`。换域名或镜像不需要重签。

### 为什么文件按哈希存

「路径 → 内容」的对应关系只由被签名的 envelope 决定。传输层即使替换 blob 键也无法改变被执行的入口。v1 之所以被 v2 取代，是因为旧 digest 不覆盖路径，保序重命名可在 digest 不变时换掉入口。

## 3. 本仓 `npm run bundle` 的签发侧闸门

`scripts/build-bundle.mjs` 在本地执行以下检查，任一失败即拒签：

- **全量文件承诺**：目录内每个文件要么进 envelope，要么在 `BUNDLE_EXCLUDE` 显式排除名单（`*.md`、`fixtures/` 等）。
- **路径卫生**：拒绝绝对路径、`..`、反斜杠、空路径、重复路径。
- **字符集**：路径段限 `[A-Za-z0-9._-]`。不是风格偏好：Dart 加载器无内建 Unicode NFC，放宽会让两端卫生闸门对同一 bundle 给出不同判定。
- **NFC + LF**：不符合即拒签，不静默改写。
- **blob 集合精确相等**：多一个、少一个都拒；逐文件回验长度与哈希。

产物：

| 文件 | 含义 |
|---|---|
| `<stem>.envelope.json` | 被签的字节本身；`sha256sum` 即 digest |
| `<stem>.unsigned.json.gz` | `{ envelopeB64, blobs }`，缺 `signature` |
| `<stem>.sha256` | `digest = SHA-256(envelopeBytes)` |

`.envelope.json` 不是可加载产物。A 域只输出这一份，避免“好看的一份”和“被签的一份”并存造成所见非所签。

## 4. 角色与信任边界

```text
贡献者 ──PR──▶ CI 门 1 ──▶ 审查沙箱 门 2 ──▶ 离线签名者 ──▶ 分发 / 客户端
无私钥         无签名能力      仅测试账号        硬件令牌        只信预埋公钥
                              无生产密钥        不接网络
```

- **贡献者**：能改 manifest、写代码、跑本地校验、算 digest；拿不到私钥、用户凭据值或任意出网能力。
- **CI**：schema、编译、import 白名单、PII/凭证扫描、digest 预检；不签名。
- **审查沙箱**：用测试账号实际运行；adapter 仍看不到凭证值。
- **签名者**：离线机上重算 digest，与 A 域逐字比对，再用 YubiKey（PIN + 物理触碰）签 `{adapterId, adapterVersion, tier, digest}`。这是防“所见非所签”的唯一防线。
- **分发/客户端**：CDN 只搬字节，零凭证、无状态；信任根是编译进 App 的公钥。

签名只说明“这些字节经官方审查并批准”，**不保证代码无 bug，也不授予额外权限**。

## 5. 客户端验签顺序（fail-closed）

1. 大小上限 → 有界解压（防压缩炸弹）。
2. 只解析最外层传输封套。
3. 取出 envelope 字节。
4. 算法必须 `ed25519`；`keyId` 必须命中编译进 App 的 active 公钥。
5. 重算 `SHA-256(envelope 字节)`，比对签名声明的 digest。
6. Ed25519 验签（此时尚未解析 envelope 内容）。
7. 解析 envelope；`bundleFormat` 必须严格相等。
8. 路径卫生：重复、绝对、`..`、反斜杠、空路径一律拒。
9. blob 表与清单一一对应。
10. 逐文件长度与哈希。
11. 身份三方一致：签名 ↔ envelope ↔ `manifest.json`。
12. `stdlibMin` → 吊销清单 → 交给 QuickJS。

任一步失败即拒绝加载，不降级、不放行。

## 6. 操作命令

```bash
npm install
npm run check              # validate + compile
npm run bundle -- --adapter=school-xidian
npm run catalog            # 手动生成本地 unsigned 索引（不进入 CI）
npm run catalog:check      # 手动校验已有 dist/catalog.json
```

历史签名 runbook 的命令（**当前不可直接执行**，仅记录格式）：

```bash
# 旧：核心 tools 重算 digest 并与 A 域比对
npx tsx tools/src/signer/index.ts digest --adapter=../../elecon-adapters/adapters/school-xidian

# 旧：一次签 bundle / catalog / revocation 并写出 dist
npm run release:package -- --adapters=... --out=... --revocation=... \
  --sequence=<线上 sequence + 1> --key-id=elecon-official-ncc-1 \
  --pkcs11-module=/usr/lib/libykcs11.so --serial=... --pinentry-command=/usr/bin/pinentry-qt

# 旧：从入库 bootstrap 导出上传树
npm run dist:export
```

当前核心已无这些 adapter bundle 签名/导出入口（`elecon-script` 包签名另由 `tools/src/script/sign.ts` 提供）。恢复前，应先在核心仓重新确立 adapter 签名工具、bootstrap 基线与吊销流程，再更新本节。

## 7. 历史端点 D（需重新核对）

`adapter_release.md`（2026-09）记录：

```text
https://elecon.xidian.one/adapters/
├── catalog.json.gz
├── revocation.json
└── bundles/<digest>.json.gz
```

缓存建议：`bundles/*` 用 `public, max-age=31536000, immutable`；`catalog.json.gz` / `revocation.json` 用短缓存。`catalog.json.gz` 的 gzip 只在传输层，CDN 用 `Content-Type: application/gzip`，不要再设 `Content-Encoding: gzip`。

该端点、缓存策略与 `kDistributionBaseUrl` 均可能已变化；使用前核对当前客户端常量与运维配置。

## 8. 常见误用

- ❌ 认为 `manifest.trustTier: "official"` 就等于 official；档位来自签名验证。
- ❌ 认为 catalog 里的版本/能力是权威；权威值在签名覆盖的 `manifest.json`。
- ❌ 改一个字节不重签；digest 必变，旧签名失效。
- ❌ 把 `fixtures/` 当交付内容；它不进包，且必须脱敏。
- ❌ 认为 DEV 能看凭证值；DEV 只允许加载未签名内容，凭证仍留核心。
- ❌ 只传一个 adapter 目录就发布全量 catalog；catalog 会被缩成单条。应把多个 official 目录放在同一根下一次出全量。
- ❌ 上传源码、未签 `release/revocation.json`、私钥或 ceremony 材料。
