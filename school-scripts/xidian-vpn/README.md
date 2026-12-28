# 西电纯 JS 校园 VPN 隧道扩展包（`school-scripts/xidian-vpn`）

独立签名的西安电子科技大学校园 VPN（Sangfor aTrust / Hermes JS）应用层隧道扩展包（ADR-146）：

- **双变体**：`enhancement-xidian-undergraduate-vpn`（`xidian_undergraduate`）与 `enhancement-xidian-postgraduate-vpn`（`xidian_postgraduate`）。
- **通用协议库外置（零 `vendor/` 手拷）**：协议实现全部来自独立社区维护的通用纯 JS 协议库 `elecon-vpns`（`import { createEleconAtrustKit } from "elecon-vpns/atrust/elecon"`，MIT 许可），构建时由 `elecon build`（`esbuild`）按协议 tree-shake 自动打入 `.eleconpkg`，本包仅保留 ~80 行西电网关/端点/指纹配置声明，使用独立社区 Ed25519 私钥签发。
- **低细节暴露的高层 Kit 封装**：通过 `createEleconAtrustKit` 由协议包内部自动维护会话凭证键、按 `(host, port)` 隔离的 `deviceId` 持久化存储、WebView `reportEnv` / `x-sdp-env` 设备标识同步与 `passportToken` per-SID 拒签缓存，上层 Adapter 只需传入学校网关、节点与证书指纹。
- **非打断按需授权**：控制面复用 Elecon 标准账号会话图（`vpn/main`）与留屏验证 `ctx.browser.interact({ onCheck, doneLabel, inject, args, extract })`。上游卡片/能力声明 `tunnelMode: "onDemand"` 时默认优先直连校园网或外部系统 VPN；仅在直连不可达并显式发起 `ctx.fetch(url, { tunnel: "tunnel" })` 且隧道会话未就绪时，卡片静默落入「需要登录」状态，待学生手动点击后才拉起登录/MFA。
- **授信终端与 `deviceId` 封装接口**：内置 `queryDevices` / `trustDevice`（绑定成功后自动清除拒签缓存并换签 30 天免密 `passportToken`）/ `untrustDevices` / `getDeviceIdentity` / `setDeviceId` / `resetDeviceId` / `offline` 以及可直接挂载到 `definePageRouter` 的 `deviceTrustPageRoutes`。
- **数据面安全边界**：仅声明 `tls://atrust.xidian.edu.cn:441`、`tls://atrust.xidian.edu.cn:443`、`tls://*.xidian.edu.cn:441`，并强制校验节点叶证书 DER SHA-256 指纹。

## 其他学校 Adapter 最小接入示例

其它基于 aTrust 的学校扩展包无需手写 `defineCredential` / `defineDataset` / 存储键名或 WebView 注入脚本，直接通过 `createEleconAtrustKit` 一站式接入：

```js
import { hmacSha256, md5, sha256 } from "elecon:crypto";
import * as sdk from "@elecon/sdk";
import { createEleconAtrustKit } from "elecon-vpns/atrust/elecon";

const atrust = createEleconAtrustKit({
  sdk,
  crypto: { md5, sha256, hmacSha256 },
  namespace: "school.vpn",
  gatewayUrl: "https://atrust.example.edu.cn",
  endpoints: ["tls://atrust.example.edu.cn:441", "tls://atrust.example.edu.cn:443"],
  nodeCertificateSha256: "<64-hex-leaf-der-sha256>",
  browserOrigins: ["https://atrust.example.edu.cn", "https://ids.example.edu.cn"],
  browserTitle: "校园 VPN 登录",
  // 可选：由外部显式传入或动态读取 deviceId（默认自动按网关生成并持久化）
  // deviceId: async (ctx) => mySetting.get(ctx),
});

export default sdk.defineAdapter({
  id: "enhancement-example-vpn",
  version: "1.0.0",
  schoolId: "example_undergraduate",
  name: "校园 VPN",
  origins: ["https://atrust.example.edu.cn", "https://ids.example.edu.cn"],
  permissions: { browser: true },
  accounts: [atrust.account],
  tunnels: [atrust.tunnel],
});
```

### 调用授信设备与 `deviceId` 管理接口（或接入 `template: "package"` 页面）

```js
// 1. 直接在同包能力 / 脚本中调用封装接口（不暴露内部 storage key / cookie / SID）
const identity = await atrust.getDeviceIdentity(ctx);     // 默认返回脱敏指纹 "012345…cdef"
await atrust.setDeviceId(ctx, "0123456789abcdef0123456789abcdef"); // 显式写入并持久化
await atrust.resetDeviceId(ctx);                          // 轮换新设备标识

const list = await atrust.queryDevices(ctx);              // 查询授信终端列表与配额状态
const bound = await atrust.trustDevice(ctx, {             // 绑定当前终端（成功自动换签 passportToken）
  // untrustIdList: ["old-row-id"],                       // 达到上限时替换旧设备
  // reason: "日常教学科研接入",                           // 审批制网关填写申请理由
});
await atrust.untrustDevices(ctx);                         // 省略 idList 默认解绑当前终端
await atrust.offline(ctx);                                // 释放在线席位但保留 30 天免密凭证

// 2. 如需提供包内可视化管理页，可直接挂载内置页面路由
const router = sdk.definePageRouter(atrust.deviceTrustPageRoutes);
// capabilities: {
//   "page.query": { ...atrust.deviceTrustCapabilityOptions, run: router.query },
//   "page.action": { ...atrust.deviceTrustCapabilityOptions, run: router.action },
// }
```

## 跨包按需依赖示例

其它西电扩展包可在 `manifest.dependencies` 固定本包公钥与版本区间后，以按需模式引用隧道：

```js
export default defineAdapter({
  // ...
  capabilities: {
    "notice.list": {
      tunnel: { packageId: "enhancement-xidian-undergraduate-vpn", tunnelId: "atrust" },
      tunnelMode: "onDemand",
      async run(ctx) {
        // 1. 先以短超时直连探测校园网或外部系统 VPN
        if (await probeDirectReachable(ctx, "https://intranet.xidian.edu.cn/ping", { timeoutMs: 2500 })) {
          return await fetchAndParse(ctx, { tunnel: "direct" });
        }
        // 2. 直连不可达时再惰性激活隧道（未登录时宿主返回 needLogin，不打断用户）
        return await fetchAndParse(ctx, { tunnel: "tunnel" });
      },
    },
  },
});
```

## 构建与校验

```bash
npm run check:packages
npm run test:vpn
ELECON_SCRIPT_KEY=~/keys/elecon/community/xidian-vpn.pem npm run build:xidian-vpn
```
