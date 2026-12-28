/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Chaoxing CloudDisk (`pan-yz.chaoxing.com`) protocol adaptation for Elecon
// package page (`assets/clouddisk.html`). Supports browse/search/capacity/recycle
// reads via `page.query`, and foreground user-gesture management/upload/download/
// preview via `page.action` + path-opaque host `ctx.ui.pickFile` / `ctx.files`.

import { bytesToHex, md5, utf8ToBytes } from "elecon:crypto";
import {
  browserCookiesForUrl,
  cookieHeader,
  encodeForm,
  mergeCookies,
  parseSetCookie,
  parseUrl,
} from "elecon:net";
import { errors } from "@elecon/sdk";
import { chaoxingClient } from "./account.js";
import { serviceError } from "./service_session.js";

export const PAN_ORIGIN = "https://pan-yz.chaoxing.com";
export const CLDISK_ORIGIN = "https://pan-yz.cldisk.com";
export const MOOC_ORIGIN = "https://mooc1.chaoxing.com";
const SITE_SCOPE = { allowedSites: ["xidian.edu.cn", "chaoxing.com"] };
const MAX_SAFE_INT_STR = "9007199254740991";
const CRC_THRESHOLD = 1024 * 1024;
const CRC_SAMPLE = 512 * 1024;
const SHARED_ROOT_ID = "-1000";
const MIME_BY_EXT = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  xml: "application/xml",
  html: "text/html",
  htm: "text/html",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
  tar: "application/x-tar",
  gz: "application/gzip",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};
const PREVIEW_ORIGINS = [
  PAN_ORIGIN,
  CLDISK_ORIGIN,
  MOOC_ORIGIN,
  "https://s3.ananas.chaoxing.com",
  "https://d0.ananas.chaoxing.com",
  "https://cs-ans.chaoxing.com",
];

function str(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function parseJsonInput(raw) {
  if (!raw || typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {}
  throw serviceError("input_invalid_request");
}

function cleanPageNumber(value, fallback = 1, max = 500) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}

function cleanPageSize(value, fallback = 50, max = 100) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}

function cleanId(value) {
  const s = str(value);
  if (!s) return "";
  if (s.length > 128 || /[\s,/?#&\\]|\p{Cc}/u.test(s)) {
    throw serviceError("input_invalid_request");
  }
  return s;
}

function cleanIdList(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
    throw serviceError("input_invalid_request");
  }
  const ids = [...new Set(raw.map(cleanId).filter(Boolean))];
  if (ids.length === 0) throw serviceError("input_invalid_request");
  return ids;
}

function cleanName(raw) {
  const name = str(raw).replace(/\p{Cc}/gu, "");
  if (!name || name.length > 128 || /[/\\]/.test(name)) {
    throw serviceError("input_invalid_request");
  }
  return name;
}

/** Sanitizes an existing remote filename for download/preview instead of failing on long or slash-containing names. */
export function sanitizeRemoteFilename(raw, fallback = "download.bin") {
  const cleaned = str(raw)
    .replace(/\p{Cc}/gu, "")
    .replace(/[/\\]+/g, "_")
    .replace(/^\.+/, "")
    .trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 128) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  if (dot > 0 && dot < cleaned.length - 1 && cleaned.length - dot <= 16) {
    const ext = cleaned.slice(dot);
    return `${cleaned.slice(0, 128 - ext.length)}${ext}`;
  }
  return cleaned.slice(0, 128);
}

function isAuthLoginUrl(rawUrl) {
  const target = str(rawUrl).toLowerCase();
  if (!target) return false;
  return (
    target.includes("passport2.chaoxing.com") ||
    target.includes("ids.xidian.edu.cn") ||
    /\/login\b/.test(target)
  );
}

function isAuthRedirect(response) {
  if (
    response.status !== 301 &&
    response.status !== 302 &&
    response.status !== 303 &&
    response.status !== 307 &&
    response.status !== 308
  ) {
    return false;
  }
  return isAuthLoginUrl(response.headers?.get?.("location"));
}

function panUrl(path, query = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null) params.set(k, String(v));
  }
  const qs = params.toString();
  return `${PAN_ORIGIN}${path}${qs ? `?${qs}` : ""}`;
}

