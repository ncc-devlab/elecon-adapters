import { errors } from "@elecon/sdk";

const ANNOUNCE = "https://app.cs.tsinghua.edu.cn/api/announce";
const MAX_PAGES = 8;
const NOTICE_ID = /^[A-Za-z0-9._-]{1,128}$/;

export const capabilities = {
  async "notice.list"(ctx, params = {}) {
    const { page = 1, size, category } = params;
    if (!Number.isSafeInteger(page) || page < 1 || page === Number.MAX_SAFE_INTEGER) {
      throw errors.invalidInput("notice_page_invalid");
    }
    if (size !== undefined && (!Number.isInteger(size) || size < 1 || size > 100)) {
      throw errors.invalidInput("notice_size_invalid");
    }
    if (category !== undefined && !["admin", "academic", "event", "unknown"].includes(category)) {
      throw errors.invalidInput("notice_category_invalid");
    }
    const result = { page, sourceSystem: "thu-info-app", items: [], hasNext: false };
    if (category && category !== "admin") return result;

    // THU Info accepts page but no size. Without a requested size, retain the
    // source page boundaries. Look ahead for a distinct item, never infer a
    // next page from a full batch alone.
    if (size === undefined) {
      const seen = new Set();
      result.items = await fetchPage(ctx, page, seen);
      if (result.items.length) result.hasNext = (await fetchPage(ctx, page + 1, seen)).length > 0;
      return result;
    }

    result.size = size;
    const offset = (page - 1) * size;
    if (!Number.isSafeInteger(offset)) throw errors.invalidInput("notice_page_invalid");
    let index = 0;
    for await (const item of announcements(ctx)) {
      if (index++ < offset) continue;
      if (result.items.length === size) {
        result.hasNext = true;
        break;
      }
      result.items.push(item);
    }
    return result;
  },

  async "notice.detail"(ctx, params = {}) {
    const id = typeof params.id === "string" ? params.id.trim() : "";
    if (!NOTICE_ID.test(id)) throw errors.invalidInput("notice_invalid_id");
    for await (const item of announcements(ctx)) {
      if (item.id !== id) continue;
      const detail = { id, title: item.title };
      if (item.content) detail.content = item.content;
      return detail;
    }
    throw errors.invalidResponse("notice_missing");
  },
};

async function* announcements(ctx) {
  const seen = new Set();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const items = await fetchPage(ctx, page, seen);
    if (!items.length) return;
    yield* items;
  }
  throw errors.invalidResponse("notice_pagination_limit");
}

async function fetchPage(ctx, page, seen) {
  // Use THU Info's default version when no THU Info client version is known.
  const response = await ctx.fetch(`${ANNOUNCE}?page=${page}&version=0.0.0`, { redirect: "manual" });
  if (response.status >= 300 && response.status < 400) throw errors.networkDenied("notice_redirect");
  if (!response.ok) {
    const retry = Number(response.headers.get("retry-after"));
    throw errors.unavailable({
      reason: "notice_http_failed",
      retryAfter: Number.isInteger(retry) && retry >= 1 && retry <= 86400 ? retry : undefined,
    });
  }
  // Read outside the parser so host cancellation and network errors propagate.
  const body = await response.text();
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    if (/系统维护中|安全校验中|under maintenance/i.test(body)) {
      throw errors.unavailable({ reason: "notice_maintenance" });
    }
    throw errors.invalidResponse("notice_page_changed");
  }
  if (!Array.isArray(data)) throw errors.invalidResponse("notice_page_changed");
  const items = [];
  for (const entry of data) {
    const item = noticeItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  if (data.length && !items.length) throw errors.invalidResponse("notice_invalid_or_repeated_page");
  return items;
}

function noticeItem(entry) {
  if (!entry || typeof entry.title !== "string") return undefined;
  if (typeof entry.id !== "string" && !Number.isSafeInteger(entry.id)) return undefined;
  const id = String(entry.id).trim();
  const title = entry.title.replace(/\s+/g, " ").trim();
  if (!NOTICE_ID.test(id) || !title) return undefined;
  const item = { id, title, category: "admin", source: "THU Info" };
  const publishedAt = dateTime(entry.createdTime);
  if (publishedAt) item.publishedAt = publishedAt;
  if (typeof entry.content === "string" && entry.content.trim()) {
    item.content = entry.content.replace(/\r\n?/g, "\n").trim();
  }
  return item;
}

// Offsetless values are Asia/Shanghai wall times. Never let Date normalize an
// impossible calendar day into the following month.
function dateTime(value) {
  if (typeof value !== "string") return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!match) return undefined;
  const [, day, hour, minute, second = "00", fraction = "", offset = "+08:00"] = match;
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return undefined;
  const millis = fraction.padEnd(3, "0").slice(0, 3);
  const parsed = new Date(`${day}T${hour}:${minute}:${second}.${millis}${offset}`);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
}
