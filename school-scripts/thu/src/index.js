const BASE = "https://app.cs.tsinghua.edu.cn";
const ANNOUNCE = `${BASE}/api/announce`;
const MAX_DETAIL_PAGES = 8;

export const capabilities = {
  async "notice.list"(_ctx, params = {}) {
    validateListParams(params);
    const page = params.page ?? 1;
    const size = params.size ?? 100;
    if (params.category && params.category !== "admin") return { items: [] };
    const raw = await fetchPage(page);
    const items = [];
    const seen = new Set();
    for (const entry of raw) {
      const item = noticeItem(entry);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= size) break;
    }
    return { page, size, sourceSystem: "thu-info-app", items };
  },

  async "notice.detail"(_ctx, params = {}) {
    if (typeof params.id !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(params.id.trim())) {
      throw new Error("notice_invalid_id");
    }
    const id = params.id.trim();
    for (let page = 1; page <= MAX_DETAIL_PAGES; page++) {
      const raw = await fetchPage(page);
      if (!raw.length) break;
      const found = raw.find((entry) => entry && typeof entry === "object" && String(entry.id) === id);
      if (found) return detailItem(found, id);
    }
    throw new Error("notice_missing");
  },
};

function validateListParams(params) {
  if (params.page !== undefined && (!Number.isInteger(params.page) || params.page < 1)) {
    throw new Error("notice_page_invalid");
  }
  if (
    params.size !== undefined &&
    (!Number.isInteger(params.size) || params.size < 1 || params.size > 100)
  ) {
    throw new Error("notice_size_invalid");
  }
}

async function fetchPage(page) {
  const url = `${ANNOUNCE}?page=${page}&version=0.0.0`;
  const response = await fetch(url, { redirect: "manual" });
  if (!response.ok) throw new Error("notice_http_failed");
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("notice_page_changed");
  }
  if (!Array.isArray(data)) throw new Error("notice_page_changed");
  return data;
}

function noticeItem(entry) {
  if (!entry || typeof entry !== "object") return undefined;
  const id = entry.id == null ? "" : String(entry.id).trim();
  const title = plain(entry.title);
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(id) || !title) return undefined;
  const item = { id, title, category: "admin", source: "清华大学信息化" };
  const publishedAt = dateTime(entry.createdTime);
  if (publishedAt) item.publishedAt = publishedAt;
  return item;
}

function detailItem(entry, id) {
  const title = plain(entry.title);
  if (!title) throw new Error("notice_layout_changed");
  const content = plain(entry.content);
  const result = { id, title };
  if (content) result.content = content;
  return result;
}

function plain(value) {
  return value == null ? "" : String(value).replace(/\s+/g, " ").trim();
}

// THU Info API timestamps are Asia/Shanghai wall time without an offset.
function dateTime(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.(\d+))?$/.exec(raw);
  if (!match) return undefined;
  const millis = (match[3] || "").padEnd(3, "0").slice(0, 3);
  const parsed = new Date(
    `${match[1]}T${match[2]}${match[3] ? `.${millis}` : ""}+08:00`,
  );
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
}
