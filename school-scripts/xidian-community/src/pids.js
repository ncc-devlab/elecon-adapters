/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Xidian community pIDS (https://pids.xidian.one) Scheme C client:
// 90-day ES256 ticket bound to a host-protected P-256 holder key via
// zero-network TLSNotary Proxy proof of ehall.xidian.edu.cn/jsonp/userInfo.json.
import { errors } from "@elecon/sdk";
import {
  authCookieHeader,
  createAuthClient,
  isIdsLoginPage,
  mergeAuthCookies,
  parseAuthSetCookie,
  readAuthSession,
  saveAuthSession,
} from "./ids_bridge.js";
import { serviceError } from "./service_session.js";

export const PIDS_ORIGIN = "https://pids.xidian.one";
export const PIDS_WS_ORIGIN = "wss://pids.xidian.one";
export const PIDS_AUDIENCE = "xidian-campus";
export const PIDS_NAMESPACE = "xidian.pids";
export const PIDS_CREDENTIALS = ["xidian.pids/holder", "xidian.pids/ticket"];

const EHALL_HOST = "ehall.xidian.edu.cn";
const EHALL_USERINFO_PATH = "/jsonp/userInfo.json";
const EHALL_USERINFO_URL = `https://${EHALL_HOST}${EHALL_USERINFO_PATH}`;
const EHALL_CAS_LOGIN_URL =
  "https://ids.xidian.edu.cn/authserver/login?service=https%3A%2F%2Fehall.xidian.edu.cn%3A443%2Flogin";
const PIDS_ADDRESS = { namespace: PIDS_NAMESPACE };
const TX_ID_RE = /^[0-9a-f]{32}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TICKET_MARGIN_MS = 5 * 60 * 1000;

function parseRetryAfter(headerValue) {
  const seconds = Number(headerValue);
  if (!Number.isFinite(seconds) || seconds < 1) return undefined;
  return Math.min(86400, Math.ceil(seconds));
}

function isPrintableAsciiCookie(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 8192) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

function parseEhallUserInfo(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || value.hasLogin !== true) return null;
  if (typeof value.userId !== "string" || !USER_ID_RE.test(value.userId)) return null;
  return value.userId;
}

async function probeCleanEhallCookie(ctx, ehallClient, idsCookies) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = ctx.now();
    const effective = { cookies: mergeAuthCookies(idsCookies, ehallClient.session.cookies) };
    const cookie = authCookieHeader(effective, EHALL_USERINFO_URL, now);
    if (!cookie) return null;
    const response = await ctx.fetch(EHALL_USERINFO_URL, {
      method: "GET",
      redirect: "manual",
      headers: {
        Cookie: cookie,
        "Accept-Encoding": "identity",
      },
    });
    const setCookies = response.headers?.getSetCookie?.() ?? [];
    if (setCookies.length > 0) {
      const parsed = [];
      for (const line of setCookies) {
        const entry = parseAuthSetCookie(line, EHALL_USERINFO_URL, now);
        if (entry) parsed.push(entry);
      }
      if (parsed.length > 0) {
        ehallClient.session.cookies = mergeAuthCookies(ehallClient.session.cookies, parsed).filter(
          (c) => c.expiresDate == null || c.expiresDate > now,
        );
        await saveAuthSession(ctx, "ehall", ehallClient.session);
      }
      if (response.status === 200) continue;
    }
    if (response.status !== 200) return null;
    const body = await response.text();
    if (!parseEhallUserInfo(body)) return null;
    if (!isPrintableAsciiCookie(cookie)) throw serviceError("authentication_required");
    return cookie;
  }
  return null;
}

async function acquireCleanEhallCookie(ctx) {
  const ehallClient = await createAuthClient(ctx, "ehall");
  const ids = await readAuthSession(ctx, "ids");
  const idsCookies = ids?.cookies ?? [];
  const existing = await probeCleanEhallCookie(ctx, ehallClient, idsCookies);
  if (existing) return existing;

  // Exchange existing IDS SSO cookies into an eHall session (works for both UG and PG).
  const landing = await ehallClient.request(EHALL_CAS_LOGIN_URL);
  if (!landing.ok) throw serviceError("source_response_invalid");
  const landingBody = await landing.text();
  if (isIdsLoginPage(landing.url, landingBody)) {
    throw serviceError("authentication_required");
  }
  const latestIds = await readAuthSession(ctx, "ids");
  const refreshed = await probeCleanEhallCookie(ctx, ehallClient, latestIds?.cookies ?? idsCookies);
  if (!refreshed) throw serviceError("authentication_required");
  return refreshed;
}

