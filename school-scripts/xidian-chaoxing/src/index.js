/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

// Lazy per-capability module loaders so QuickJS compiles only the chunks needed
// by the invoked capability instead of parsing the entire enhancement package.
const loadAccount = () => import("./account.js");
const loadAccountDerivation = () => import("./account_derivation.js");
const loadChat = () => import("./chat.js");
const loadCheckin = () => import("./checkin.js");
const loadImSession = () => import("./im_session.js");
const loadMessageWeb = () => import("./message_web.js");
const loadMessages = () => import("./messages.js");
const loadNotices = () => import("./notices.js");

const lazy =
  (loader, pick) =>
  async (ctx, params = {}) =>
    (await loader())[pick](ctx, params);

export function createHandlers() {
  return {
    exchangeChaoxing: async (ctx) => (await loadAccountDerivation()).exchangeChaoxing(ctx),
    verifyChaoxing: async (ctx) => (await loadAccountDerivation()).verifyChaoxing(ctx),
    exchangeIm: async (ctx) => (await loadImSession()).exchangeIm(ctx),
    verifyIm: async (ctx) => (await loadImSession()).verifyIm(ctx),
  };
}

export function createCapabilities() {
  return {
    "notice.list": lazy(loadNotices, "noticeList"),
    "account.session": lazy(loadAccount, "accountSession"),
    // Host session preparation acquires the declared IDS-derived session before
    // running this capability; a connect action observes that verified session.
    "messages.session": async (ctx, params = {}) =>
      (await loadAccount()).messagesSession(
        ctx,
        params.operation === "login" ? { ...params, operation: "status" } : params,
      ),
    "messages.list": lazy(loadMessages, "messagesList"),
    "messages.conversations": lazy(loadChat, "messagesConversations"),
    "messages.image": lazy(loadChat, "messagesImage"),
    "messages.open": lazy(loadMessageWeb, "messagesOpen"),
    "messages.history": lazy(loadChat, "messagesHistory"),
    "messages.enrich": lazy(loadChat, "messagesEnrich"),
    "messages.send": lazy(loadChat, "messagesSend"),
    "attendance.checkin": lazy(loadCheckin, "attendanceCheckin"),
  };
}
