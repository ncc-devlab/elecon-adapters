import { defineAdapter, errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";
import { createAcademicPortal } from "../../_shared/academic.js";

const PDF = /^\/_upload\/article\/files\/(?:[a-z0-9_-]+\/)*([a-z0-9_-]+\.pdf)$/i;

function resolveUrl(href, base) {
  if (typeof href !== "string" || !href || /[\s\\]/.test(href)) return null;
  try {
    const url = new URL(href, base);
    if (url.username || url.password || url.search) return null;
    url.hash = "";
    return url;
  } catch (err) {
    if (errors.isHostError(err)) throw err;
    return null;
  }
}

function articleId(site, url) {
  if (url?.origin !== site.origin || url.href.length > 2048) return undefined;
  if (url.pathname.length <= 512 && PDF.test(url.pathname)) return url.pathname;
  return /^\/[a-f\d]{2}\/[a-f\d]{2}\/c\d+a(\d+)\/page\.(?:htm|psp)$/i.exec(url.pathname)?.[1]
    ?? /^\/info\/\d+\/(\d+)\.html?$/i.exec(url.pathname)?.[1];
}

async function fetchDocument(ctx, url) {
  let response = await ctx.fetch(url, { redirect: "manual" });
  // WebPlus may redirect a static .htm page to its exact .psp counterpart.
  if (response.status >= 300 && response.status < 400) {
    const target = resolveUrl(response.headers.get("location"), url);
    if (!url.endsWith(".htm") || target?.href !== url.slice(0, -3) + "psp") {
      throw errors.networkDenied("notice_redirect_forbidden");
    }
    url = target.href;
    response = await ctx.fetch(url, { redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      throw errors.networkDenied("notice_redirect_forbidden");
    }
  }
  if (response.status === 401 || response.status === 403) throw errors.authRequired();
  if (!response.ok) {
    const retry = Number(response.headers.get("retry-after"));
    throw errors.unavailable({
      retryAfter: Number.isInteger(retry) && retry >= 1 && retry <= 86400 ? retry : undefined,
    });
  }
  const html = await response.text();
  const doc = loadHtml(html, { baseUrl: url });
  if (/Under Maintenance|系统维护中|安全校验中/i.test(html)
      && !doc.has(".wp_article_list_table a, .wp_article_list a, .wp_articlecontent")) {
    throw errors.unavailable();
  }
  return doc;
}

function date(value) {
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value || "");
  if (!match) return undefined;
  const day = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
    ? parsed.toISOString().replace(".000Z", "Z")
    : undefined;
}

function titleOf(node) {
  return (node.attr("title") || node.readableText()).replace(/\s+/g, " ").trim();
}

function parseNotices(site, doc, listUrl) {
  const root = doc.one(".wp_article_list_table, .wp_article_list");
  if (!root) throw errors.invalidResponse("notice_list_missing");
  const items = [];
  const seen = new Set();
  for (const anchor of root.all("a[href]")) {
    const url = resolveUrl(anchor.attr("href"), listUrl);
    const id = articleId(site, url);
    const title = titleOf(anchor);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const rawDate = anchor.closest("li")?.one(".Article_PublishDate")?.text().trim()
      ?? anchor.closest("tr")?.children("td")[1]?.text().trim()
      ?? anchor.attr("data-date");
    const publishedAt = date(rawDate);
    const item = { id, title, url: url.href, category: "academic", source: site.source };
    if (PDF.test(id)) {
      const name = /\.pdf$/i.test(title) ? title : title + ".pdf";
      item.attachments = [{ name, url: url.href, mimeType: "application/pdf" }];
    }
    if (publishedAt) item.publishedAt = publishedAt;
    items.push(item);
  }
  if (!items.length && (root.has("a") || root.readableText().trim())) {
    throw errors.invalidResponse("notice_articles_missing");
  }
  return items;
}

async function readPage(ctx, site, page) {
  const url = `${site.origin}/${site.column}/list${page === 1 ? "" : page}.htm`;
  const doc = await fetchDocument(ctx, url);
  const items = parseNotices(site, doc, url);
  const pager = doc.one(".wp_paging");
  if (!pager) {
    if (page !== 1) throw errors.invalidResponse("notice_pagination_missing");
    return { items, capacity: items.length };
  }
  const current = Number(pager.one(".curr_page")?.text());
  const last = Number(pager.one(".all_pages")?.text());
  const capacity = Number(pager.one(".per_count")?.text() ?? items.length);
  if (current !== page || !Number.isSafeInteger(last) || last < page ||
      !Number.isSafeInteger(capacity) || capacity < items.length || (last > 1 && !items.length)) {
    throw errors.invalidResponse("notice_pagination_changed");
  }
  return { items, capacity, last };
}

async function list(ctx, site, { page = 1, size, category } = {}) {
  if (!Number.isSafeInteger(page) || page < 1) throw errors.invalidInput("notice_page_invalid");
  if (size !== undefined && (!Number.isSafeInteger(size) || size < 1)) {
    throw errors.invalidInput("notice_size_invalid");
  }
  if (category !== undefined && !["academic", "admin", "event", "unknown"].includes(category)) {
    throw errors.invalidInput("notice_category_invalid");
  }
  if (category && category !== "academic") return { page, items: [], hasNext: false };
  if (size === undefined) {
    const { items, last } = await readPage(ctx, site, page);
    return { page, items, ...(last === undefined ? {} : { hasNext: page < last }) };
  }

  // WebPlus fixes its own page size. Map a smaller logical page to one or
  // two source pages, including the tail of a page when the sizes differ.
  const first = await readPage(ctx, site, 1);
  const { capacity, last = 1 } = first;
  if (!first.items.length) return { page, items: [], hasNext: false };
  size = Math.min(size, capacity);
  const offset = (page - 1) * size;
  const sourcePage = Math.floor(offset / capacity) + 1;
  if (!Number.isSafeInteger(offset) || sourcePage > last) throw errors.invalidInput("notice_page_out_of_range");
  const start = offset % capacity;
  const end = start + size;
  const current = sourcePage === 1 ? first : await readPage(ctx, site, sourcePage);
  if (current.last !== first.last) throw errors.invalidResponse("notice_pagination_changed");
  const items = current.items.slice(start, end);
  let hasNext = sourcePage < last || end < current.items.length;
  if (sourcePage < last && end > capacity) {
    const next = await readPage(ctx, site, sourcePage + 1);
    if (next.last !== last) throw errors.invalidResponse("notice_pagination_changed");
    const seen = new Set(items.map(item => item.id));
    items.push(...next.items.slice(0, end - capacity).filter(item => !seen.has(item.id)));
    hasNext = sourcePage + 1 < last || end - capacity < next.items.length;
  }
  return { page, size, items, hasNext };
}

async function detail(ctx, site, { id, url } = {}) {
  if (typeof id !== "string" || id.length > 512) throw errors.invalidInput("notice_invalid_id");
  // A WebPlus file notice has no HTML article or article number. Its exact
  // same-origin path is stable even when the notice moves to another page.
  const pdf = PDF.exec(id);
  if (pdf) {
    const href = site.origin + id;
    if (url !== undefined && url !== href) throw errors.invalidInput("notice_invalid_url");
    const file = { name: pdf[1], url: href, mimeType: "application/pdf" };
    return { id, title: file.name, url: href, attachments: [file] };
  }
  if (!/^\d+$/.test(id)) throw errors.invalidInput("notice_invalid_id");
  // An article number alone does not identify the WebPlus path. Only look on page one.
  if (url === undefined) {
    url = (await list(ctx, site)).items.find(item => item.id === id)?.url;
    if (!url) throw errors.inputUnavailable("notice_url_required");
  }
  const article = resolveUrl(url);
  if (articleId(site, article) !== id) throw errors.invalidInput("notice_invalid_url");
  const doc = await fetchDocument(ctx, article.href);
  // Some archived notices leave the visible heading blank.
  const title = doc.one(".arti_title")?.readableText().trim() || doc.one("title")?.text().trim();
  const body = doc.one(".wp_articlecontent");
  if (!title || !body) throw errors.invalidResponse("notice_detail_changed");
  const content = body.readableText({ skip: ["script", "style", "noscript"] }).trim();
  const attachments = [];
  const seen = new Set();
  for (const anchor of body.all("a[href]")) {
    const file = resolveUrl(anchor.attr("href"), article.href);
    if (file?.origin !== site.origin || seen.has(file.href)) continue;
    if (!/^\/_upload\/article\/files\/.+\.(pdf|docx?|xlsx?|pptx?|zip|rar)$/i.test(file.pathname)) continue;
    const name = titleOf(anchor);
    if (!name) continue;
    attachments.push({ name, url: file.href });
    seen.add(file.href);
  }
  if (!content && !attachments.length && !body.has("img")) throw errors.invalidResponse("notice_detail_empty");
  return {
    id, title, url: article.href,
    ...(content ? { content } : {}),
    ...(attachments.length ? { attachments } : {}),
  };
}

export function createFudanAdapter(site) {
  const portals = site.portals.map(options => createAcademicPortal(options));
  const academic = Object.assign({}, ...portals.map(portal => portal.capabilities));
  return defineAdapter({
    id: site.id,
    version: site.version,
    schoolId: site.schoolId,
    name: `复旦大学（${site.type.name}）`,
    school: { id: "fudan", name: "复旦大学", type: site.type },
    origins: Array.from(new Set([site.origin, ...portals.flatMap(portal => portal.origins)])),
    permissions: { browser: true },
    accounts: portals.map(portal => portal.account),
    capabilities: {
      ...academic,
      "notice.list": (ctx, params) => list(ctx, site, params),
      "notice.detail": (ctx, params) => detail(ctx, site, params),
    },
    cards: [
      { type: "notice", defaultVariant: "regular" },
      ...(academic["schedule.week"] ? [{ type: "schedule", defaultVariant: "regular" }] : []),
      ...(academic["exam.list"] ? [{ type: "exam", defaultVariant: "regular" }] : []),
      { type: "grades", defaultVariant: "regular" },
    ],
  });
}
