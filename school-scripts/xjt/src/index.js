import { getAttributeValue, getText, parseDocument, selectAll } from "elecon:html";

const PAGE = "https://dean.xjtu.edu.cn/";
const ORIGIN = "https://dean.xjtu.edu.cn";

export const capabilities = {
  async "notice.list"(_ctx, params = {}) {
    validateParams(params);
    const response = await fetch(PAGE, { redirect: "manual" });
    if (!response.ok) throw new Error("notice_http_failed");
    const html = await response.text();
    // The retired V1 spike forged a fixed browser fingerprint. It is not a
    // current browser integration. Never treat a challenge as an empty feed.
    if (/\bvar\s+challengeId\b|\/dynamic_challenge/.test(html)) {
      throw new Error("notice_challenge_required");
    }
    const doc = parseDocument(html);
    const target = selectAll("div.tz", doc).find((element) => getText(element).includes("通知公告"));
    if (!target) throw new Error("notice_page_changed");
    const items = [];
    const seen = new Set();
    for (const li of selectAll("li", target)) {
      for (const anchor of selectAll("a", li)) {
        const href = getAttributeValue(anchor, "href") || "";
        const url = resolveUrl(href, PAGE);
        if (!url) continue;
        const id = noticeId(url);
        const title = (getAttributeValue(anchor, "title") || getText(anchor)).replace(/\s+/g, " ").trim();
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const item = { id, title, url: url.href, category: "academic", source: "教务处" };
        const span = selectAll("span", li)[0];
        const publishedAt = date(span ? getText(span).trim() : "");
        if (publishedAt) item.publishedAt = publishedAt;
        items.push(item);
      }
    }
    const filtered = params.category && params.category !== "academic" ? [] : items;
    return { items: filtered.slice(0, params.size) };
  },

  async "notice.detail"(_ctx, params = {}) {
    if (typeof params.id !== "string" || !params.id.trim()) throw new Error("notice_invalid_id");
    const id = params.id.trim();
    let rawUrl = params.url;
    if (rawUrl == null) {
      const list = await capabilities["notice.list"](_ctx, {});
      rawUrl = list.items.find((item) => item.id === id)?.url;
    }
    if (typeof rawUrl !== "string" || !rawUrl) throw new Error("notice_missing");
    const target = resolveUrl(rawUrl, PAGE);
    if (!target || !detailUrlAllowed(target, id)) throw new Error("notice_invalid_url");
    const response = await fetch(target.href, { redirect: "manual" });
    if (!response.ok) throw new Error("notice_http_failed");
    const html = await response.text();
    if (/\bvar\s+challengeId\b|\/dynamic_challenge/.test(html)) {
      throw new Error("notice_challenge_required");
    }
    const doc = parseDocument(html);
    const headingNode = selectAll(".art-tit h3", doc)[0] || selectAll("h3", doc)[0] || selectAll("title", doc)[0];
    const body =
      selectAll(".v_news_content", doc)[0] ||
      selectAll('[id^="vsb_content"]', doc)[0] ||
      selectAll(".art-body", doc)[0];
    const heading = headingNode ? readableText(headingNode) : "";
    if (!heading || !body) throw new Error("notice_layout_changed");
    const content = readableText(body);
    const attachments = [];
    const seenUrls = new Set();
    const article = selectAll(".art-main", doc)[0] || body;
    for (const anchor of selectAll("a[href]", article)) {
      const href = getAttributeValue(anchor, "href") || "";
      if (!/\/system\/_content\/download\.jsp|[?&]urltype=news\.DownloadAttachUrl|\.(?:pdf|docx?|xlsx?|pptx?|zip|rar)(?:[?#]|$)/i.test(href))
        continue;
      const name = (getAttributeValue(anchor, "title") || readableText(anchor)).trim();
      if (!name) continue;
      const attachmentUrl = resolveUrl(href, target.href);
      if (!attachmentUrl || seenUrls.has(attachmentUrl.href)) continue;
      seenUrls.add(attachmentUrl.href);
      attachments.push({ name, url: attachmentUrl.href });
    }
    return {
      id,
      title: heading,
      ...(content ? { content } : {}),
      ...(attachments.length ? { attachments } : {}),
    };
  },
};

function validateParams(params) {
  if (params.page !== undefined && params.page !== 1) throw new Error("notice_pagination_unsupported");
  if (params.size !== undefined && (!Number.isInteger(params.size) || params.size < 1)) {
    throw new Error("notice_size_invalid");
  }
}

function resolveUrl(href, base) {
  if (typeof href !== "string" || !href || /[\s\\]/.test(href)) return null;
  let url;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN || url.username || url.password) return null;
  return url;
}

function noticeId(url) {
  const fromInfo = /\/info\/\d+\/(\d+)\.html?$/i.exec(url.pathname)?.[1];
  if (fromInfo) return fromInfo;
  if (url.pathname === "/content.jsp") {
    const id = url.searchParams.get("wbnewsid");
    return id && /^\d+$/.test(id) ? id : undefined;
  }
  return undefined;
}

function detailUrlAllowed(url, id) {
  if (noticeId(url) !== id) return false;
  if (/^\/info\/\d+\/\d+\.html?$/.test(url.pathname)) return true;
  return url.pathname === "/content.jsp" && /^\d+$/.test(id);
}

// School HTML becomes plain schema text, never executable UI.
function plainText(node) {
  if (node.type === "text") return node.data;
  const name = node.name?.toLowerCase();
  if (["script", "style", "noscript"].includes(name)) return "";
  if (name === "br") return "\n";
  const text = (node.children || []).map((child) => plainText(child)).join("");
  if (name === "td" || name === "th") return `${text}\t`;
  return /^(p|div|section|article|h[1-6]|li|tr|table|blockquote)$/.test(name) ? `\n${text}\n` : text;
}

function readableText(node) {
  return plainText(node)
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
