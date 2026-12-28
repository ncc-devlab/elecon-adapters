/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { defineAccount, defineAdapter, defineSession } from "@elecon/sdk";
import {
  chatEnrichmentDataset,
  checkinDeviceCodeSetting,
  checkinPreferencesDataset,
  commandDetailsDataset,
  imageLocatorsDataset,
  locationPreviewDataset,
} from "./datasets.js";

const BANNER = `/*! Copyright 2026 elecon contributors.
 * SPDX-License-Identifier: MPL-2.0
 * Protocol adaptation sources: school-scripts/xidian-chaoxing/src/; license and
 * provenance: school-scripts/xidian-chaoxing/LICENSE and README.md in the elecon repository.
 */`;

const XIDIAN_PUBLIC_KEY = {
  algorithm: "ed25519",
  value: "XtZ+pvRG6UCSGPGwpHvHjtg4RKIJcMQ1z5zEsDkHmts=",
};

const SHARED_ORIGINS = [
  "https://*.chaoxing.com",
  "https://*.xidian.edu.cn",
  "https://a1-vip6.easemob.com",
  "https://*.cldisk.com",
  "https://api.map.baidu.com",
  "https://*.bdimg.com",
  "wss://im-api-wechat-vip6.easemob.com",
];

const PAGES = [
  { id: "messages", title: "消息", template: "messages", tab: true },
  { id: "checkin", title: "学习通签到", template: "package", asset: "assets/checkin.html" },
  { id: "clouddisk", title: "学习通云盘", template: "package", asset: "assets/clouddisk.html" },
];

export function createChaoxingAdapter(role, extraCapabilities = {}) {
  const isUg = role === "undergraduate";

  const webSession = defineSession({
    id: "web",
    methodId: "ids-exchange",
    credentials: ["xidian.auth/ids", "xidian.services/chaoxing"],
    requires: [
      {
        packageId: `school-xidian-${role}`,
        accountId: "school",
        sessionId: "ids",
      },
    ],
    verify: async (ctx) => (await import("./account_derivation.js")).verifyChaoxing(ctx),
    acquire: async (ctx) => (await import("./account_derivation.js")).exchangeChaoxing(ctx),
  });

  const imSession = defineSession({
    id: "im",
    methodId: "web-token",
    credentials: ["xidian.services/chaoxing", "xidian.services/chaoxing-im"],
    requires: [webSession],
    verify: async (ctx) => (await import("./im_session.js")).verifyIm(ctx),
    acquire: async (ctx) => (await import("./im_session.js")).exchangeIm(ctx),
  });

  const chaoxingAccount = defineAccount({
    id: "chaoxing",
    name: "学习通账号",
    instructions: isUg
      ? "复用已登录的西电统一认证账号连接学习通，用于通知、消息、签到与课表。"
      : "复用已登录的西电统一认证账号连接学习通，用于通知、消息与签到。",
    sessions: [webSession, imSession],
  });

  return defineAdapter({
    id: `enhancement-xidian-${role}-chaoxing`,
    version: "1.0.0",
    schoolId: `xidian_${role}`,
    name: isUg ? "西电学习通增强（本科生）" : "西电学习通增强（研究生）",
    dependencies: [
      {
        packageId: `school-xidian-${role}`,
        publicKey: XIDIAN_PUBLIC_KEY,
        minVersion: "1.0.0",
        maxVersionExclusive: "2.0.0",
      },
    ],
    origins: [...SHARED_ORIGINS],
    pages: [...PAGES],
    permissions: {
      browser: true,
      scanner: true,
      deviceInputs: ["location", "file"],
    },
    datasets: [
      checkinPreferencesDataset,
      locationPreviewDataset,
      commandDetailsDataset,
      chatEnrichmentDataset,
      imageLocatorsDataset,
    ],
    settings: [checkinDeviceCodeSetting],
    accounts: [chaoxingAccount],
    banner: BANNER,
    capabilities: {
      "messages.session": {
        session: webSession,
        run: async (ctx, params) => (await import("./account.js")).messagesSessionCapability(ctx, params),
      },
      "account.session": {
        run: async (ctx, params) => (await import("./account.js")).accountSessionCapability(ctx, params),
      },
      "messages.open": {
        session: webSession,
        datasets: [locationPreviewDataset, checkinPreferencesDataset, commandDetailsDataset],
        run: async (ctx, params) => (await import("./message_web.js")).messagesOpen(ctx, params),
      },
      "messages.list": {
        session: imSession,
        run: async (ctx, params) => (await import("./messages.js")).messagesList(ctx, params),
      },
      "messages.conversations": {
        session: imSession,
        datasets: [chatEnrichmentDataset],
        run: async (ctx, params) => (await import("./chat.js")).messagesConversations(ctx, params),
      },
      "messages.enrich": {
        session: imSession,
        datasets: [chatEnrichmentDataset],
        run: async (ctx, params) => (await import("./chat.js")).messagesEnrich(ctx, params),
      },
      "messages.history": {
        session: imSession,
        datasets: [commandDetailsDataset, imageLocatorsDataset],
        run: async (ctx, params) => (await import("./chat.js")).messagesHistory(ctx, params),
      },
      "messages.image": {
        session: imSession,
        datasets: [imageLocatorsDataset],
        run: async (ctx, params) => (await import("./chat.js")).messagesImage(ctx, params),
      },
      "messages.send": {
        session: imSession,
        run: async (ctx, params) => (await import("./chat.js")).messagesSend(ctx, params),
      },
      "page.query": {
        session: webSession,
        run: async (ctx, params) => (await import("./clouddisk.js")).cloudDiskPageQuery(ctx, params),
      },
      "notice.list": {
        session: webSession,
        cache: { ttlSeconds: 300, preload: true },
        run: async (ctx, params) => (await import("./notices.js")).noticeList(ctx, params),
      },
      "page.action": {
        session: webSession,
        datasets: [checkinPreferencesDataset],
        run: async (ctx, params) => (await import("./page_dispatch.js")).chaoxingPageAction(ctx, params),
      },
      ...extraCapabilities,
    },
  });
}
