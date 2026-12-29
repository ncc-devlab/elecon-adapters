/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { idsHttpDeviceDataset } from "./errors.js";
import { serviceError } from "./service_session.js";
import { browserCookiesForUrl, isPrimaryLoginPage, parseUrl, saveSession } from "./session.js";

const IDS_ACCOUNT = "https://ids.xidian.edu.cn/personalInfo/accountSecurity/accountSetting";
const FINGERPRINT = /^[A-F0-9]{32}$/;

export function normalizeIdsFingerprint(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return FINGERPRINT.test(normalized) ? normalized : null;
}

export function normalizeIdsUserAgent(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 512 && !/[\r\n\0]/.test(trimmed) ? trimmed : null;
}

export async function readHttpDevice(ctx) {
  if (!ctx?.storage) return null;
  try {
    return (await idsHttpDeviceDataset.get(ctx, "device")) ?? null;
  } catch (error) {
    if (error?.code === "data_not_declared") return null;
    throw error;
  }
}

export async function saveHttpDevice(ctx, device, subject) {
  const fingerprint = normalizeIdsFingerprint(device?.fingerprint);
  if (
    !fingerprint ||
    typeof subject !== "string" ||
    !subject ||
    subject.length > 128 ||
    (device.subject && device.subject !== subject)
  )
    return;
  const username =
    typeof device.username === "string" && device.username && device.username.length <= 128
      ? device.username
      : subject;
  const userAgent = normalizeIdsUserAgent(device.userAgent);
  if (!ctx?.storage) return;
  try {
    await idsHttpDeviceDataset.set(ctx, "device", {
      username,
      subject,
      fingerprint,
      ...(userAgent ? { userAgent } : {}),
    });
  } catch (error) {
    // Read-only capabilities with an embedded web fallback do not lock ids-http-device.
    if (error?.code !== "data_not_declared") throw error;
  }
}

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