/** Normalizes and validates a Chaoxing / Cldisk transfer URL (HTTPS only). */
export function normalizeTransferUrl(rawUrl) {
  const text = str(rawUrl);
  if (!text) return null;
  let parsed;
  try {
    parsed = parseUrl(text);
  } catch {
    return null;
  }
  const host = String(parsed.host || "").toLowerCase();
  const allowedHost = host.endsWith(".chaoxing.com") || host.endsWith(".cldisk.com");
  if (!allowedHost) return null;
  if (parsed.scheme === "http") {
    return text.replace(/^http:\/\//i, "https://");
  }
  if (parsed.scheme !== "https") return null;
  return text;
}

/** Extracts normalized Chaoxing CloudDisk item preserving both `resid` and `objectId`. */
export function normalizeCloudItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  // Prefer string ID forms first: Chaoxing 64-bit integer `resid` values exceed
  // Number.MAX_SAFE_INTEGER and lose low digits if parsed as IEEE-754 numbers.
  const resid = str(raw.residstr ?? raw.resIdStr ?? raw.resid ?? raw.resId ?? raw.id);
  const objectId = str(raw.objectId ?? raw.objectid);
  const name = str(raw.name ?? raw.filename) || (resid ? `#${resid}` : "");
  if (!resid && !objectId && !name) return null;

  const restype = str(raw.restype);
  const shareInfo = raw.shareInfo && typeof raw.shareInfo === "object" ? raw.shareInfo : null;
  const shareType = str(shareInfo?.type);
  let isFolder = false;
  if (raw.isfile !== undefined && raw.isfile !== null && raw.isfile !== "") {
    isFolder = !(raw.isfile === true || raw.isfile === 1 || raw.isfile === "1" || raw.isfile === "true");
  } else if (raw.isFile !== undefined && raw.isFile !== null && raw.isFile !== "") {
    isFolder = !(raw.isFile === true || raw.isFile === 1 || raw.isFile === "1" || raw.isFile === "true");
  } else if (
    raw.type === 2 ||
    restype.toLowerCase().includes("folder") ||
    shareType.toLowerCase().includes("folder")
  ) {
    isFolder = true;
  } else {
    isFolder = !objectId && (raw.size === undefined || raw.size === null || Number(raw.size) === 0);
  }

  const rawSize = Number(raw.size ?? raw.length ?? 0);
  const size = !isFolder && Number.isFinite(rawSize) && rawSize >= 0 ? Math.trunc(rawSize) : 0;

  let suffix = str(raw.suffix ?? raw.filetype)
    .replace(/^\./, "")
    .toLowerCase();
  if (!suffix && !isFolder) {
    const dot = name.lastIndexOf(".");
    if (dot > 0 && dot < name.length - 1) {
      suffix = name
        .slice(dot + 1)
        .toLowerCase()
        .slice(0, 16);
    }
  }

  const rawTime =
    raw.modifyDate ?? raw.uploadDate ?? raw.modifyTime ?? raw.createTime ?? raw.creattime ?? raw.deltime;
  let modifiedAt = "";
  if (typeof rawTime === "number" && Number.isFinite(rawTime) && rawTime > 0) {
    const ms = rawTime > 1e12 ? rawTime : rawTime * 1000;
    modifiedAt = new Date(ms).toISOString();
  } else if (typeof rawTime === "string" && rawTime.trim()) {
    const num = Number(rawTime.trim());
    if (Number.isFinite(num) && num > 1e9) {
      const ms = num > 1e12 ? num : num * 1000;
      modifiedAt = new Date(ms).toISOString();
    } else {
      modifiedAt = rawTime.trim().slice(0, 40);
    }
  }

  const shareId = str(
    shareInfo?.shareid ?? shareInfo?.shareId ?? shareInfo?.rw?.shareid ?? shareInfo?.rw?.shareId,
  );
  const isSharedFolder =
    isFolder &&
    Boolean(shareId) &&
    (restype === "RES_TYPE_YUNPAN_SHARED_RWFOLDER" || shareType === "SHARE_FOLDER_RW");
  const shareOwner = str(shareInfo?.owner);

  return {
    resid,
    objectId,
    name: name.slice(0, 200),
    isFolder,
    size,
    suffix: isFolder ? "" : suffix,
    modifiedAt,
    forbidDownload: Boolean(raw.forbidDownload),
    parentId: str(raw.parentId ?? raw.pntid ?? raw.fldid),
    ...(isSharedFolder ? { shareId } : {}),
    ...(isSharedFolder && shareOwner ? { shareOwner } : {}),
  };
}

function extractItemArray(payload) {
  const candidates = [
    payload?.data,
    payload?.list,
    payload?.data?.list,
    payload?.data?.data,
    payload?.data?.files,
    payload?.files,
  ];
  for (const list of candidates) {
    if (Array.isArray(list)) {
      return list.map(normalizeCloudItem).filter(Boolean);
    }
  }
  return [];
}

function isTokenExpiredPayload(payload) {
  if (!payload || typeof payload !== "object") return false;
  if (payload.code === 401 || payload.code === -1001) return true;
  if (payload.result === false) {
    const msg = str(payload.msg).toLowerCase();
    if (/token|login|登录|失效|过期|unauthorized/.test(msg)) return true;
  }
  return false;
}

/**
 * Quotes standalone JSON integer values exceeding Number.MAX_SAFE_INTEGER
 * outside string literals so 64-bit Chaoxing IDs (`resid`, `curDir`, `root`,
 * `shareid`, etc.) survive JSON.parse without IEEE-754 rounding.
 */
export function quoteUnsafeJsonIntegers(text) {
  if (typeof text !== "string" || text.length < MAX_SAFE_INT_STR.length) return text;
  const len = text.length;
  const parts = [];
  let last = 0;
  let inString = false;
  let escaped = false;
  let prevNonWs = "";
  for (let i = 0; i < len; ) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
        prevNonWs = '"';
      }
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      i++;
      continue;
    }
    if (
      (ch === "-" || (ch >= "0" && ch <= "9")) &&
      (prevNonWs === ":" || prevNonWs === "[" || prevNonWs === "," || prevNonWs === "")
    ) {
      let j = i;
      if (ch === "-") j++;
      const digitStart = j;
      while (j < len && text[j] >= "0" && text[j] <= "9") j++;
      const digitEnd = j;
      let isFloat = false;
      if (j < len && text[j] === ".") {
        isFloat = true;
        j++;
        while (j < len && text[j] >= "0" && text[j] <= "9") j++;
      }
      if (j < len && (text[j] === "e" || text[j] === "E")) {
        isFloat = true;
        j++;
        if (j < len && (text[j] === "+" || text[j] === "-")) j++;
        while (j < len && text[j] >= "0" && text[j] <= "9") j++;
      }
      const digits = text.slice(digitStart, digitEnd);
      const unsafeInt =
        !isFloat &&
        digits.length > 0 &&
        (digits.length > MAX_SAFE_INT_STR.length ||
          (digits.length === MAX_SAFE_INT_STR.length && digits > MAX_SAFE_INT_STR));
      if (unsafeInt) {
        parts.push(text.slice(last, i), '"', text.slice(i, j), '"');
        last = j;
        prevNonWs = '"';
      } else {
        prevNonWs = text[j - 1];
      }
      i = j;
      continue;
    }
    if (ch !== " " && ch !== "\t" && ch !== "\r" && ch !== "\n") {
      prevNonWs = ch;
    }
    i++;
  }
  if (parts.length === 0) return text;
  parts.push(text.slice(last));
  return parts.join("");
}

