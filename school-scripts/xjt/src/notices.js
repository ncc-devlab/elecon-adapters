import { errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";

export function validateList(params) {
  if (params.page !== undefined && (!Number.isSafeInteger(params.page) || params.page < 1)) {
    throw errors.invalidInput("notice_page_invalid");
  }
  if (params.size !== undefined && (!Number.isSafeInteger(params.size) || params.size < 1)) {
    throw errors.invalidInput("notice_size_invalid");
  }
  if (params.size !== undefined && !Number.isSafeInteger((params.page ?? 1) * params.size)) {
    throw errors.invalidInput("notice_page_invalid");
  }
  if (params.category !== undefined && !["academic", "admin", "event", "unknown"].includes(params.category)) {
    throw errors.invalidInput("notice_category_invalid");
  }
}

export function sizedPage(items, page, size, more = false) {
  const end = page * size;
  const start = end - size;
  if (page > 1 && start >= items.length) throw errors.invalidInput("notice_page_out_of_range");
  return { page, size, items: items.slice(start, end), hasNext: more || items.length > end };
}

export function validateId(value) {
  if (typeof value !== "string" || !/^\d{1,32}$/.test(value.trim())) {
    throw errors.invalidInput("notice_invalid_id");
  }
  return value.trim();
}

export function sameOrigin(href, base) {
  if (typeof href !== "string" || !href || /[\s\\]/.test(href)) return null;
  let url;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.origin !== new URL(base).origin || url.username || url.password) return null;
  url.hash = "";
  return url;
}

export async function publicPage(url) {
  const response = await fetch(url, { redirect: "manual" });
  if (!response.ok) {
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location && !sameOrigin(location, url)) {
      throw errors.networkDenied("notice_offsite_redirect");
    }
    const seconds = Number(response.headers.get("retry-after"));
    const retryAfter = Number.isInteger(seconds) && seconds >= 1 && seconds <= 86400 ? seconds : undefined;
    throw errors.unavailable({ reason: "notice_http_failed", retryAfter });
  }
  const html = await response.text();
  if (/\bvar\s+challengeId\b|\/dynamic_challenge/.test(html)) {
    throw errors.unavailable({ reason: "notice_challenge_required" });
  }
  const doc = loadHtml(html, { baseUrl: url });
  if (/安全校验中|系统维护中/.test(doc.one("title")?.text() ?? "") || doc.has("#waf-challenge")) {
    throw errors.unavailable({ reason: "notice_unavailable" });
  }
  return doc;
}

export function noticeItems(lists, { pageUrl, source, identify, dateSelector, tags }) {
  const items = [];
  const seen = new Set();
  const rows = lists.flatMap((list) => list.children("li"));
  for (const row of rows) {
    for (const anchor of row.all("a[href]")) {
      const url = sameOrigin(anchor.attr("href"), pageUrl);
      const id = url && identify(url);
      if (!id || seen.has(id)) continue;
      const title = (anchor.attr("title")?.trim() || anchor.readableText()).replace(/\s+/g, " ");
      if (!title) continue;
      seen.add(id);
      const item = { id, title, url: url.href, category: "academic", source };
      if (tags) item.tags = tags;
      const publishedAt = date(row.one(dateSelector)?.text().trim());
      if (publishedAt) item.publishedAt = publishedAt;
      items.push(item);
    }
  }
  if (!items.length && (rows.length || lists.some((list) => list.text().trim()))) {
    throw errors.invalidResponse("notice_links_changed");
  }
  return items;
}

export function noticeDetail({ id, target, heading, body, article }) {
  const title = heading?.readableText();
  if (!title || !body) throw errors.invalidResponse("notice_layout_changed");
  const content = body.readableText();
  const attachments = [];
  const seen = new Set();
  for (const anchor of article.all("a[href]")) {
    const url = sameOrigin(anchor.attr("href"), target.href);
    if (!url || seen.has(url.href)) continue;
    if (url.pathname !== "/system/_content/download.jsp" && !/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar)$/i.test(url.pathname)) continue;
    const name = anchor.attr("title")?.trim() || anchor.readableText();
    if (!name) continue;
    seen.add(url.href);
    attachments.push({ name, url: url.href });
  }
  return {
    id,
    title,
    url: target.href,
    ...(content ? { content } : {}),
    ...(attachments.length ? { attachments } : {}),
  };
}

function date(value) {
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  if (!match) return undefined;
  const day = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
    ? parsed.toISOString().replace(".000Z", "Z")
    : undefined;
}
