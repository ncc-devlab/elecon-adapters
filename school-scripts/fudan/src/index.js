import { getAttributeValue, getText, parseDocument, selectAll } from "elecon:html";

const PAGE = "https://jwc.fudan.edu.cn/9397/list.htm";

export const capabilities = {
  async "notice.list"(_ctx, params = {}) {
    validateParams(params);
    const response = await fetch(PAGE, { redirect: "manual" });
    if (!response.ok) throw new Error("notice_http_failed");
    const items = parseNotices(await response.text());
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

function parseNotices(html) {
  const containers = selectAll(".wp_article_list", parseDocument(html));
  if (!containers.length) throw new Error("notice_page_changed");
  const items = [];
  const seen = new Set();
  for (const container of containers) {
    for (const anchor of selectAll("a", container)) {
      let url;
      try {
        url = new URL(getAttributeValue(anchor, "href") || "", PAGE);
      } catch {
        continue;
      }
      if (url.origin !== new URL(PAGE).origin || url.username || url.password) continue;
      // WebPlus article URLs and the older synthetic /info fixture shape.
      const id =
        /\/c\d+a(\d+)\/page\.htm$/i.exec(url.pathname)?.[1] ||
        /\/info\/\d+\/(\d+)\.html?$/i.exec(url.pathname)?.[1];
      const title = (getAttributeValue(anchor, "title") || getText(anchor)).replace(/\s+/g, " ").trim();
      if (!id || !title || seen.has(id)) continue;
      seen.add(id);
      const item = { id, title, url: url.href, category: "academic", source: "本科生院" };
      const publishedAt = date(getAttributeValue(anchor, "data-date"));
      if (publishedAt) item.publishedAt = publishedAt;
      items.push(item);
    }
  }
  return items;
}

// A source calendar day follows the existing notice fixture's UTC convention.
// Missing/invalid dates remain absent; do not invent a timestamp for them.
function date(value) {
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value || "");
  if (!match) return undefined;
  const day = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
    ? parsed.toISOString().replace(".000Z", "Z")
    : undefined;
}