function parsePanJsonSoft(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  try {
    const parsed = JSON.parse(quoteUnsafeJsonIntegers(text));
    if (parsed && typeof parsed === "object") return parsed;
  } catch {}
  return null;
}

export function parsePanJson(text) {
  const parsed = parsePanJsonSoft(text);
  if (parsed) return parsed;
  throw serviceError();
}

function inferMimeType(filename, rawMime) {
  const clean = str(rawMime).split(";")[0].trim().toLowerCase();
  if (clean && clean !== "application/octet-stream") return clean;
  const dot = str(filename).lastIndexOf(".");
  if (dot > 0 && dot < filename.length - 1) {
    const ext = filename.slice(dot + 1).toLowerCase();
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  }
  return "application/octet-stream";
}

/**
 * Computes Chaoxing's CloudDisk fast-upload CRC (MD5-variant from APK `clouddisk.a.b`):
 * - `size <= 1 MiB`: MD5(fullBytes || asciiHex(size))
 * - `size > 1 MiB`: MD5(first512KiB || last512KiB || asciiHex(size))
 */
export async function computeChaoxingCrc(ctx, handleId, size) {
  if (typeof ctx.files?.readSlice !== "function") return null;
  if (!Number.isSafeInteger(size) || size <= 0) return null;
  try {
    const hasher = md5.create();
    if (size > CRC_THRESHOLD) {
      const head = await ctx.files.readSlice(handleId, { offset: 0, length: CRC_SAMPLE });
      const tail = await ctx.files.readSlice(handleId, {
        offset: size - CRC_SAMPLE,
        length: CRC_SAMPLE,
      });
      if (!(head instanceof Uint8Array) || head.byteLength !== CRC_SAMPLE) return null;
      if (!(tail instanceof Uint8Array) || tail.byteLength !== CRC_SAMPLE) return null;
      hasher.update(head);
      hasher.update(tail);
    } else {
      const full = await ctx.files.readSlice(handleId, { offset: 0, length: size });
      if (!(full instanceof Uint8Array) || full.byteLength !== size) return null;
      hasher.update(full);
    }
    hasher.update(utf8ToBytes(size.toString(16)));
    return bytesToHex(hasher.digest());
  } catch {
    return null;
  }
}

function panCookieHeader(client, url, now) {
  const direct = cookieHeader(client, url, now, SITE_SCOPE);
  if (direct) return direct;
  try {
    if (parseUrl(url).origin === PAN_ORIGIN) {
      // Android WebView browser login captures `.chaoxing.com` cookies with
      // `pathKnown: false` against `/api/token/uservalid`. Reuse only on PAN_ORIGIN.
      return cookieHeader(client, `${PAN_ORIGIN}/api/token/uservalid`, now, SITE_SCOPE);
    }
  } catch {}
  return "";
}

