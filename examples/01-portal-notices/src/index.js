// Example 1: Public Portal HTML Parsing, Sanitization & Error Classification
// Target sandbox: https://example1.sandbox.elecon.app
import { errors } from "@elecon/sdk";
import { htmlToText, loadHtml, normalizeDate } from "elecon:html";

const ORIGIN = "https://example1.sandbox.elecon.app";
const LIST_PATH = "/notices/list.htm";
const PHONES_URL = `${ORIGIN}/api/phones.json`;

function parseRetryAfter(headerValue) {
  if (!headerValue) return undefined;
  const sec = Number.parseInt(String(headerValue).trim(), 10);
  return Number.isFinite(sec) && sec > 0 ? sec : undefined;
}

function mapCategory(deptText) {
  const s = String(deptText ?? "");
  if (s.includes("教务") || s.includes("实验") || s.includes("图书")) return "academic";
  if (s.includes("校办") || s.includes("财务") || s.includes("后勤")) return "admin";
  if (s.includes("团委") || s.includes("活动")) return "event";
  return "unknown";
}

function isSameOriginHttpUrl(rawHref) {
  if (!rawHref) return false;
  try {
    const u = new URL(rawHref);
    return (u.protocol === "https:" || u.protocol === "http:") && u.origin === ORIGIN && !u.username && !u.password;
  } catch {
    return false;
  }
}

function toRfc3339Date(raw) {
  const normalized = normalizeDate(raw);
  if (!normalized) return undefined;
  return normalized.includes("T") ? normalized : `${normalized}T00:00:00Z`;
}

function checkPortalResponse(res, html) {
  if (res.status === 503 || res.status >= 500) {
    throw errors.unavailable({ retryAfter: parseRetryAfter(res.headers?.get?.("retry-after")) });
  }
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers?.get?.("location") ?? "";
    if (loc && !loc.startsWith("/") && !isSameOriginHttpUrl(loc)) {
      throw errors.networkDenied(`offsite_redirect:${loc}`);
    }
    if (loc.includes("login")) {
      throw errors.authRequired({ reason: "notice_requires_campus_login" });
    }
    throw errors.unavailable({ reason: "unexpected_redirect" });
  }
  if (res.status === 403 || res.status === 401) {
    throw errors.authRequired({ reason: "notice_access_restricted" });
  }
  if (!res.ok) {
    throw errors.unavailable({ reason: `http_${res.status}` });
  }
  if (typeof html === "string" && (html.includes('id="waf-challenge"') || html.includes("安全校验中"))) {
    throw errors.unavailable({ reason: "waf_challenge_detected" });
  }
}

async function fetchNoticeList(ctx, params = {}) {
  const page = params.page === undefined ? 1 : Number(params.page);
  if (!Number.isInteger(page) || page < 1) {
    throw errors.invalidInput("page must be a positive integer");
  }
  const size = params.size === undefined ? undefined : Number(params.size);
  if (size !== undefined && (!Number.isInteger(size) || size < 1)) {
    throw errors.invalidInput("size must be a positive integer");
  }

  const query = new URLSearchParams({ page: String(page) });
  if (typeof params.scenario === "string" && params.scenario) {
    query.set("scenario", params.scenario);
  }
  const url = `${ORIGIN}${LIST_PATH}?${query.toString()}`;
  const res = await ctx.fetch(url, { redirect: "manual" });
  const html = await res.text();
  checkPortalResponse(res, html);

  const doc = loadHtml(html, { baseUrl: url });
  const listRoot = doc.one("ul.notice-list");
  if (!listRoot) {
    // Structural change — MUST NOT return empty items silently!
    throw errors.invalidResponse("missing_notice_list_container");
  }

  const seenUrls = new Set();
  const items = [];
  for (const li of listRoot.all("li.notice-item")) {
    const anchor = li.one("a.notice-link");
    if (!anchor) continue;
    const href = anchor.href(url);
    if (!isSameOriginHttpUrl(href)) continue; // Filter javascript: and offsite bait links

    const canonical = new URL(href);
    canonical.hash = "";
    const canonicalUrl = canonical.href;
    if (seenUrls.has(canonicalUrl)) continue; // Deduplicate pinned/repeated entries
    seenUrls.add(canonicalUrl);

    const idMatch = /\/notices\/detail\/([a-z0-9-]+)\.htm$/i.exec(canonical.pathname);
    if (!idMatch) continue;

    const rawTitle = (anchor.attr("title") || anchor.text()).replace(/\s+/g, " ").trim();
    if (!rawTitle) continue;

    const deptRaw = (li.one(".notice-dept")?.text() ?? "").replace(/^\[|\]$/g, "").trim();
    const dateRaw = li.one(".notice-date")?.text()?.trim() ?? "";
    const publishedAt = toRfc3339Date(dateRaw);
    const category = mapCategory(deptRaw);

    if (params.category && params.category !== category) continue;

    const item = {
      id: idMatch[1],
      title: rawTitle,
      category,
      source: deptRaw || "校园门户",
      url: canonicalUrl,
    };
    if (deptRaw) item.department = deptRaw;
    if (li.hasClass("is-pinned") || rawTitle.includes("[置顶]")) item.pinned = true;
    if (publishedAt) item.publishedAt = publishedAt;
    items.push(item);
  }

  const limited = size !== undefined ? items.slice(0, size) : items;
  const hasNext = Boolean(doc.one("a.next-page"));

  return {
    page,
    hasNext,
    sourceSystem: "示例门户大学公开门户",
    items: limited,
  };
}

