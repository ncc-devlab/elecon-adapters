/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { browserCookiesForUrl } from "elecon:net";
import { chaoxingClient, MOBILE } from "./account.js";
import { attended } from "./attendance_status.js";
import { checkinPreferencesDataset, commandDetailsDataset, locationPreviewDataset } from "./datasets.js";
import { readLocationChoice, showLocationPreview, validPlace } from "./location_preview.js";
import {
  normalizeSavedPlaces,
  placeHasCoordinates,
  removeSavedPlace,
  SAVED_PLACES_KEY,
  upsertSavedPlace,
} from "./places.js";
import { requireParams, serviceError } from "./service_session.js";

export const COMMAND_VIEW_ASSET = "assets/command_view.html";
export { commandDetailsDataset, locationPreviewDataset };

const MODERN_SIGN_PAGE = `${MOBILE}/newsign/preSign`;
const LEGACY_SIGN_PAGE = `${MOBILE}/sign/preSign`;
const DECIMAL_ID = /^[1-9][0-9]{0,39}$/;
const CATEGORY_SLUG = /^[a-z][a-z0-9_-]{0,31}$/;
const MAX_DETAILS_PER_CONVERSATION = 40;
const MAX_BUCKET_BYTES = 48000;

const ALLOWED_WEB_HOST = /^(?:[a-z0-9-]+\.)*(?:chaoxing\.com|xidian\.edu\.cn)$/i;

export function commandDetailBucketKey(accountId, conversationKind, conversationId) {
  return `${accountId}_${conversationKind}_${conversationId}`;
}

export function mergeCommandDetailsBucket(existing, updates, recalled = new Set()) {
  const combined = new Map();
  if (existing && typeof existing === "object" && !Array.isArray(existing)) {
    for (const [id, detail] of Object.entries(existing)) {
      if (DECIMAL_ID.test(id) && !recalled.has(id) && detail && typeof detail === "object") {
        combined.set(id, detail);
      }
    }
  }
  for (const [id, detail] of updates) {
    if (DECIMAL_ID.test(id) && !recalled.has(id) && detail && typeof detail === "object") {
      combined.set(id, detail);
    }
  }
  const ordered = [...combined.entries()].sort(([a], [b]) =>
    BigInt(a) === BigInt(b) ? 0 : BigInt(a) > BigInt(b) ? -1 : 1,
  );
  const out = {};
  const encoder = new TextEncoder();
  let bytes = 2;
  for (const [id, detail] of ordered) {
    if (Object.keys(out).length >= MAX_DETAILS_PER_CONVERSATION) break;
    const chunk = encoder.encode(`${JSON.stringify(id)}:${JSON.stringify(detail)},`).length;
    if (bytes + chunk > MAX_BUCKET_BYTES) continue;
    out[id] = detail;
    bytes += chunk;
  }
  return out;
}

/** Validates an optional official webpage URL strictly within declared HTTPS origins. */
export function safeOfficialUrl(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048 || /\p{Cc}/u.test(raw)) {
    return null;
  }
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.hash ||
      !ALLOWED_WEB_HOST.test(url.hostname)
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

// Only carry identifiers into the archive. Build the actual destination in
// trusted code when clicked, including for older locally stored messages.
export function activityWebRef(attachment) {
  const course = attachment?.att_chat_course;
  if (
    attachment?.attachmentType !== 15 ||
    ![2, 74].includes(course?.atype) ||
    typeof course.url !== "string" ||
    course.url.length > 4096
  ) {
    return null;
  }
  try {
    const url = new URL(course.url);
    if (url.origin !== MOBILE || url.username || url.password || url.hash) return null;
    if (url.pathname === "/newsign/preSign") {
      const ids = ["courseId", "classId", "activePrimaryId"].map((name) => {
        const values = url.searchParams.getAll(name);
        return values.length === 1 && DECIMAL_ID.test(values[0]) ? values[0] : null;
      });
      if (ids.some((value) => value === null) || ids[2] !== String(course.aid)) return null;
      return `sign:${ids.join(":")}`;
    }
    if (url.pathname === "/sign/preSign") {
      const values = url.searchParams.getAll("activeId");
      if (values.length !== 1 || !DECIMAL_ID.test(values[0]) || values[0] !== String(course.aid)) {
        return null;
      }
      return `sign-legacy:${values[0]}`;
    }
    return null;
  } catch {
    return null;
  }
}