async function panRequest(ctx, client, url, init = {}) {
  const now = ctx.now();
  const cookie = panCookieHeader(client, url, now);
  const method = (init.method || "GET").toUpperCase();
  const response = await ctx.fetch(url, {
    method,
    redirect: "manual",
    headers: {
      ...(init.headers || {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(init.body === undefined ? {} : { body: init.body }),
  });
  const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  const received = setCookies.map((line) => parseSetCookie(line, url, ctx.now(), SITE_SCOPE)).filter(Boolean);
  if (received.length) {
    client.cookies = mergeCookies(client.cookies, received, SITE_SCOPE).filter(
      (c) => c.expiresDate == null || c.expiresDate > ctx.now(),
    );
    if (client.accountId) await client.save({ id: client.accountId, label: client.accountLabel });
  }
  const isRedirect =
    response.status === 301 ||
    response.status === 302 ||
    response.status === 303 ||
    response.status === 307 ||
    response.status === 308;
  if (isRedirect && isAuthRedirect(response)) {
    throw errors.authRequired({
      account: "chaoxing",
      session: "chaoxing/web",
      reason: "clouddisk_http_auth",
    });
  }
  if (isRedirect && init.redirect === "error") {
    throw serviceError();
  }
  return response;
}

export async function fetchPanToken(ctx, client) {
  // Backwards-compatible call signature for unit tests passing `(client)` only.
  const activeClient = client ?? ctx;
  const response = client
    ? await panRequest(ctx, activeClient, panUrl("/api/token/uservalid"), {
        method: "GET",
        headers: { Referer: `${PAN_ORIGIN}/` },
      })
    : await activeClient.request(panUrl("/api/token/uservalid"), {
        method: "GET",
        headers: { Referer: `${PAN_ORIGIN}/` },
      });
  if (
    response.status === 401 ||
    response.status === 403 ||
    isAuthRedirect(response) ||
    isAuthLoginUrl(response.url)
  ) {
    throw errors.authRequired({
      account: "chaoxing",
      session: "chaoxing/web",
      reason: "clouddisk_http_auth",
    });
  }
  if (!response.ok) throw serviceError();
  const payload = parsePanJson(await response.text());
  const token = str(payload._token ?? payload.token);
  if (payload.result !== true || !token) {
    throw errors.authRequired({
      account: "chaoxing",
      session: "chaoxing/web",
      reason: "clouddisk_token_invalid",
    });
  }
  return token;
}

async function panGet(ctx, client, path, query, tokenRef, { idempotent = true } = {}) {
  const runOnce = async () => {
    const url = panUrl(path, { ...query, _token: tokenRef.value });
    const response = await panRequest(ctx, client, url, {
      method: "GET",
      headers: { Referer: `${PAN_ORIGIN}/` },
    });
    if (
      response.status === 401 ||
      response.status === 403 ||
      isAuthRedirect(response) ||
      isAuthLoginUrl(response.url)
    ) {
      throw errors.authRequired({
        account: "chaoxing",
        session: "chaoxing/web",
        reason: "clouddisk_http_auth",
      });
    }
    if (!response.ok) throw serviceError();
    return parsePanJson(await response.text());
  };
  const payload = await runOnce();
  if (idempotent && isTokenExpiredPayload(payload)) {
    tokenRef.value = await fetchPanToken(ctx, client);
    return await runOnce();
  }
  return payload;
}

async function panPost(ctx, client, path, fields, token) {
  const url = panUrl(path, { _token: token });
  const response = await panRequest(ctx, client, url, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: `${PAN_ORIGIN}/`,
    },
    body: encodeForm(fields),
  });
  if (
    response.status === 401 ||
    response.status === 403 ||
    isAuthRedirect(response) ||
    isAuthLoginUrl(response.url)
  ) {
    throw errors.authRequired({
      account: "chaoxing",
      session: "chaoxing/web",
      reason: "clouddisk_http_auth",
    });
  }
  if (!response.ok) throw serviceError();
  return parsePanJson(await response.text());
}

async function fetchCapacitySoft(ctx, client, puid, tokenRef) {
  try {
    const payload = await panGet(ctx, client, "/api/info", { puid }, tokenRef, { idempotent: true });
    const data = payload?.data;
    if (!data || typeof data !== "object") return null;
    const used = Number(data.usedsize ?? data.usedSize ?? 0);
    const total = Number(data.disksize ?? data.diskSize ?? data.totalSize ?? 0);
    const rootId = str(data.root ?? data.froot);
    return {
      usedBytes: Number.isFinite(used) && used >= 0 ? Math.trunc(used) : 0,
      totalBytes: Number.isFinite(total) && total >= 0 ? Math.trunc(total) : 0,
      ...(rootId ? { rootId } : {}),
    };
  } catch {
    return null;
  }
}

async function resolveRootDirId(ctx, client, puid, tokenRef) {
  try {
    const payload = await panGet(
      ctx,
      client,
      "/api/getMyDirAndFiles",
      { puid, fldid: "", page: 1, size: 1, addrec: 0, showCollect: 1 },
      tokenRef,
      { idempotent: true },
    );
    const curDir = str(payload?.curDir);
    if (curDir) return curDir;
  } catch (error) {
    if (error?.code === "authentication_required") throw error;
  }
  const cap = await fetchCapacitySoft(ctx, client, puid, tokenRef);
  return cap?.rootId || "0";
}

function extractDownloadUrlFromPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  const directCandidates = [
    payload.url,
    payload.download,
    payload.downUrl,
    payload.data?.downUrl,
    payload.data?.download,
    payload.data?.url,
  ];
  for (const candidate of directCandidates) {
    const normalized = normalizeTransferUrl(candidate);
    if (normalized) return normalized;
  }
  const list = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.list) ? payload.list : null;
  if (list) {
    for (const item of list) {
      const normalized = normalizeTransferUrl(item?.download ?? item?.downUrl ?? item?.url);
      if (normalized) return normalized;
    }
  }
  return null;
}

async function resolveDownloadUrl(ctx, client, puid, tokenRef, { resid, objectId, shareId, shareOwner }) {
  if (shareId && (resid || objectId)) {
    try {
      const payload = await panGet(
        ctx,
        client,
        "/api/share/downloadUrl",
        {
          puid,
          sarepuid: shareOwner || puid,
          objectid: objectId || "",
          fleid: resid || "",
        },
        tokenRef,
        { idempotent: true },
      );
      const found = extractDownloadUrlFromPayload(payload);
      if (found) return found;
    } catch (error) {
      if (error?.code === "authentication_required") throw error;
    }
  }
  if (resid) {
    try {
      const payload = await panGet(ctx, client, "/api/getDownloadUrl", { puid, fleid: resid }, tokenRef, {
        idempotent: true,
      });
      const found = extractDownloadUrlFromPayload(payload);
      if (found) return found;
    } catch (error) {
      if (error?.code === "authentication_required") throw error;
    }
  }
  if (objectId) {
    try {
      const payload = await panGet(
        ctx,
        client,
        "/api/objectid2DownloadUrl",
        { puid, objectid: objectId },
        tokenRef,
        { idempotent: true },
      );
      const found = extractDownloadUrlFromPayload(payload);
      if (found) return found;
    } catch (error) {
      if (error?.code === "authentication_required") throw error;
    }
    const refreshed = await refreshUrlFromExtInfo(ctx, client, puid, tokenRef, { resid, objectId });
    if (refreshed) return refreshed;
    try {
      const response = await client.request(`${MOOC_ORIGIN}/ananas/status/${encodeURIComponent(objectId)}`, {
        method: "GET",
        headers: { Referer: `${MOOC_ORIGIN}/` },
      });
      if (response.ok) {
        const found = extractDownloadUrlFromPayload(parsePanJson(await response.text()));
        if (found) return found;
      }
    } catch {}
  }
  return null;
}