async function fetchNoticeDetail(ctx, params = {}) {
  const id = typeof params.id === "string" ? params.id.trim() : "";
  if (!/^[a-z0-9-]+$/i.test(id)) {
    throw errors.invalidInput("invalid_notice_id");
  }
  const url = `${ORIGIN}/notices/detail/${encodeURIComponent(id)}.htm`;
  const res = await ctx.fetch(url, { redirect: "manual" });
  const html = await res.text();
  checkPortalResponse(res, html);

  const doc = loadHtml(html, { baseUrl: url });
  const article = doc.one("article.notice-article");
  const titleNode = article?.one(".article-title");
  const contentNode = article?.one(".article-content");
  if (!article || !titleNode || !contentNode) {
    throw errors.invalidResponse("missing_notice_article_structure");
  }

  const title = titleNode.text().replace(/\s+/g, " ").trim();
  // Collect safe same-origin attachments before flattening body text
  const attachments = [];
  for (const a of contentNode.all(".attachments a")) {
    const resolved = a.href(url);
    if (!isSameOriginHttpUrl(resolved)) continue;
    const name = a.text().replace(/\s+/g, " ").trim();
    if (name) attachments.push({ name, url: resolved });
  }

  // Strip <style>, <script>, and attachment box cleanly using elecon:html
  const cleanText = contentNode.readableText({ skip: ["script", "style", ".attachments"] });
  const fallbackText = cleanText || htmlToText(html, { readable: true });

  const result = {
    id,
    title,
    url,
    content: fallbackText,
  };
  if (attachments.length > 0) result.attachments = attachments;
  return result;
}

async function fetchDirectoryPhones(ctx) {
  const res = await ctx.fetch(PHONES_URL, { redirect: "manual" });
  if (res.status >= 500) {
    throw errors.unavailable({ retryAfter: parseRetryAfter(res.headers?.get?.("retry-after")) });
  }
  if (!res.ok) {
    throw errors.unavailable({ reason: `phones_http_${res.status}` });
  }
  let payload;
  try {
    payload = await res.json();
  } catch {
    throw errors.invalidResponse("phones_invalid_json");
  }
  if (!payload || !Array.isArray(payload.departments)) {
    throw errors.invalidResponse("phones_missing_departments_array");
  }

  const items = [];
  for (const entry of payload.departments) {
    if (!entry || typeof entry !== "object") continue;
    // Normalize hyphens/spaces and enforce v1.0 schema pattern ^\+?[0-9]{3,15}$
    const rawPhone = String(entry.phone ?? "").trim();
    const digits = rawPhone.replace(/[\s()-]/g, "");
    if (!/^\+?[0-9]{3,15}$/.test(digits)) continue;
    const id = String(entry.id ?? "").trim();
    const name = String(entry.name ?? "").trim();
    const category = String(entry.category ?? "综合服务").trim();
    if (!id || !name) continue;
    const item = { id, name, category, phone: digits };
    if (typeof entry.location === "string" && entry.location.trim()) item.address = entry.location.trim();
    if (typeof entry.hours === "string" && entry.hours.trim()) item.note = entry.hours.trim();
    items.push(item);
  }

  return {
    sourceUrl: PHONES_URL,
    search: "local",
    sourceSystem: "示例门户大学校园黄页",
    items,
  };
}

export const capabilities = {
  "notice.list": fetchNoticeList,
  "notice.detail": fetchNoticeDetail,
  "directory.phones": fetchDirectoryPhones,
};
