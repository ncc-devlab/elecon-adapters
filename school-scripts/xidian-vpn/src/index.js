/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
 * Standalone pure-JS Xidian Sangfor aTrust AppTunnel package (ADR-146).
 * Uses `createEleconAtrustKit` so internal credential/dataset/deviceId keys,
 * WebView reportEnv injection, and trusted-terminal APIs stay encapsulated
 * inside `elecon-vpns`.
 */
import { hmacSha256, md5, sha256 } from "elecon:crypto";
import * as sdk from "@elecon/sdk";
import {
  createEleconAtrustKit,
  defaultBrowserDeviceExtract,
  defaultBrowserDeviceInject,
  probeDirectReachable,
} from "elecon-vpns/atrust/elecon";

export const XIDIAN_ATRUST_ORIGIN = "https://atrust.xidian.edu.cn";
export const XIDIAN_IDS_ORIGIN = "https://ids.xidian.edu.cn";

/** Pinned DER leaf certificate SHA-256 fingerprint for Xidian aTrust SDP nodes. */
export const XIDIAN_ATRUST_NODE_SHA256 = "fd04e9a15e1f500fbbd19ad207daee7fd92f004cc05ed05814657258819e0320";

export const XIDIAN_ATRUST_ENDPOINTS = Object.freeze([
  "tls://atrust.xidian.edu.cn:441",
  "tls://atrust.xidian.edu.cn:443",
  "tls://*.xidian.edu.cn:441",
]);

/**
 * High-level Xidian aTrust integration kit:
 * owns internal state credential, per-gateway deviceId dataset, WebView
 * `reportEnv` / UA / fingerprint sync, and trusted-terminal management APIs.
 */
export const xidianAtrust = createEleconAtrustKit({
  sdk,
  crypto: Object.freeze({ md5, sha256, hmacSha256 }),
  namespace: "xidian.vpn",
  gatewayUrl: XIDIAN_ATRUST_ORIGIN,
  endpoints: [...XIDIAN_ATRUST_ENDPOINTS],
  nodeCertificateSha256: XIDIAN_ATRUST_NODE_SHA256,
  browserOrigins: [XIDIAN_ATRUST_ORIGIN, XIDIAN_IDS_ORIGIN],
  browserTitle: "西电校园 VPN 登录",
  doneLabel: "验证登录",
});

export const vpnAccount = xidianAtrust.account;
export const vpnSession = xidianAtrust.session;
export const xidianAtrustTunnel = xidianAtrust.tunnel;
export const vpnStateCred = xidianAtrust.stateCredential;
export const vpnDeviceDataset = xidianAtrust.deviceDataset;
export const xidianAtrustSession = xidianAtrust;

export const queryTrustedDevices = xidianAtrust.queryDevices;
export const trustCurrentDevice = xidianAtrust.trustDevice;
export const untrustDevices = xidianAtrust.untrustDevices;
export const getDeviceIdentity = xidianAtrust.getDeviceIdentity;
export const getDeviceId = xidianAtrust.getDeviceId;
export const setDeviceId = xidianAtrust.setDeviceId;
export const resetDeviceId = xidianAtrust.resetDeviceId;
export const offlineVpn = xidianAtrust.offline;

const BANNER = `/*! Copyright 2026 Elecon Community Contributors.
 * SPDX-License-Identifier: MPL-2.0
 * Pure-JS Sangfor aTrust tunnel package (ADR-146).
 * Bundled protocol core from elecon-vpns is MIT-licensed;
 * see school-scripts/xidian-vpn/LICENSE and README.md.
 */`;

export function createVpnAdapter(role) {
  const isUg = role === "undergraduate";
  return sdk.defineAdapter({
    id: `enhancement-xidian-${role}-vpn`,
    version: "1.0.0",
    schoolId: `xidian_${role}`,
    name: isUg ? "西电校园 VPN（本科生）" : "西电校园 VPN（研究生）",
    origins: [XIDIAN_ATRUST_ORIGIN, XIDIAN_IDS_ORIGIN],
    permissions: { browser: true },
    accounts: [vpnAccount],
    tunnels: [xidianAtrustTunnel],
    assets: { "licenses/LICENSE.txt": "LICENSE" },
    banner: BANNER,
  });
}

export { defaultBrowserDeviceExtract, defaultBrowserDeviceInject, probeDirectReachable };