async function refreshUrlFromExtInfo(ctx, client, puid, tokenRef, { resid, objectId }) {
  try {
    const payload = await panGet(
      ctx,
      client,
      "/api/extfilesInfo",
      {
        puid,
        ...(resid ? { resids: resid } : {}),
        ...(objectId ? { objectId } : {}),
      },
      tokenRef,
      { idempotent: true },
    );
    return extractDownloadUrlFromPayload(payload);
  } catch (error) {
    if (error?.code === "authentication_required") throw error;
    return null;
  }
}

function buildPageResponse(payload, { page, size, items, extra = {} }) {
  const totalCountRaw = Number(payload?.totalCount ?? payload?.total ?? payload?.data?.totalCount);
  const totalPageRaw = Number(payload?.totalPage ?? payload?.data?.totalPage);
  const totalCount = Number.isFinite(totalCountRaw) && totalCountRaw >= 0 ? Math.trunc(totalCountRaw) : null;
  const totalPage = Number.isFinite(totalPageRaw) && totalPageRaw >= 0 ? Math.trunc(totalPageRaw) : null;
  const hasMore =
    totalPage !== null
      ? page < totalPage
      : totalCount !== null
        ? page * size < totalCount
        : items.length >= size;
  return {
    page,
    size,
    ...(totalCount !== null ? { totalCount } : {}),
    hasMore,
    items,
    ...extra,
  };
}

function assertQueryPayloadOk(payload) {
  if (payload.result !== false) return;
  if (isTokenExpiredPayload(payload)) {
    throw errors.authRequired({
      account: "chaoxing",
      session: "chaoxing/web",
      reason: "clouddisk_token_invalid",
    });
  }
  throw serviceError();
}

/** Read-only CloudDisk queries dispatched through `page.query`. */
export async function runCloudDiskPageQuery(ctx, params = {}) {
  const queryName = str(params.query);
  if (!queryName.startsWith("clouddisk.")) {
    throw serviceError("input_invalid_request");
  }
  const input = parseJsonInput(params.input);
  const { client, account } = await chaoxingClient(ctx);
  const puid = account.id;
  const tokenRef = { value: await fetchPanToken(ctx, client) };

  if (queryName === "clouddisk.list") {
    const fldid = cleanId(input.fldid);
    const shareId = cleanId(input.shareId);
    const page = cleanPageNumber(input.page, 1);
    const size = cleanPageSize(input.size, 50);
    const includeInfo = Boolean(input.includeInfo);
    const capacity = includeInfo ? await fetchCapacitySoft(ctx, client, puid, tokenRef) : null;

    if (fldid === SHARED_ROOT_ID) {
      const payload = await panGet(ctx, client, "/api/getSharedDirAndFiles", { fldid: "0", puid }, tokenRef, {
        idempotent: true,
      });
      assertQueryPayloadOk(payload);
      const items = extractItemArray(payload).sort((a, b) => Number(b.isFolder) - Number(a.isFolder));
      return {
        data: buildPageResponse(payload, {
          page: 1,
          size: Math.max(size, items.length || 1),
          items,
          extra: {
            fldid,
            hasMore: false,
            ...(capacity ? { capacity } : {}),
            accountLabel: account.label || "",
          },
        }),
      };
    }

    if (shareId) {
      const payload = await panGet(
        ctx,
        client,
        "/api/share/content",
        { showCollect: 1, puid, shareid: shareId, fldid, size, page },
        tokenRef,
        { idempotent: true },
      );
      assertQueryPayloadOk(payload);
      const inheritedOwner = str(payload?.shareInfo?.owner);
      const items = extractItemArray(payload)
        .map((item) =>
          item.isFolder && !item.shareId
            ? {
                ...item,
                shareId,
                ...(inheritedOwner && !item.shareOwner ? { shareOwner: inheritedOwner } : {}),
              }
            : item,
        )
        .sort((a, b) => Number(b.isFolder) - Number(a.isFolder));
      return {
        data: buildPageResponse(payload, {
          page,
          size,
          items,
          extra: {
            fldid,
            shareId,
            ...(inheritedOwner ? { shareOwner: inheritedOwner } : {}),
            ...(capacity ? { capacity } : {}),
            accountLabel: account.label || "",
          },
        }),
      };
    }

    const payload = await panGet(
      ctx,
      client,
      "/api/getMyDirAndFiles",
      {
        puid,
        fldid,
        page,
        size,
        addrec: 0,
        showCollect: 1,
      },
      tokenRef,
      { idempotent: true },
    );
    assertQueryPayloadOk(payload);
    const curDir = str(payload.curDir);
    const items = extractItemArray(payload).sort((a, b) => Number(b.isFolder) - Number(a.isFolder));
    if (
      !fldid &&
      page === 1 &&
      Number(payload.shareCount) > 0 &&
      !items.some((item) => item.resid === SHARED_ROOT_ID)
    ) {
      items.unshift({
        resid: SHARED_ROOT_ID,
        objectId: "",
        name: "分享给我的",
        isFolder: true,
        size: 0,
        suffix: "",
        modifiedAt: "",
        forbidDownload: false,
        parentId: curDir || "0",
        isSharedRoot: true,
      });
    }
    return {
      data: buildPageResponse(payload, {
        page,
        size,
        items,
        extra: {
          fldid,
          ...(curDir ? { curDir } : {}),
          ...(capacity ? { capacity } : {}),
          accountLabel: account.label || "",
        },
      }),
    };
  }

  if (queryName === "clouddisk.dirs") {
    const fldid = cleanId(input.fldid);
    const shareId = cleanId(input.shareId);
    const page = cleanPageNumber(input.page, 1);
    const size = cleanPageSize(input.size, 50);
    const payload = shareId
      ? await panGet(
          ctx,
          client,
          "/api/share/getDirs",
          { puid, shareid: shareId, fldid, page, size },
          tokenRef,
          {
            idempotent: true,
          },
        )
      : await panGet(ctx, client, "/api/getDirs", { puid, fldid, page, size }, tokenRef, {
          idempotent: true,
        });
    assertQueryPayloadOk(payload);
    const items = extractItemArray(payload).map((item) => ({ ...item, isFolder: true }));
    return {
      data: buildPageResponse(payload, {
        page,
        size,
        items,
        extra: { fldid, ...(shareId ? { shareId } : {}) },
      }),
    };
  }

  if (queryName === "clouddisk.search") {
    const kw = str(input.kw).replace(/\p{Cc}/gu, "");
    if (!kw || kw.length > 100) throw serviceError("input_invalid_request");
    const fldid = cleanId(input.fldid);
    const shareId = cleanId(input.shareId);
    const page = cleanPageNumber(input.page, 1);
    const size = cleanPageSize(input.size, 50);
    const payload = shareId
      ? await panGet(
          ctx,
          client,
          "/api/share/searchByName",
          { puid, kw, shareid: shareId, size, page, fldid, showCollect: 1 },
          tokenRef,
          { idempotent: true },
        )
      : await panGet(
          ctx,
          client,
          "/api/searchByName",
          { puid, kw, size, page, fldid, showCollect: 1 },
          tokenRef,
          { idempotent: true },
        );
    assertQueryPayloadOk(payload);
    const items = extractItemArray(payload).sort((a, b) => Number(b.isFolder) - Number(a.isFolder));
    return {
      data: buildPageResponse(payload, {
        page,
        size,
        items,
        extra: { kw, fldid, ...(shareId ? { shareId } : {}) },
      }),
    };
  }

  if (queryName === "clouddisk.recycle.list") {
    const page = cleanPageNumber(input.page, 1);
    const size = cleanPageSize(input.size, 50);
    const payload = await panGet(ctx, client, "/api/recyclebin/list", { puid, page, size }, tokenRef, {
      idempotent: true,
    });
    assertQueryPayloadOk(payload);
    const items = extractItemArray(payload);
    return {
      data: buildPageResponse(payload, { page, size, items }),
    };
  }

  throw serviceError("input_invalid_request");
}