export function parseSignWebRef(webRef) {
  if (typeof webRef !== "string") return null;
  const parts = webRef.split(":");
  if (parts.length === 4 && parts[0] === "sign" && parts.slice(1).every((v) => DECIMAL_ID.test(v))) {
    return { kind: "modern", courseId: parts[1], classId: parts[2], activePrimaryId: parts[3] };
  }
  // Backward compatibility for messages archived before the `sign:` prefix.
  if (parts.length === 3 && parts.every((v) => DECIMAL_ID.test(v))) {
    return { kind: "modern", courseId: parts[0], classId: parts[1], activePrimaryId: parts[2] };
  }
  if (parts.length === 2 && parts[0] === "sign-legacy" && DECIMAL_ID.test(parts[1])) {
    return { kind: "legacy", activePrimaryId: parts[1] };
  }
  return null;
}

export function parseSignActivityId(webRef) {
  return parseSignWebRef(webRef)?.activePrimaryId ?? null;
}

function parseCommandWebRef(webRef, messageId) {
  if (typeof webRef !== "string") return null;
  const parts = webRef.split(":");
  if (
    parts.length === 3 &&
    parts[0] === "cmd" &&
    CATEGORY_SLUG.test(parts[1]) &&
    parts[2] === messageId &&
    DECIMAL_ID.test(parts[2])
  ) {
    return { category: parts[1], messageId: parts[2] };
  }
  return null;
}

function flagEnabled(value) {
  return [1, "1", true].includes(value);
}

async function fetchSignSummary(client, activePrimaryId) {
  const fields = [];
  let title = null;
  let categoryLabel = null;
  let note =
    "可通过「学习通签到」页扫码或使用固定地点完成签到；也可点击下方按钮打开官方页面进行地图选点或辅助查看。";

  try {
    const done = await attended(client, activePrimaryId);
    fields.push({ label: "我的考勤", value: done ? "已完成" : "未完成" });
  } catch {
    fields.push({ label: "我的考勤", value: "状态未知" });
  }

  try {
    const info = (
      await client.json(
        `${MOBILE}/v2/apis/active/getPPTActiveInfo?activeId=${encodeURIComponent(activePrimaryId)}`,
      )
    )?.data;
    if (info && typeof info === "object") {
      const isCheckout = [74, "74"].includes(info.activeType);
      categoryLabel = isCheckout ? "下课签退" : "课堂签到";
      if (typeof info.name === "string" && info.name.trim()) title = info.name.trim().slice(0, 120);
      const otherLabels = { 0: "普通签到", 2: "二维码签到", 3: "手势签到", 4: "位置签到", 5: "签到码" };
      const signMode = otherLabels[Number(info.otherId)];
      if (signMode) fields.push({ label: "签到方式", value: signMode });
      const statusText =
        String(info.status) === "1" ? "进行中" : String(info.status) === "2" ? "已结束" : null;
      if (statusText) fields.push({ label: "活动状态", value: statusText });
      let content = null;
      try {
        content = typeof info.content === "string" ? JSON.parse(info.content) : info.content;
      } catch {
        content = null;
      }
      const locationText =
        (typeof info.locationText === "string" && info.locationText.trim()) ||
        (typeof content?.locationText === "string" && content.locationText.trim()) ||
        "";
      if (locationText) fields.push({ label: "指定地点", value: locationText.slice(0, 160) });
      const range = info.locationRange ?? content?.locationRange;
      if (range !== undefined && range !== null && String(range).trim()) {
        fields.push({ label: "签到范围", value: String(range).trim().slice(0, 40) });
      }
      const requirements = [];
      if (flagEnabled(info.ifopenAddress) || flagEnabled(content?.ifopenAddress)) requirements.push("位置");
      if (
        flagEnabled(info.ifNeedVCode) ||
        flagEnabled(content?.ifNeedVCode) ||
        flagEnabled(content?.ifNeedVcode)
      )
        requirements.push("验证码");
      if (flagEnabled(info.openCheckFaceFlag) || flagEnabled(content?.openCheckFaceFlag))
        requirements.push("人脸活体（需官方应用）");
      if (requirements.length) fields.push({ label: "附加要求", value: requirements.join(" · ") });
      if (flagEnabled(info.openCheckFaceFlag) || flagEnabled(content?.openCheckFaceFlag)) {
        note = "该活动要求原生人脸活体检测，请在官方学习通应用中完成签到。";
      }
    }
  } catch {
    /* Activity metadata enrichment is best-effort; still show the custom view. */
  }

  return { title, categoryLabel, fields, note };
}

