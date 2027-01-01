import { errors } from "@elecon/sdk";
import { noticeDetail, noticeItems, publicPage, sameOrigin, sizedPage, validateId, validateList } from "./notices.js";

export const ORIGIN = "https://dean.xjtu.edu.cn";
const PAGE = `${ORIGIN}/`;

function noticeId(url) {
  if (url.pathname === "/content.jsp") {
    const ids = url.searchParams.getAll("wbnewsid");
    return ids.length === 1 && /^\d{1,32}$/.test(ids[0]) ? ids[0] : undefined;
  }
  return /^\/info\/\d+\/(\d{1,32})\.html?$/i.exec(url.pathname)?.[1];
}

export const capabilities = {
  async "notice.list"(_ctx, params = {}) {
    validateList(params);
    const page = params.page ?? 1;
    if (page > 1 && params.size === undefined) throw errors.invalidInput("notice_pagination_unsupported");
    if (params.category && params.category !== "academic") return { items: [] };
    const doc = await publicPage(PAGE);
    const target = doc.all("div.tz").find((element) => element.text().includes("通知公告"));
    const lists = target?.all("ul");
    if (!lists?.length) throw errors.invalidResponse("notice_page_changed");
    const items = noticeItems(lists, {
      pageUrl: PAGE,
      source: "教务处",
      identify: noticeId,
      dateSelector: "span",
    });
    return params.size === undefined ? { items } : sizedPage(items, page, params.size);
  },

  async "notice.detail"(ctx, params = {}) {
    const id = validateId(params.id);
    let rawUrl = params.url;
    if (rawUrl === undefined) {
      const list = await capabilities["notice.list"](ctx, {});
      rawUrl = list.items.find((item) => item.id === id)?.url;
      if (!rawUrl) throw errors.invalidResponse("notice_missing");
    }
    const target = sameOrigin(rawUrl, PAGE);
    if (!target || noticeId(target) !== id) throw errors.invalidInput("notice_invalid_url");
    const doc = await publicPage(target.href);
    const heading = doc.one(".art-tit h3") || doc.one("h3") || doc.one("title");
    const body = doc.one(".v_news_content") || doc.one('[id^="vsb_content"]') || doc.one(".art-body");
    return noticeDetail({ id, target, heading, body, article: doc.one(".art-main") || body });
  },
};
