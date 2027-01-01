/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
 * ADR-034/035: school-owned session flow; no Broker, opaque handles or native imports.
 */
import { errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";
import {
  createHttpClient,
  encodeForm,
  browserCookiesForUrl as netBrowserCookiesForUrl,
  cookieHeader as netCookieHeader,
  mergeCookies as netMergeCookies,
  normalizeBrowserCookies as netNormalizeBrowserCookies,
  parseSetCookie as netParseSetCookie,
  parseUrl as netParseUrl,
  replaceBrowserCookiesForUrl as netReplaceBrowserCookiesForUrl,
  resolveUrl as netResolveUrl,
} from "elecon:net";
import { failure } from "./errors.js";

export { encodeForm };

// Exact default idsDio UA from traintime_pda/lib/repository/network_client.dart.
export const PDA_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 XDYou/2.0.0";

export const AUTH_NAMESPACE = "xidian.auth";
const address = { namespace: AUTH_NAMESPACE };
const services = new Set(["ids", "ehall", "yjspt", "card", "library", "energy"]);
const XIDIAN_SITES = ["xidian.edu.cn", "chaoxing.com", "libsp.cn", "juhaolian.cn"];
const SITE_SCOPE = { allowedSites: XIDIAN_SITES };
const origins = new Set([
  "https://ids.xidian.edu.cn",
  "https://ehall.xidian.edu.cn",
  "http://ehall.xidian.edu.cn",
  "https://yjspt.xidian.edu.cn",
  "https://v8scan.xidian.edu.cn",
  "https://xxcapp.xidian.edu.cn",
  "https://tyrzfw.chaoxing.com",
  "https://mfindxidian.libsp.cn",
  "https://ignypt.xidian.edu.cn",
]);

export function parseUrl(value) {
  try {
    return netParseUrl(value);
  } catch {
    throw new Error("xidian_invalid_url");
  }
}

export function resolveUrl(value, base) {
  try {
    return netResolveUrl(value, base);
  } catch {
    throw new Error("xidian_invalid_redirect");
  }
}

/** School-owned evidence, not a generic "unexpected HTML means expired" rule. */
export function isPrimaryLoginPage(url, body) {
  const target = parseUrl(url);
  return (
    target.host === "ids.xidian.edu.cn" &&
    target.path === "/authserver/login" &&
    loadHtml(body).has("form#pwdFromId")
  );
}

/** Native metadata can be absent on Android. Keep duplicate unknown scopes. */
export function normalizeBrowserCookies(url, records) {
  try {
    return netNormalizeBrowserCookies(url, records, SITE_SCOPE);
  } catch (err) {
    if (err?.message === "invalid_cookies") throw new Error("xidian_invalid_cookies");
    if (err?.message === "cookie_domain_mismatch") throw new Error("xidian_cookie_domain_mismatch");
    throw new Error("xidian_invalid_url");
  }
}

export function mergeCookies(existing, incoming) {
  return netMergeCookies(existing, incoming, SITE_SCOPE);
}

/** A native URL snapshot replaces its observed scope, including an empty jar. */
export function replaceBrowserCookiesForUrl(existing, url, records) {
  try {
    return netReplaceBrowserCookiesForUrl(existing, url, records, SITE_SCOPE);
  } catch (err) {
    if (err?.message === "invalid_cookies") throw new Error("xidian_invalid_cookies");
    if (err?.message === "cookie_domain_mismatch") throw new Error("xidian_cookie_domain_mismatch");
    throw new Error("xidian_invalid_url");
  }
}

export function cookieHeader(session, url, now) {
  return netCookieHeader(session, url, now, SITE_SCOPE);
}

export function browserCookiesForUrl(session, url, now) {
  return netBrowserCookiesForUrl(session, url, now, SITE_SCOPE);
}

export async function restore(ctx, session, urls) {
  if (!session) return;
  for (const url of urls) {
    const cookies = browserCookiesForUrl(session, url, ctx.now());
    if (cookies.length) await ctx.browser.setCookies(url, cookies);
  }
}

export function parseSetCookie(line, url, now) {
  return netParseSetCookie(line, url, now, SITE_SCOPE);
}

export async function readSession(ctx, service) {
  if (!services.has(service)) throw new Error("xidian_unknown_service");
  const record = await ctx.credentials.get(service, address);
  if (!record) return null;
  let session;
  try {
    session = JSON.parse(record.value);
  } catch {
    throw new Error(`xidian_invalid_session_${service}`);
  }
  if (
    session?.version !== 1 ||
    session.service !== service ||
    !Array.isArray(session.cookies) ||
    !session.data ||
    typeof session.data !== "object" ||
    Array.isArray(session.data)
  )
    throw new Error(`xidian_invalid_session_${service}`);
  return session;
}

export async function saveSession(ctx, service, session) {
  if (!services.has(service) || session?.version !== 1 || session.service !== service)
    throw new Error("xidian_invalid_session");
  session.updatedAt = ctx.now();
  await ctx.credentials.set(service, JSON.stringify(session), {
    ...address,
    type: "cookie",
    expiresAt: null,
    scope: [...new Set((session.cookies || []).map((c) => `https://${c.domain}/`))],
  });
}

export async function createClient(
  ctx,
  service,
  { initialSession, persistSession = true, maxRedirects = 8, userAgent } = {},
) {
  if (!Number.isInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 30)
    throw new Error("xidian_redirect_limit_invalid");
  let session = initialSession ?? (await readSession(ctx, service));
  if (session && session.service !== service) throw new Error("xidian_invalid_session");
  let ids = service === "ids" ? null : await readSession(ctx, "ids");
  if (!session && !ids) throw failure(`xidian_login_required_${service}`);
  session ||= { version: 1, service, cookies: [], data: {} };
  // ADR-035 §2: same-school IDS metadata was saved only after verified login.
  // SSO can bypass the username form; do not discard that verified account id.
  if ((service === "ehall" || service === "yjspt") && !session.data.studentId && ids?.data?.studentId)
    session.data.studentId = ids.data.studentId;

  const http = createHttpClient(ctx, {
    allowedOrigins: origins,
    allowedSites: XIDIAN_SITES,
    maxRedirects,
    defaultHeaders:
      userAgent || session.data.authFlow === "pda" ? { "User-Agent": userAgent || PDA_UA } : undefined,
    rewriteUrl(url, hop, target) {
      // Follow the origin verified in this school's visible E-Hall session.
      // HTTPS and HTTP are distinct authorized origins, not interchangeable
      // servers; forcing HTTPS can reach the school's maintenance vhost.
      if (
        hop === 0 &&
        service === "ehall" &&
        session.data.origin === "http://ehall.xidian.edu.cn" &&
        target.origin === "https://ehall.xidian.edu.cn"
      ) {
        return url.replace(/^https:/, "http:");
      }
      return url;
    },
    rewriteRedirect(resolved) {
      // PDA's HTTPS Location rule belongs to its own verified sessions; legacy
      // browser sessions retain their observed HTTP origin (ADR-034 §5).
      return session.data.authFlow === "pda" ? resolved.replace(/^http:/, "https:") : resolved;
    },
    onOriginDenied(target) {
      // Origin only: never include the redirect path, query or ticket.
      ctx.log?.("warn", `xidian_redirect_blocked ${target.origin.replace("://", " ")}`);
      throw failure("xidian_redirect_origin_denied");
    },
    getCookies(_url, target) {
      return target.host === "ids.xidian.edu.cn"
        ? mergeCookies(session.cookies, ids?.cookies || [])
        : mergeCookies(ids?.cookies || [], session.cookies);
    },
    async onCookies(received, _url, target) {
      if (target.host === "ids.xidian.edu.cn" && service !== "ids") {
        ids ||= { version: 1, service: "ids", cookies: [], data: {} };
      }
      const owner = target.host === "ids.xidian.edu.cn" && ids ? ids : session;
      owner.cookies = mergeCookies(owner.cookies, received).filter(
        (c) => c.expiresDate == null || c.expiresDate > ctx.now(),
      );
      // Persist rotated credentials before parsing the business response.
      // ADR-035 §3: verified IDS rotations survive a failed service login;
      // a staged business jar is committed only after its read-only probe.
      if (owner === ids || persistSession) await saveSession(ctx, owner.service, owner);
    },
  });

  const client = {
    session,
    log: (level, message) => ctx.log?.(level, message),
    save: async () => {
      if (persistSession) await saveSession(ctx, service, session);
    },
    async request(initialUrl, init = {}) {
      let response;
      try {
        response = await http.request(initialUrl, init);
      } catch (err) {
        if (err?.message === "cross_origin_replay_denied") {
          throw new Error("xidian_cross_origin_replay_denied");
        }
        if (err?.message === "redirect_limit") throw new Error("xidian_redirect_limit");
        if (err?.message === "invalid_redirect") throw new Error("xidian_invalid_redirect");
        if (err?.message === "invalid_url") throw new Error("xidian_invalid_url");
        throw err;
      }
      const target = parseUrl(response.url || initialUrl);
      if (
        service === "ehall" &&
        target.host === "ehall.xidian.edu.cn" &&
        target.path.startsWith("/jwapp/") &&
        session.data.origin !== target.origin &&
        (target.origin === "http://ehall.xidian.edu.cn" ||
          session.data.origin === "http://ehall.xidian.edu.cn")
      ) {
        session.data.origin = target.origin;
        await client.save();
      }
      return response;
    },
    async getJSON(url, options = {}) {
      return json(await client.request(url, options));
    },
    async postForm(url, fields = {}, options = {}) {
      return json(
        await client.request(url, {
          ...options,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            ...(options.headers || {}),
          },
          body: encodeForm(fields),
        }),
      );
    },
    async postJSON(url, value, options = {}) {
      return json(
        await client.request(url, {
          ...options,
          method: "POST",
          headers: { "Content-Type": "application/json; charset=UTF-8", ...(options.headers || {}) },
          body: JSON.stringify(value),
        }),
      );
    },
  };
  async function json(response) {
    if (response.status === 401 || (response.status === 403 && !["ehall", "yjspt"].includes(service)))
      throw failure(`xidian_login_required_${service}`);
    if (response.status >= 500 || response.status === 429) {
      throw errors.unavailable({ reason: "xidian_service_unavailable" });
    }
    if (!response.ok) throw new Error("xidian_http_failed");
    if (parseUrl(response.url).host === "ids.xidian.edu.cn") {
      if (isPrimaryLoginPage(response.url, await response.text()))
        throw failure(`xidian_login_required_${service}`);
      throw failure("academic_response_invalid");
    }
    try {
      return await response.json();
    } catch (error) {
      if (errors.isHostError(error) || errors.isCancelled(error)) throw error;
      throw errors.invalidResponse("xidian_non_json_response");
    }
  }
  return client;
}