async function postPidsJson(ctx, path, body) {
  const response = await ctx.fetch(`${PIDS_ORIGIN}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  if (response.status === 429) {
    const retryAfter = parseRetryAfter(response.headers?.get?.("retry-after"));
    throw errors.unavailable({ ...(retryAfter ? { retryAfter } : {}) });
  }
  if (response.status === 503) {
    throw errors.unavailable();
  }
  let value = null;
  try {
    value = await response.json();
  } catch {
    value = null;
  }
  return { status: response.status, value };
}

export function pidsBindingFor(accountId) {
  return JSON.stringify([PIDS_ORIGIN, PIDS_AUDIENCE, String(accountId)]);
}

/**
 * Local zero-network inspection of the persisted 90-day pIDS ticket bound to
 * [accountId]. Never invokes TLSNotary or contacts pIDS servers.
 */
export async function readValidPidsTicket(ctx, accountId) {
  const binding = pidsBindingFor(accountId);
  const saved = await ctx.credentials.get("ticket", PIDS_ADDRESS);
  if (!saved?.value) return { status: "signedOut" };
  let parsed;
  try {
    parsed = JSON.parse(saved.value);
  } catch {
    return { status: "expired" };
  }
  if (
    parsed?.version !== 1 ||
    parsed.binding !== binding ||
    typeof parsed.ticket !== "string" ||
    parsed.ticket.split(".").length !== 3 ||
    !Number.isSafeInteger(parsed.expiresAt) ||
    parsed.expiresAt <= ctx.now() + TICKET_MARGIN_MS
  ) {
    return { status: "expired" };
  }
  return {
    status: "authenticated",
    ticket: parsed.ticket,
    binding,
    expiresAt: parsed.expiresAt,
  };
}

export async function clearPidsTicket(ctx) {
  await ctx.credentials.delete("ticket", PIDS_ADDRESS);
  await ctx.credentials.flush();
}

export async function ensurePidsTicket(ctx, accountId, { forceRefresh = false } = {}) {
  const binding = pidsBindingFor(accountId);
  if (!forceRefresh) {
    const cached = await readValidPidsTicket(ctx, accountId);
    if (cached.status === "authenticated") {
      return { ticket: cached.ticket, binding: cached.binding, expiresAt: cached.expiresAt };
    }
  }

  if (typeof ctx.tlsNotary?.proveProxy !== "function") {
    throw serviceError("tlsn_unavailable");
  }

  // Pre-verify eHall login & settle cookies BEFORE spending pIDS rate-limit quota.
  const ehallCookie = await acquireCleanEhallCookie(ctx);
  const holderPublicKey = await ctx.signing.publicKey("holder", { ...PIDS_ADDRESS, binding });

  const txRes = await postPidsJson(ctx, "/v1/transactions", { holderPublicKey });
  if (
    txRes.status !== 201 ||
    !TX_ID_RE.test(txRes.value?.id ?? "") ||
    !SECRET_RE.test(txRes.value?.redeem ?? "") ||
    !Number.isSafeInteger(txRes.value?.expires)
  ) {
    throw serviceError("source_response_invalid");
  }
  const { id, redeem } = txRes.value;

  const proof = await ctx.tlsNotary.proveProxy({
    verifierUrl: `${PIDS_WS_ORIGIN}/v1/proof/${id}`,
    verifierProtocols: [`pids.${redeem}`],
    targetHost: EHALL_HOST,
    requestPath: EHALL_USERINFO_PATH,
    headers: [
      ["X-Pids-Transaction", id],
      ["Cookie", ehallCookie],
    ],
    redactHeaders: ["Cookie"],
    eofTextFrame: "eof",
    timeoutMs: 90000,
  });

  if (proof?.closeCode !== 1000) {
    throw serviceError(proof?.closeCode === 4003 ? "authentication_required" : "source_response_invalid");
  }

  let ticketData = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await postPidsJson(ctx, "/v1/ticket", { id, redeem });
    if (res.status === 200) {
      ticketData = res.value;
      break;
    }
    if (res.status === 202 && res.value?.status === "pending") {
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 500));
      continue;
    }
    throw serviceError("source_response_invalid");
  }

  if (
    !ticketData ||
    typeof ticketData.ticket !== "string" ||
    ticketData.ticket.split(".").length !== 3 ||
    !Number.isSafeInteger(ticketData.expires_at) ||
    ticketData.expires_at * 1000 <= ctx.now()
  ) {
    throw serviceError("source_response_invalid");
  }

  const { ticket } = ticketData;
  const expiresAt = ticketData.expires_at * 1000;
  await ctx.credentials.set(
    "ticket",
    JSON.stringify({
      version: 1,
      binding,
      ticket,
      expiresAt,
    }),
    {
      ...PIDS_ADDRESS,
      type: "token",
      scope: [PIDS_ORIGIN],
      expiresAt: null,
    },
  );
  await ctx.credentials.flush();
  return { ticket, binding, expiresAt };
}

/**
 * Signs a relying-party Holder-of-Key challenge after verifying its origin
 * binding (`pids-login:v1\n<origin>\n<challengeId>\n<nonce>`).
 */
export async function signPidsChallenge(ctx, { origin, challengeId, message, binding }) {
  if (
    typeof origin !== "string" ||
    typeof challengeId !== "string" ||
    !challengeId ||
    typeof message !== "string" ||
    message.length > 2048 ||
    !message.startsWith(`pids-login:v1\n${origin}\n${challengeId}\n`) ||
    message.split("\n").length !== 4
  ) {
    throw serviceError("source_response_invalid");
  }
  return ctx.signing.sign("holder", message, { ...PIDS_ADDRESS, binding });
}
