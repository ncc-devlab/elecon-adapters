/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { serviceClient, serviceError } from "../../xidian/src/service_session.js";
import {
  cookieHeader,
  isPrimaryLoginPage,
  mergeCookies,
  parseSetCookie,
  parseUrl,
  readSession,
  resolveUrl,
  saveSession,
} from "../../xidian/src/session.js";
import { ORIGINS, probe } from "./account.js";

const IDS_ORIGIN = "https://ids.xidian.edu.cn";
const SERVICE = "https://learning.xidian.edu.cn/cassso/xidian";
const config = { id: "chaoxing", name: "学习通", origins: ORIGINS };

export async function verifyChaoxing(ctx) {
  const client = await serviceClient(ctx, config);
  if (!client.accountId) return { status: "signedOut" };
  const account = await probe(client);
  if (!account || account.id !== client.accountId) return { status: "expired" };
  await client.save(account);
  return { status: "authenticated", accountId: account.id, checkedAt: new Date(ctx.now()).toISOString() };
}

// Exchange only the already verified IDS session. No password lookup, form
// submission, browser, CAPTCHA solver, or fallback login is available here.
export async function exchangeChaoxing(ctx) {
  const ids = await readSession(ctx, "ids");
  if (!ids?.cookies?.length) throw serviceError("authentication_required");
  const client = await serviceClient(ctx, config);
  // Stage a clean target jar. Never mix an old independent Chaoxing account
  // into the requested IDS identity, and never copy root cookies into it.
  client.cookies = [];
  client.accountId = undefined;
  client.accountLabel = undefined;
  let url = `${IDS_ORIGIN}/authserver/login?service=${encodeURIComponent(SERVICE)}`;
  let completed = false;
  for (let hop = 0; hop < 12; hop++) {
    const target = parseUrl(url);
    if (!ORIGINS.includes(target.origin)) throw serviceError("network_denied");
    const jar = target.origin === IDS_ORIGIN ? ids : client;
    const cookie = cookieHeader(jar, url, ctx.now());
    const response = await ctx.fetch(url, {
      method: "GET",
      headers: cookie ? { Cookie: cookie } : {},
      redirect: "manual",
    });
    const received = response.headers
      .getSetCookie()
      .map((line) => parseSetCookie(line, url, ctx.now()))
      .filter(Boolean);
    if (received.length) {
      jar.cookies = mergeCookies(jar.cookies, received).filter(
        (entry) => entry.expiresDate == null || entry.expiresDate > ctx.now(),
      );
      // Source ticket rotation is valid even if the child probe later fails.
      if (jar === ids) await saveSession(ctx, "ids", ids);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw serviceError();
      const next = resolveUrl(location, url);
      // Observed official flow: the HTTPS auth callback finishes with an HTTP
      // presentation landing page. Never request it or broaden network scope;
      // cookies still need the independent approved HTTPS account proof below.
      if (
        response.status === 302 &&
        target.origin === "https://learning.xidian.edu.cn" &&
        target.path === "/login/auth" &&
        parseUrl(next).origin === "http://mobile.fanya.chaoxing.com"
      ) {
        completed = true;
        break;
      }
      url = next;
      continue;
    }
    if (!response.ok) throw serviceError();
    if (target.origin === IDS_ORIGIN) {
      const body = await response.text();
      if (isPrimaryLoginPage(url, body)) throw serviceError("authentication_required");
      // MFA, an unexpected login page, or maintenance is never success.
      throw serviceError();
    }
    completed = true;
    break;
  }
  if (!completed) throw serviceError();
  // CAS redirect/cookies alone do not prove the target business identity.
  const account = await probe(client);
  if (!account) throw serviceError("authentication_required");
  await client.save(account);
  return { status: "authenticated", accountId: account.id, checkedAt: new Date(ctx.now()).toISOString() };
}
