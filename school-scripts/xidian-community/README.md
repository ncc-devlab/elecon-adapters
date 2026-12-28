# 西电社区包（`xidian-community`）

包含本科 `enhancement-xidian-undergraduate-community` 与研究生 `enhancement-xidian-postgraduate-community`，分别绑定 `schoolId = xidian_undergraduate` / `xidian_postgraduate`。当前基线统一为 `elecon-script/1`、`sdkVersion = 1`、能力契约 `schemaVersion = 1.0`。

本包为独立签名、按需导入的社区扩展包（不内置于客户端应用资产），通过 manifest `dependencies` 锁定对应学段西电官方基础包的发布者公钥与版本区间 `[1.0.0, 2.0.0)`，与学校官方服务解耦。

## 能力与权限边界

- **pIDS 匿名在读身份账号（`account: "pids"`, `session: "ticket"`）**：
  - 将西电社区匿名认证（`https://pids.xidian.one` + `wss://pids.xidian.one`）建模为标准 Elecon 账号能力；
  - 状态查询（`operation: "status"`）仅在本地校验 `xidian.pids/ticket` 绑定关系与有效期，**不发起 TLSNotary 证明**；
  - 仅在用户主动触发前台验证（`operation: "login"`）时，基于已登录的 `school-xidian-<role>` `school/ids` 会话经 TLSNotary Proxy 证明 `ehall.xidian.edu.cn/jsonp/userInfo.json`（本地脱敏 `Cookie` 请求头），换取绑定于宿主 P-256 持有者密钥（`xidian.pids/holder`）的 90 天 ES256 票据（`xidian.pids/ticket`）；
  - 其它同校扩展包可通过依赖本包的 `pids/ticket` 会话节点直接判断认证状态或复用标准账号模型，根账号退出或切换时宿主会话图自动级联撤销。
- **教师评价（`faculty.reviews` / `faculty.review.submit`）**：
  - 与官方基础包的教师查询（`faculty.search`）在契约层解耦；安装并启用本包后，教师详情页自动呈现公开评价列表与提交表单；
  - 公开评价读取零登录、零校园 Cookie；评价提交消费已验证的 `pids/ticket` 并经 Holder-of-Key 挑战签名获取评教社区会话，遵循显式前台触发与幂等键防重放。
- **导入披露**：包 manifest 自动声明 `tlsNotary: true`、WebSocket 源 `wss://pids.xidian.one` 与 `pids.xidian.one` / `rateprofessors.xidian.one` 出网范围，导入确认卡清晰展示 TLSNotary 匿名身份验证能力请求与外部域名，由用户显式批准内容 `digest`。

## 构建与验证

在仓库根目录执行：

```sh
npm ci
npm run scripts:community -w tools -- --out-dir school-scripts/xidian-community/signed
```

本包使用独立的自动生成 Ed25519 密钥（默认 `.elecon/keys/xidian-community.pem` 或环境变量 `ELECON_COMMUNITY_SCRIPT_KEY`），禁止复用西电官方基础包密钥；CI 无私钥环境下自动校验已提交的 `signed/*.eleconpkg` 与重建载荷一致。

运行单元测试与冒烟检查：

```sh
node --import ./school-scripts/test-support/register-stdlib.mjs --test school-scripts/xidian-community/tests/*.test.mjs
npx tsx tools/src/script/community.smoke.ts
```
