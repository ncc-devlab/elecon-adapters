/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { parseUrl, resolveUrl } from "./session.js";

const ORIGIN = "https://faculty.xidian.edu.cn";
const MAX_PHOTO = 512 * 1024;
const MAX_PAGE = 2560 * 1024;

function photoUrl(value) {
  if (typeof value !== "string" || !value || value.length > 2048) return null;
  try {
    const url = parseUrl(resolveUrl(value, `${ORIGIN}/`));
    if (
      ![ORIGIN, "http://faculty.xidian.edu.cn"].includes(url.origin) ||
      !/^\/_resource\/fileshow\/[A-Za-z0-9_.-]+$/.test(url.path)
    )
      return null;
    return `${ORIGIN}${url.path}${url.query}`;
  } catch {
    return null;
  }
}

function imageType(bytes) {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v))
    return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    [82, 73, 70, 70].every((v, i) => bytes[i] === v) &&
    [87, 69, 66, 80].every((v, i) => bytes[i + 8] === v)
  )
    return "image/webp";
  return null;
}

function base64(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    chunks.push(
      alphabet[n >>> 18] +
        alphabet[(n >>> 12) & 63] +
        (i + 1 < bytes.length ? alphabet[(n >>> 6) & 63] : "=") +
        (i + 2 < bytes.length ? alphabet[n & 63] : "="),
    );
  }
  return chunks.join("");
}

/** Optional public images, bounded independently from the search text. */
export async function facultyPhotos(ctx, rows, items) {
  const urls = rows.map((row) => photoUrl(row.picUrl));
  const loaded = new Map();
  let requests = Math.min(20, ctx.budget ? (await ctx.budget.remaining()).requests : 19);
  let outputBytes = 0;
  for (const [index, url] of urls.entries()) {
    if (!url) continue;
    if (!loaded.has(url) && requests > 0 && outputBytes < MAX_PAGE) {
      requests--;
      loaded.set(url, null);
      try {
        const response = await ctx.fetch(url, { redirect: "error", headers: {} });
        if (!response.ok) continue;
        const declaredSize = Number(response.headers.get("content-length"));
        if (declaredSize > Math.min(MAX_PHOTO, MAX_PAGE - outputBytes)) continue;
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!bytes.length || bytes.length > MAX_PHOTO || bytes.length > MAX_PAGE - outputBytes) continue;
        const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        if (!mime || mime !== imageType(bytes)) continue;
        loaded.set(url, { size: bytes.length, photo: `data:${mime};base64,${base64(bytes)}` });
      } catch (error) {
        if (
          error?.code === "invocation_cancelled" ||
          error?.code === "input_cancelled" ||
          error?.code?.endsWith("_limit") ||
          error?.code === "wall_timeout"
        )
          throw error;
      }
    }
    const image = loaded.get(url);
    // Repeated images still consume output bytes for each teacher record.
    if (image && outputBytes + image.size <= MAX_PAGE) {
      items[index].photo = image.photo;
      outputBytes += image.size;
    }
  }
}
