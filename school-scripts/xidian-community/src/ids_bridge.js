/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Read/verify helpers for the shared same-school Xidian IDS and eHall jars
// (`xidian.auth/ids`, `xidian.auth/ehall`) without importing base-package internals.
import { loadHtml } from "elecon:html";
import {
  browserCookiesForUrl,
  cookieHeader,
  createHttpClient,
  mergeCookies,
  parseSetCookie,
  parseUrl,
} from "elecon:net";
import { serviceError } from "./service_session.js";

export const AUTH_NAMESPACE = "xidian.auth";
const AUTH_ADDRESS = { namespace: AUTH_NAMESPACE };
const IDS_ACCOUNT_URL = "https://ids.xidian.edu.cn/personalInfo/accountSecurity/accountSetting";
const ALLOWED_ORIGINS = new Set(["https://ids.xidian.edu.cn", "https://ehall.xidian.edu.cn"]);
const ALLOWED_SITES = ["xidian.edu.cn"];
export const SITE_SCOPE = { allowedSites: ALLOWED_SITES };

export function isIdsLoginPage(url, body) {
  let target;
  try {
    target = parseUrl(url);
  } catch {
    return false;
  }
  return (
    target.host === "ids.xidian.edu.cn" &&
    target.path === "/authserver/login" &&
    loadHtml(body).has("form#pwdFromId")
  );
}

export function isValidSubject(value) {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim() !== "0" &&
    value.length <= 128 &&
    !/[\r\n\0]/.test(value)
  );
}

export function readCachedIdsSubject(idsSession) {
  const raw = idsSession?.data?.verifiedSubject;
  return isValidSubject(raw) ? raw.trim() : null;
}

export async function readAuthSession(ctx, service) {
  if (service !== "ids" && service !== "ehall") throw serviceError();
  const record = await ctx.credentials.get(service, AUTH_ADDRESS);
  if (!record) return null;
  let session;
  try {
    session = JSON.parse(record.value);
  } catch {
    throw serviceError();
  }
  if (
    session?.version !== 1 ||
    session.service !== service ||
    !Array.isArray(session.cookies) ||
    !session.data ||
    typeof session.data !== "object" ||
    Array.isArray(session.data)
  ) {
    throw serviceError();
  }
  return session;
}

export async function saveAuthSession(ctx, service, session) {
  if ((service !== "ids" && service !== "ehall") || session?.version !== 1 || session.service !== service) {
    throw serviceError();
  }
  session.updatedAt = ctx.now();
  await ctx.credentials.set(service, JSON.stringify(session), {
    ...AUTH_ADDRESS,
    type: "cookie",
    expiresAt: null,
    scope: [...new Set((session.cookies || []).map((c) => `https://${c.domain}/`))],
  });
}

export function authCookieHeader(session, url, now) {
  return cookieHeader(session, url, now, SITE_SCOPE);
}

export function mergeAuthCookies(existing, incoming) {
  return mergeCookies(existing, incoming, SITE_SCOPE);
}

export function parseAuthSetCookie(line, url, now) {
  return parseSetCookie(line, url, now, SITE_SCOPE);
}

export async function createAuthClient(ctx, service, { initialSession, persistSession = true } = {}) {
  let session = initialSession ?? (await readAuthSession(ctx, service));
  let ids = service === "ids" ? null : await readAuthSession(ctx, "ids");
  if (!session && !ids) throw serviceError("authentication_required");
  session ||= { version: 1, service, cookies: [], data: {} };

  const http = createHttpClient(ctx, {
    allowedOrigins: ALLOWED_ORIGINS,
    allowedSites: ALLOWED_SITES,
    maxRedirects: 8,
    onOriginDenied() {
      throw serviceError("network_denied");
    },
    getCookies(_url, target) {
      return target.host === "ids.xidian.edu.cn"
        ? mergeAuthCookies(session.cookies, ids?.cookies || [])
        : mergeAuthCookies(ids?.cookies || [], session.cookies);
    },
    async onCookies(received, _url, target) {
      if (target.host === "ids.xidian.edu.cn" && service !== "ids") {
        ids ||= { version: 1, service: "ids", cookies: [], data: {} };
      }
      const owner = target.host === "ids.xidian.edu.cn" && ids ? ids : session;
      owner.cookies = mergeAuthCookies(owner.cookies, received).filter(
        (c) => c.expiresDate == null || c.expiresDate > ctx.now(),
      );
      if (owner === ids || persistSession) await saveAuthSession(ctx, owner.service, owner);
    },
  });

  return {
    session,
    async request(url, init = {}) {
      try {
        return await http.request(url, init);
      } catch (error) {
        if (error?.code) throw error;
        throw serviceError();
      }
    },
  };
}

/**
 * Live read-only verification of the current Xidian IDS principal against the
 * official account setting endpoint. Mirrors the base package's root check.
 */
export async function verifyIdsSubject(ctx) {
  const saved = await readAuthSession(ctx, "ids");
  if (!saved?.cookies?.length) return { status: "signedOut" };
  const now = ctx.now();
  if (
    ![IDS_ACCOUNT_URL, "https://ids.xidian.edu.cn/authserver/login"].some((url) =>
      browserCookiesForUrl(saved, url, now, SITE_SCOPE).some((cookie) => cookie.value.length > 0),
    )
  ) {
    return { status: "expired" };
  }
  const client = await createAuthClient(ctx, "ids", { initialSession: saved });
  const response = await client.request(IDS_ACCOUNT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "",
  });
  if (!response.ok) throw serviceError();
  const body = await response.text();
  if (isIdsLoginPage(response.url, body)) return { status: "expired" };
  const target = parseUrl(response.url);
  if (
    target.origin !== "https://ids.xidian.edu.cn" ||
    target.path !== "/personalInfo/accountSecurity/accountSetting"
  ) {
    throw serviceError();
  }
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    throw serviceError();
  }
  const accountId = value?.datas?.userid;
  if (
    String(value?.code) !== "0" ||
    !["string", "number"].includes(typeof accountId) ||
    (typeof accountId === "number" && !Number.isSafeInteger(accountId)) ||
    !isValidSubject(String(accountId))
  ) {
    throw serviceError();
  }
  return {
    status: "authenticated",
    accountId: String(accountId).trim(),
    checkedAt: new Date(ctx.now()).toISOString(),
  };
}
