// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// ADR-034 §3/§5, ADR-035 §2: installed school fixes the academic identity.
import { errors } from "@elecon/sdk";
import { failure, loginSystemOf } from "./errors.js";
import { passwordLogin } from "./password_login.js";
import { parseUrl, readSession, replaceBrowserCookiesForUrl, restore, saveSession } from "./session.js";
import { establishAcademicSession, IDS_URLS, loginIds, webviewLogin } from "./webview_login.js";

const CARD_ORIGIN = "https://v8scan.xidian.edu.cn";
const CARD_OPEN_URL = `${CARD_ORIGIN}/home/openXDOAuth2Page`;
const CARD_COOKIE_URLS = [
  CARD_OPEN_URL,
  `${CARD_ORIGIN}/home/openHomePage`,
  `${CARD_ORIGIN}/myaccount/openMyAccount`,
  `${CARD_ORIGIN}/selftrade/queryCardSelfTradeList`,
];

export const LOGIN_TARGETS = {
  ehall: { origin: "https://ehall.xidian.edu.cn" },
  yjspt: { origin: "https://yjspt.xidian.edu.cn" },
  card: { openUrl: CARD_OPEN_URL, cookieUrls: CARD_COOKIE_URLS },
  library: { origin: "https://mfindxidian.libsp.cn" },
};

// Executed in the school card page on allowed origins. No QuickJS closures.
export function extractCardOpenId() {
  const url = new URL(location.href);
  if (
    url.origin !== "https://v8scan.xidian.edu.cn" ||
    document.readyState !== "complete" ||
    document.querySelector("#pwdFromId")
  )
    return null;
  const openid = document.querySelector('input#openid[type="hidden"]')?.value?.trim();
  return openid ? { openid } : null;
}

export async function cardLogin(ctx, params = {}, schoolRole) {
  if (!ctx.browser?.interact) throw new Error("xidian_login_browser_required");
  const previous = await readSession(ctx, "card");
  const ids = await readSession(ctx, "ids");
  await restore(ctx, ids, IDS_URLS);
  await restore(ctx, previous, CARD_COOKIE_URLS);
  ctx.log?.("info", "xidian_login_open:card");
  const result = await ctx.browser.interact({
    url: CARD_OPEN_URL,
    origins: [CARD_ORIGIN, "https://xxcapp.xidian.edu.cn", "https://ids.xidian.edu.cn"],
    cookieUrls: [...CARD_COOKIE_URLS, ...IDS_URLS],
    timeoutMs: 300000,
    extract: extractCardOpenId.toString(),
    until: `() => {
      const data = (${extractCardOpenId.toString()})();
      return data ? { done: true, value: data } : null;
    }`,
    onCheck(snapshot) {
      if (snapshot.url) {
        try {
          if (parseUrl(snapshot.url).origin !== CARD_ORIGIN) return { done: false };
        } catch {
          return { done: false };
        }
      }
      const rawOpenid = snapshot.value?.openid ?? snapshot.extracted?.openid;
      const openid = typeof rawOpenid === "string" ? rawOpenid.trim() : "";
      if (!openid) return { done: false };
      let cookies = previous?.cookies ?? [];
      for (const url of CARD_COOKIE_URLS) {
        const bucket = (snapshot.cookies ?? []).find((entry) => entry.url === url);
        if (!bucket) return { done: false };
        cookies = replaceBrowserCookiesForUrl(cookies, url, bucket.cookies);
      }
      let idsCookies = ids?.cookies ?? [];
      for (const url of IDS_URLS) {
        const bucket = (snapshot.cookies ?? []).find((entry) => entry.url === url);
        if (bucket) idsCookies = replaceBrowserCookiesForUrl(idsCookies, url, bucket.cookies);
      }
      return { done: true, value: { openid, cookies, idsCookies } };
    },
  });
  if (result.status === "closed") throw errors.cancelled();
  if (result.status !== "completed") throw failure("xidian_login_timeout");
  const openid = typeof result.value?.openid === "string" ? result.value.openid.trim() : "";
  if (!openid || !Array.isArray(result.value?.cookies)) throw failure("academic_response_invalid");
  const supplied = params.studentId ?? params.account;
  const studentId = typeof supplied === "string" ? supplied.trim() : "";
  const data = { openid, openidFetchedAt: ctx.now() };
  if (studentId) data.studentId = studentId;
  else if (typeof previous?.data?.studentId === "string") data.studentId = previous.data.studentId;
  await saveSession(ctx, "card", {
    version: 1,
    service: "card",
    cookies: result.value.cookies,
    data,
    updatedAt: ctx.now(),
  });
  const idsCookies = Array.isArray(result.value.idsCookies) ? result.value.idsCookies : [];
  const idsData = {
    ...(ids?.data ?? {}),
    ...(schoolRole ? { role: schoolRole } : {}),
    ...(data.studentId ? { studentId: data.studentId } : {}),
  };
  if (ids || idsCookies.length || Object.keys(idsData).length) {
    await saveSession(ctx, "ids", {
      version: 1,
      service: "ids",
      cookies: idsCookies,
      data: idsData,
      updatedAt: ctx.now(),
    });
  }
  ctx.log?.("info", "xidian_login_saved:card");
  return {
    sectionId: "xidian.login",
    title: "西电登录会话",
    fields: [
      { label: "系统", role: "label", value: "card" },
      { label: "状态", role: "status", value: "已保存会话，可返回业务脚本取数" },
    ],
  };
}

