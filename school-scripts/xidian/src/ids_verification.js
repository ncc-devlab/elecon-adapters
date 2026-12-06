/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { serviceError } from "./service_session.js";
import { browserCookiesForUrl, isPrimaryLoginPage, parseUrl, saveSession } from "./session.js";

const IDS_ACCOUNT = "https://ids.xidian.edu.cn/personalInfo/accountSecurity/accountSetting";

// Read-only proof works for persisted sessions and staged WebView snapshots.
export async function verifyIdsWithClient(ctx, client) {
  const now = ctx.now();
  // CAS may establish a new personal-center session during a redirect.
  // A cookie scoped to /authserver is therefore also a candidate.
  if (
    ![IDS_ACCOUNT, "https://ids.xidian.edu.cn/authserver/login"].some((url) =>
      browserCookiesForUrl(client.session, url, now).some((cookie) => cookie.value.length > 0),
    )
  )
    return { status: "expired" };
  const response = await client.request(IDS_ACCOUNT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "",
  });
  if (!response.ok) throw serviceError();
  const body = await response.text();
  if (isPrimaryLoginPage(response.url, body)) return { status: "expired" };
  const target = parseUrl(response.url);
  if (
    target.origin !== "https://ids.xidian.edu.cn" ||
    target.path !== "/personalInfo/accountSecurity/accountSetting"
  )
    throw serviceError();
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
    !String(accountId).trim() ||
    String(accountId).trim() === "0" ||
    String(accountId).length > 128
  )
    throw serviceError();
  return {
    status: "authenticated",
    accountId: String(accountId).trim(),
    checkedAt: new Date(ctx.now()).toISOString(),
  };
}

// Publish the root last. If a deletion fails, the old subject marker remains
// and the next verification can repeat the cleanup safely.
export async function publishIdsSession(ctx, session) {
  for (const key of ["ehall", "yjspt", "card", "library", "energy"])
    await ctx.credentials.delete(key, { namespace: "xidian.auth" });
  await saveSession(ctx, "ids", session);
}