async function openOfficialSignPage(ctx, client, account, signRef) {
  const url =
    signRef.kind === "modern"
      ? `${MODERN_SIGN_PAGE}?courseId=${signRef.courseId}&classId=${signRef.classId}&activePrimaryId=${signRef.activePrimaryId}&general=1&sys=1&ls=1&appType=15`
      : `${LEGACY_SIGN_PAGE}?activeId=${signRef.activePrimaryId}&general=0&ls=1`;
  // Narrow parent-domain cookies to the exact page host in this transient view.
  const cookies = browserCookiesForUrl(client, url, ctx.now()).map(({ domain, ...cookie }) => cookie);
  await ctx.browser.setCookies(url, cookies);

  if (signRef.kind !== "modern") {
    const { status } = await ctx.browser.interact({
      url,
      origins: [MOBILE],
      title: "官方签到页",
    });
    return { status };
  }

  const prefs = ctx.storage?.open ? checkinPreferencesDataset.open(ctx) : null;
  const legacy = ctx.storage?.open ? locationPreviewDataset.open(ctx) : null;
  const existingList = prefs ? (normalizeSavedPlaces(await prefs.get(SAVED_PLACES_KEY)) ?? []) : [];
  const coordPlaces = existingList.filter(placeHasCoordinates);
  const preferredFromList =
    [...coordPlaces].reverse().find((item) => item.source === "map") ?? coordPlaces.at(-1) ?? null;
  const legacySaved = !preferredFromList && legacy ? await legacy.get(account.id) : null;
  const initialEntry = preferredFromList ?? (validPlace(legacySaved) ? legacySaved : null);
  const initialSaved = initialEntry
    ? {
        label: initialEntry.label,
        latitude: initialEntry.latitude,
        longitude: initialEntry.longitude,
      }
    : null;
  const { status, value } = await ctx.browser.interact({
    url,
    origins: [MOBILE],
    args: [signRef.activePrimaryId, initialSaved],
    inject: showLocationPreview,
    until: readLocationChoice,
  });
  if (status === "completed") {
    if (value === "delete") {
      if (prefs && initialSaved?.label) {
        const updated = removeSavedPlace(existingList, initialSaved.label);
        if (updated.length) await prefs.set(SAVED_PLACES_KEY, updated);
        else await prefs.delete(SAVED_PLACES_KEY);
      }
      if (legacy) await legacy.delete(account.id);
    } else if (validPlace(value)) {
      const savedEntry = {
        label: value.label.trim(),
        address: value.label.trim(),
        latitude: value.latitude,
        longitude: value.longitude,
        coordSystem: "bd09",
        source: "map",
      };
      if (prefs) {
        const updated = upsertSavedPlace(existingList, savedEntry);
        if (updated) await prefs.set(SAVED_PLACES_KEY, updated);
      }
      if (legacy) await legacy.delete(account.id);
    } else throw serviceError("input_invalid_request");
  }
  return { status };
}

async function openOfficialValidatedUrl(ctx, client, url, title) {
  const verified = safeOfficialUrl(url);
  if (!verified) throw serviceError("input_invalid_request");
  const origin = new URL(verified).origin;
  const cookies = browserCookiesForUrl(client, verified, ctx.now()).map(({ domain, ...cookie }) => cookie);
  await ctx.browser.setCookies(verified, cookies);
  const { status } = await ctx.browser.interact({
    url: verified,
    origins: [origin],
    ...(title ? { title: title.slice(0, 120) } : {}),
  });
  return { status };
}