async function libraryLogin(ctx, params, role) {
  const { exchangeLibrary } = await import("./library_session.js");
  try {
    await exchangeLibrary(ctx);
  } catch (error) {
    if (error?.code !== "authentication_required") throw error;
    await loginIds(ctx, params, role);
    await exchangeLibrary(ctx);
  }
  return {
    sectionId: "xidian.login",
    title: "西电登录会话",
    fields: [
      { label: "系统", role: "label", value: "library" },
      { label: "状态", role: "status", value: "已保存会话，可返回业务脚本取数" },
    ],
  };
}

// ADR-068: a rejected child ticket does not imply expired primary credentials.
// This exchanges existing SSO only; it never submits a saved password or opens
// a hidden browser. Unexpected responses/cancellation must not trigger login.
export async function recoverAcademicSession(ctx, role, system) {
  if (
    !["undergraduate", "postgraduate"].includes(role) ||
    !["ehall", "yjspt"].includes(system) ||
    (role === "undergraduate" && system === "yjspt")
  )
    throw new Error("xidian_school_system_mismatch");
  const ids = await readSession(ctx, "ids");
  let primaryExpired = false;
  if (ids?.cookies?.length) {
    // Stored role metadata is not authority; the installed school determines
    // the target even when old session metadata is stale.
    try {
      await establishAcademicSession(ctx, system, { ...ids.data, role }, ctx.now() + 30000);
      return;
    } catch (error) {
      if (loginSystemOf(error) !== system || error.authStage !== "primary") throw error;
      primaryExpired = true;
    }
  }
  if (ctx.accounts) {
    const hasChild = (await readSession(ctx, system))?.cookies?.length > 0;
    await ctx.accounts.report(
      "school",
      primaryExpired
        ? { status: "expired", reason: "primaryExpired" }
        : hasChild
          ? { status: "unknown", reason: "networkUnknown" }
          : { status: "signedOut", reason: "signedOut" },
    );
    // Recovery must not turn a normal query into a repeated password attempt or a login popup.
    throw failure(`xidian_login_required_${system}`);
  }
  // Existing foreground browser gate remains authoritative. Background
  // execution fails at that gate; this helper does not grant interaction.
  await createLogin(role)(ctx, { system });
}

export function createLogin(role) {
  if (!["undergraduate", "postgraduate"].includes(role)) throw new Error("academic_role_invalid");
  return (ctx, params = {}) => {
    if (params.role != null && params.role !== role) throw new Error("xidian_school_role_mismatch");
    const requested = { "card-session": "card", "library-session": "library" }[params.requiredRef];
    const system = params.system ?? requested ?? (role === "postgraduate" ? "yjspt" : "ehall");
    if (!Object.hasOwn(LOGIN_TARGETS, system)) throw new Error("xidian_login_system_invalid");
    if (role === "undergraduate" && system === "yjspt") throw new Error("xidian_school_system_mismatch");
    if (system === "card") return cardLogin(ctx, params, role);
    if (system === "library") return libraryLogin(ctx, { ...params, system }, role);
    return (params.passwordLogin && ctx.accounts ? passwordLogin : webviewLogin)(
      ctx,
      { ...params, system },
      role,
    );
  };
}
