// ADR-034/035: ordinary JS owns the school flow. Both templates explicitly
// share this namespace; another script's default "session" key cannot collide.

import { createCookieJar } from "elecon:net";
import { defineAccount, defineCredential, errors } from "@elecon/sdk";

export const CAMPUS_ORIGIN = "https://campus.example.edu";
export const browserCookies = defineCredential("campus.session", "browser-cookies");
const BUSINESS_URL = `${CAMPUS_ORIGIN}/api/notices`;

export function cookieHeaderForUrl(snapshot, targetUrl, now) {
  if (!Array.isArray(snapshot?.cookies)) throw new Error("cookie_snapshot_invalid");
  return createCookieJar(snapshot.cookies).headerFor(targetUrl, now);
}

export const campusAccount = defineAccount({
  id: "campus",
  name: "示例学校账号",
  instructions: "先在浏览器模板中使用学校官方页面登录；此 HTTP 模板显式共享同校 campus.session 会话。",
  credentials: [browserCookies],
  async status(ctx) {
    const snapshot = await browserCookies.getJSON(ctx);
    if (!snapshot) return { status: "signedOut" };
    const cookie = cookieHeaderForUrl(snapshot, BUSINESS_URL, ctx.now());
    if (!cookie) return { status: "signedOut" };
    const response = await ctx.fetch(BUSINESS_URL, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });
    const checkedAt = new Date(ctx.now()).toISOString();
    if (response.status === 401 || response.status === 403) {
      return { status: "expired", checkedAt };
    }
    if (!response.ok) return { status: "unknown" };
    return { status: "authenticated", accountId: campusAccount.id, checkedAt };
  },
  async login(ctx) {
    const state = await campusAccount.status(ctx);
    if (state.status === "authenticated") return state;
    throw errors.authRequired({
      account: campusAccount,
      reason: state.status === "signedOut" ? "session_required" : undefined,
    });
  },
  async logout(ctx) {
    await browserCookies.delete(ctx);
    return { status: "signedOut" };
  },
});

export async function noticeList(ctx) {
  const snapshot = await browserCookies.getJSON(ctx);
  if (!snapshot) {
    ctx.log("error", "Sign in using the browser script before requesting private notices");
    throw errors.authRequired({ account: campusAccount, reason: "session_required" });
  }
  const cookie = cookieHeaderForUrl(snapshot, BUSINESS_URL, ctx.now());
  if (!cookie) throw errors.authRequired({ account: campusAccount, reason: "session_required" });
  const response = await ctx.fetch(BUSINESS_URL, {
    headers: { Cookie: cookie },
    // Authentication flows needing intermediate Set-Cookie use manual mode.
    redirect: "manual",
  });
  if (response.status === 401 || response.status === 403) {
    throw errors.authRequired({ account: campusAccount });
  }
  if (!response.ok) throw errors.unavailable({ reason: "notice_http_failed" });
  const json = await response.json();
  if (!json || !Array.isArray(json.items)) throw errors.invalidResponse("notice_payload_invalid");
  return {
    items: json.items.map((item) => ({
      id: String(item.id),
      title: item.title,
      source: "Campus",
      category: "academic",
    })),
  };
}
