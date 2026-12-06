import { getAttributeValue, getText, parseDocument, selectAll } from "elecon:html";

const PAGE = "https://dean.xjtu.edu.cn/";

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
        let url;
        try {
          url = new URL(getAttributeValue(anchor, "href") || "", PAGE);
        } catch {
          continue;
        }
        if (url.origin !== new URL(PAGE).origin || url.username || url.password) continue;
        const id = /\/info\/\d+\/(\d+)\.html?$/i.exec(url.pathname)?.[1];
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
};

function validateParams(params) {
  if (params.page !== undefined && params.page !== 1) throw new Error("notice_pagination_unsupported");
  if (params.size !== undefined && (!Number.isInteger(params.size) || params.size < 1)) {
    throw new Error("notice_size_invalid");
  }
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