function mergeFields(base, extra) {
  const seen = new Set();
  const out = [];
  for (const row of [...(base ?? []), ...(extra ?? [])]) {
    if (!row || typeof row.label !== "string" || typeof row.value !== "string") continue;
    const key = row.label.trim();
    const val = row.value.trim();
    if (!key || !val || seen.has(key)) continue;
    seen.add(key);
    out.push({ label: key.slice(0, 40), value: val.slice(0, 300) });
    if (out.length >= 16) break;
  }
  return out;
}

export async function messagesOpen(ctx, params = {}) {
  requireParams(params, ["accountId", "conversationId", "conversationKind", "messageId", "webRef"]);
  if (
    !["group", "direct"].includes(params.conversationKind) ||
    ![params.accountId, params.conversationId, params.messageId].every(
      (v) => typeof v === "string" && DECIMAL_ID.test(v),
    ) ||
    typeof params.webRef !== "string"
  ) {
    throw serviceError("input_invalid_request");
  }
  const signRef = parseSignWebRef(params.webRef);
  const cmdRef = signRef ? null : parseCommandWebRef(params.webRef, params.messageId);
  if (!signRef && !cmdRef) throw serviceError("input_invalid_request");
  if (!ctx.browser?.interact) throw serviceError("input_unavailable");

  const { client, account } = await chaoxingClient(ctx);
  if (account.id !== params.accountId) throw serviceError("authentication_required");

  const cache = ctx.cache?.open ? commandDetailsDataset.open(ctx) : null;
  const bucketKey = commandDetailBucketKey(account.id, params.conversationKind, params.conversationId);
  let bucket = null;
  if (cache) {
    try {
      bucket = await cache.get(bucketKey);
    } catch {
      bucket = null;
    }
  }
  const cached = bucket && typeof bucket === "object" ? (bucket[params.messageId] ?? null) : null;

  if (signRef) {
    const live = await fetchSignSummary(client, signRef.activePrimaryId);
    const viewPayload = {
      categoryLabel: live.categoryLabel ?? cached?.categoryLabel ?? "课堂签到",
      title: live.title ?? cached?.title ?? "课堂签到",
      subtitle: cached?.subtitle ?? "",
      fields: mergeFields(live.fields, cached?.fields),
      body: cached?.body ?? "",
      note: live.note,
      actions: [
        {
          id: "open_web",
          label: signRef.kind === "modern" ? "打开官方页面（可地图选点保存）" : "打开官方网页（辅助查看）",
          primary: true,
        },
      ],
    };
    const first = await ctx.browser.interact({
      asset: COMMAND_VIEW_ASSET,
      title: viewPayload.title,
      args: [viewPayload],
    });
    if (first.status === "completed" && first.value?.action === "open_web") {
      return openOfficialSignPage(ctx, client, account, signRef);
    }
    return { status: first.status === "completed" ? "closed" : first.status };
  }

  const officialUrl = safeOfficialUrl(cached?.officialUrl);
  const viewPayload = {
    categoryLabel: cached?.categoryLabel ?? "指令消息",
    title: cached?.title ?? "指令消息详情",
    subtitle: cached?.subtitle ?? "",
    fields: mergeFields(cached?.fields, [
      ...(officialUrl ? [{ label: "官方域名", value: new URL(officialUrl).host }] : []),
    ]),
    body:
      cached?.body ?? (cached ? "" : "该消息的本地详情缓存已过期，可在聊天页下拉刷新历史记录后重新查看。"),
    note:
      cached?.note ??
      (officialUrl
        ? "部分官方网页可能需要学习通客户端环境或额外验证；以上已展示本条消息提取的核心信息，如需进一步查看可点击下方按钮打开官方网页。"
        : "该指令消息为只读展示卡片，不会自动执行远程命令或跳转外部页面。"),
    actions: officialUrl ? [{ id: "open_web", label: "打开官方网页（辅助查看）", primary: true }] : [],
  };

  const first = await ctx.browser.interact({
    asset: COMMAND_VIEW_ASSET,
    title: viewPayload.title,
    args: [viewPayload],
  });
  if (first.status === "completed" && first.value?.action === "open_web" && officialUrl) {
    return openOfficialValidatedUrl(ctx, client, officialUrl, viewPayload.title);
  }
  return { status: first.status === "completed" ? "closed" : first.status };
}