function actionRejected(reason, msg) {
  const cleanMsg = str(msg).slice(0, 160);
  return {
    status: "rejected",
    reason,
    ...(cleanMsg ? { data: { msg: cleanMsg } } : {}),
  };
}

/** Foreground user-gesture CloudDisk actions dispatched through `page.action`. */
export async function runCloudDiskPageAction(ctx, params = {}) {
  const action = str(params.action);
  const input = parseJsonInput(params.input);

  if (action === "clouddisk.login") {
    let account;
    try {
      ({ account } = await chaoxingClient(ctx, { login: false }));
    } catch (error) {
      if (error?.code !== "authentication_required") throw error;
      ({ account } = await chaoxingClient(ctx, { login: true }));
    }
    return {
      status: "succeeded",
      referenceId: account.id,
      data: { accountLabel: account.label || "" },
    };
  }

  if (action === "clouddisk.upload") {
    if (typeof ctx.ui?.pickFile !== "function" || typeof ctx.files?.uploadMultipart !== "function") {
      return { status: "unsupported", reason: "file_transfer_unavailable" };
    }
    const { client, account } = await chaoxingClient(ctx);
    const puid = account.id;
    const picked = await ctx.ui.pickFile();
    if (!picked) return { status: "cancelled" };

    // Fetch a fresh `_token` AFTER the OS file picker returns so it cannot expire
    // while the user browses DocumentsUI / Files.
    const tokenRef = { value: await fetchPanToken(ctx, client) };
    const shareId = cleanId(input.shareId);
    let targetFldId = cleanId(input.fldid);
    if (!targetFldId || targetFldId === SHARED_ROOT_ID) {
      if (targetFldId === SHARED_ROOT_ID) {
        return actionRejected("upload_rejected", "请先进入具体文件夹后再上传");
      }
      targetFldId = cleanId(input.rootDirId) || (await resolveRootDirId(ctx, client, puid, tokenRef)) || "0";
    }

    // Official APK flow (`UploadListActivity.i6` -> `crcStorageStatus` -> `newfle`/`share/newfle`).
    const crc = await computeChaoxingCrc(ctx, picked.handleId, picked.size);
    if (crc) {
      let crcExists = false;
      try {
        const crcRes = await panGet(ctx, client, "/api/crcStorageStatus", { puid, crc }, tokenRef, {
          idempotent: true,
        });
        crcExists = crcRes?.exist === true;
      } catch (error) {
        if (error?.code === "authentication_required" || errors.isCancelled(error)) {
          throw error;
        }
        // Best-effort read-only CRC lookup failure: safe to fall back to multipart upload.
      }
      if (crcExists) {
        // `newfle` is a write operation: never swallow timeouts, cancellations, or
        // unknown transport outcomes and silently replay via multipart upload (ADR-139 / B4).
        const fastPayload = shareId
          ? await panPost(
              ctx,
              client,
              "/api/share/newfle",
              {
                puid,
                shareid: shareId,
                crc,
                fs: String(picked.size),
                fn: picked.name,
                fldid: targetFldId,
              },
              tokenRef.value,
            )
          : await panPost(
              ctx,
              client,
              "/api/newfle",
              {
                puid,
                fs: String(picked.size),
                fndest: picked.name,
                fnorigin: picked.name,
                date: String(ctx.now()),
                crc,
                fldid: targetFldId,
              },
              tokenRef.value,
            );
        if (fastPayload?.result === true) {
          const rawFast =
            fastPayload.data && typeof fastPayload.data === "object" ? fastPayload.data : fastPayload;
          const uploaded = normalizeCloudItem({
            name: picked.name,
            size: picked.size,
            isfile: true,
            ...(rawFast && typeof rawFast === "object" ? rawFast : {}),
          });
          const refId = uploaded?.resid || uploaded?.objectId || undefined;
          return {
            status: "succeeded",
            ...(refId ? { referenceId: refId } : {}),
            data: { file: uploaded, fastUploaded: true },
          };
        }
        // Explicit server rejection (`result === false`): server confirmed no file was created;
        // safe to fall back to direct multipart upload.
      }
    }

    // Official APK multipart contract (`kf.b.b` / `kf.b.p` + `kf.d` interceptor):
    // ONLY `_token` in URL query; `file`, `fldid`, `puid` (+ `shareid`) in multipart body.
    const uploadUrl = panUrl(shareId ? "/upload/share" : "/upload/uploadfile", {
      _token: tokenRef.value,
    });
    const cookie = panCookieHeader(client, uploadUrl, ctx.now());
    const headers = {
      Referer: `${PAN_ORIGIN}/`,
      ...(cookie ? { Cookie: cookie } : {}),
    };
    const fields = shareId ? { fldid: targetFldId, puid, shareid: shareId } : { fldid: targetFldId, puid };
    const response = await ctx.files.uploadMultipart({
      handleId: picked.handleId,
      url: uploadUrl,
      method: "POST",
      fieldName: "file",
      fields,
      headers,
      filename: picked.name,
      contentType: inferMimeType(picked.name, picked.mimeType),
    });
    if (response.status === 401 || response.status === 403) {
      throw errors.authRequired({
        account: "chaoxing",
        session: "chaoxing/web",
        reason: "clouddisk_upload_auth",
      });
    }
    const rawText = await response.text();
    const payload = parsePanJsonSoft(rawText);
    if (!response.ok) {
      return actionRejected("upload_failed", payload?.msg || `HTTP ${response.status}`);
    }
    if (!payload) {
      return actionRejected("upload_invalid_response");
    }
    if (payload.result === false) {
      return actionRejected("upload_rejected", payload.msg);
    }
    const rawFile = payload.data && typeof payload.data === "object" ? payload.data : payload;
    const uploaded = normalizeCloudItem({
      name: picked.name,
      size: picked.size,
      isfile: true,
      ...(rawFile && typeof rawFile === "object" ? rawFile : {}),
    });
    const refId = uploaded?.resid || uploaded?.objectId || undefined;
    return {
      status: "succeeded",
      ...(refId ? { referenceId: refId } : {}),
      data: { file: uploaded },
    };
  }

  const { client, account } = await chaoxingClient(ctx);
  const puid = account.id;
  const tokenRef = { value: await fetchPanToken(ctx, client) };

  if (action === "clouddisk.mkdir") {
    const name = cleanName(input.name);
    const shareId = cleanId(input.shareId);
    const pntid = cleanId(input.pntid) || cleanId(input.rootDirId) || "0";
    if (pntid === SHARED_ROOT_ID) {
      return actionRejected("mkdir_rejected", "无法在「分享给我的」根目录创建文件夹");
    }
    const payload = shareId
      ? await panPost(
          ctx,
          client,
          "/api/share/newfld",
          { puid, name, fldid: pntid, shareid: shareId },
          tokenRef.value,
        )
      : await panPost(ctx, client, "/api/newfld", { puid, name, pntid }, tokenRef.value);
    if (payload.result === false) return actionRejected("mkdir_rejected", payload.msg);
    const folder = normalizeCloudItem(payload.data ?? { name, isfile: false });
    const refId = folder?.resid || undefined;
    return {
      status: "succeeded",
      ...(refId ? { referenceId: refId } : {}),
      data: {
        folder: folder ?? {
          resid: "",
          objectId: "",
          name,
          isFolder: true,
          size: 0,
          suffix: "",
          modifiedAt: "",
        },
      },
    };
  }

  if (action === "clouddisk.rename") {
    const resid = cleanId(input.resid);
    if (!resid) throw serviceError("input_invalid_request");
    const name = cleanName(input.name);
    const shareId = cleanId(input.shareId);
    const payload = shareId
      ? await panPost(
          ctx,
          client,
          "/api/share/rename",
          { puid, name, resid, shareid: shareId },
          tokenRef.value,
        )
      : await panPost(ctx, client, "/api/rename", { puid, name, resid }, tokenRef.value);
    if (payload.result === false) return actionRejected("rename_rejected", payload.msg);
    return {
      status: "succeeded",
      referenceId: resid,
      data: { resid, name },
    };
  }

  if (action === "clouddisk.move") {
    const resids = cleanIdList(input.resids);
    const shareId = cleanId(input.shareId);
    const targetFldId = cleanId(input.targetFldId) || cleanId(input.rootDirId) || "0";
    const payload = shareId
      ? await panGet(
          ctx,
          client,
          "/api/share/move",
          { puid, fldid: targetFldId, shareid: shareId, resids: resids.join(",") },
          tokenRef,
          { idempotent: false },
        )
      : await panGet(
          ctx,
          client,
          "/api/move",
          { puid, fldid: targetFldId, resids: resids.join(",") },
          tokenRef,
          { idempotent: false },
        );
    if (payload.result === false) return actionRejected("move_rejected", payload.msg);
    return {
      status: "succeeded",
      data: { moved: resids.length, targetFldId },
    };
  }

  if (action === "clouddisk.delete") {
    const resids = cleanIdList(input.resids);
    const shareId = cleanId(input.shareId);
    const payload = shareId
      ? await panGet(
          ctx,
          client,
          "/api/share/delete",
          { puid, shareid: shareId, resids: resids.join(",") },
          tokenRef,
          { idempotent: false },
        )
      : await panGet(ctx, client, "/api/delete", { puid, resids: resids.join(",") }, tokenRef, {
          idempotent: false,
        });
    if (payload.result === false) return actionRejected("delete_rejected", payload.msg);
    return {
      status: "succeeded",
      data: { deleted: resids.length },
    };
  }

  if (action === "clouddisk.recycle.restore") {
    const resids = cleanIdList(input.resids);
    const payload = await panPost(
      ctx,
      client,
      "/api/recyclebin/restore",
      { puid, resids: resids.join(",") },
      tokenRef.value,
    );
    if (payload.result === false) return actionRejected("restore_rejected", payload.msg);
    return {
      status: "succeeded",
      data: { restored: resids.length },
    };
  }

  if (action === "clouddisk.recycle.delete") {
    const resids = cleanIdList(input.resids);
    const payload = await panPost(
      ctx,
      client,
      "/api/recyclebin/delres",
      { puid, resids: resids.join(",") },
      tokenRef.value,
    );
    if (payload.result === false) return actionRejected("delete_rejected", payload.msg);
    return {
      status: "succeeded",
      data: { deleted: resids.length },
    };
  }

  if (action === "clouddisk.recycle.empty") {
    const payload = await panPost(ctx, client, "/api/recyclebin/empty", { puid }, tokenRef.value);
    if (payload.result === false) return actionRejected("empty_rejected", payload.msg);
    return { status: "succeeded" };
  }

  if (action === "clouddisk.download") {
    if (typeof ctx.files?.downloadFile !== "function") {
      return { status: "unsupported", reason: "file_transfer_unavailable" };
    }
    const resid = cleanId(input.resid);
    const objectId = cleanId(input.objectId);
    const shareId = cleanId(input.shareId);
    const shareOwner = cleanId(input.shareOwner);
    if (!resid && !objectId) throw serviceError("input_invalid_request");
    const filename = sanitizeRemoteFilename(input.name, "download.bin");

    let downloadUrl = await resolveDownloadUrl(ctx, client, puid, tokenRef, {
      resid,
      objectId,
      shareId,
      shareOwner,
    });
    if (!downloadUrl) return actionRejected("download_url_unavailable");

    const buildHeaders = (targetUrl) => {
      const host = String(parseUrl(targetUrl).host || "").toLowerCase();
      const cookie = host.endsWith(".chaoxing.com") ? panCookieHeader(client, targetUrl, ctx.now()) : "";
      return {
        Referer: `${PAN_ORIGIN}/`,
        ...(cookie ? { Cookie: cookie } : {}),
      };
    };

    let outcome = await ctx.files.downloadFile({
      url: downloadUrl,
      filename,
      headers: buildHeaders(downloadUrl),
    });
    // Signed Chaoxing CDN URLs are short-lived; refresh once on 403/410.
    if ((outcome.status === 403 || outcome.status === 410) && objectId) {
      const refreshed = await refreshUrlFromExtInfo(ctx, client, puid, tokenRef, { resid, objectId });
      if (refreshed && refreshed !== downloadUrl) {
        downloadUrl = refreshed;
        outcome = await ctx.files.downloadFile({
          url: downloadUrl,
          filename,
          headers: buildHeaders(downloadUrl),
        });
      }
    }
    if (outcome.saved) {
      const refId = resid || objectId;
      return {
        status: "succeeded",
        ...(refId ? { referenceId: refId } : {}),
        data: { saved: true, bytes: outcome.bytes, filename: outcome.filename },
      };
    }
    if (outcome.status >= 200 && outcome.status < 300) {
      return { status: "cancelled" };
    }
    return actionRejected("download_failed");
  }

  if (action === "clouddisk.preview") {
    const objectId = cleanId(input.objectId);
    if (!objectId) throw serviceError("input_invalid_request");
    if (typeof ctx.browser?.interact !== "function") {
      return { status: "unsupported", reason: "browser_unavailable" };
    }
    const name = sanitizeRemoteFilename(input.name, "文件预览");
    const previewUrl = panUrl("/preview/objectshowpreview.html", {
      puid,
      objectid: objectId,
      fn: name,
    });
    let cookies = browserCookiesForUrl(client, previewUrl, ctx.now());
    if (!cookies.length) {
      cookies = browserCookiesForUrl(client, `${PAN_ORIGIN}/api/token/uservalid`, ctx.now()).map((c) => ({
        ...c,
        path: "/",
      }));
    }
    if (cookies.length) {
      await ctx.browser.setCookies(previewUrl, cookies);
    }
    await ctx.browser.interact({
      url: previewUrl,
      title: name,
      origins: PREVIEW_ORIGINS,
      timeoutMs: 300000,
    });
    return { status: "succeeded", referenceId: objectId };
  }

  return { status: "unsupported", reason: "unknown_action" };
}

export const cloudDiskPageQuery = runCloudDiskPageQuery;
