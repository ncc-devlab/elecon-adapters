// ADR-034/035: synthetic template; adjust targets/selectors to the real school.
// This record is intentionally shared with the HTTP template, independently
// of either script's default namespace or version.

import { createCookieJar } from "elecon:net";
import { defineAccount, defineCredential, errors } from "@elecon/sdk";

export const CAMPUS_ORIGIN = "https://campus.example.edu";
export const browserCookies = defineCredential("campus.session", "browser-cookies");
const PAGE_URL = `${CAMPUS_ORIGIN}/notices`;
const BUSINESS_URL = `${CAMPUS_ORIGIN}/api/notices`;
const TARGETS = [PAGE_URL, BUSINESS_URL];

export function cookiesForRestore(snapshot, targetUrl, now) {
  if (!Array.isArray(snapshot?.cookies)) throw new Error("cookie_snapshot_invalid");
  return createCookieJar(snapshot.cookies).browserCookiesFor(targetUrl, now);
}

async function openAuthenticatedNoticePage(ctx) {
  const saved = await browserCookies.getJSON(ctx);
  if (saved) {
    for (const url of TARGETS) {
      const cookies = cookiesForRestore(saved, url, ctx.now());
      if (cookies.length) await ctx.browser.setCookies(url, cookies);
    }
  }
  await ctx.browser.open(PAGE_URL);
  // The user may log in and complete a challenge in the visible school page.
  const ready = await ctx.browser.waitFor("#notice-list", 30000);
  if (!ready) throw errors.authRequired({ account: campusAccount, reason: "page_not_ready" });
  const jar = createCookieJar();
  for (const url of TARGETS) {
    // Query the real page/API URL, not the bare origin: a Cookie scoped to
    // /api would be invisible to some platforms when querying only "/".
    jar.ingestBrowserCookies(url, await ctx.browser.cookies(url), ctx.now());
  }
  // Preserve every record's domain/path/Secure/HttpOnly/SameSite/expiry via
  // elecon:net CookieJar rather than saving a flattened Cookie header string.
  await browserCookies.setJSON(
    ctx,
    { version: 2, cookies: jar.toJSON() },
    { type: "cookie", scope: TARGETS },
  );
}

export const campusAccount = defineAccount({
  id: "campus",
  name: "示例学校账号",
  instructions:
    "打开示例学校官方页面登录，脚本核验后保存会话，供同校 HTTP 模板共享。请替换为真实学校的登录说明。",
  credentials: [browserCookies],
  async status(ctx) {
    const snapshot = await browserCookies.getJSON(ctx);
    if (!snapshot) return { status: "signedOut" };
    try {
      const hasCookies = TARGETS.some((url) => cookiesForRestore(snapshot, url, ctx.now()).length > 0);
      return { status: hasCookies ? "unknown" : "signedOut" };
    } catch {
      return { status: "signedOut" };
    }
  },
  async login(ctx) {
    await openAuthenticatedNoticePage(ctx);
    return {
      status: "authenticated",
      accountId: campusAccount.id,
      checkedAt: new Date(ctx.now()).toISOString(),
    };
  },
  async logout(ctx) {
    await browserCookies.delete(ctx);
    return { status: "signedOut" };
  },
});

export async function noticeList(ctx) {
  await openAuthenticatedNoticePage(ctx);
  const items = await ctx.browser.evaluate(() =>
    Array.from(document.querySelectorAll("#notice-list a")).map((a, index) => ({
      id: String(index),
      title: a.textContent.trim(),
      url: a.href,
      source: "Campus",
      category: "academic",
    })),
  );
  return { items };
}
