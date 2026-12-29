/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { getChildren, HtmlNode, isTag, loadHtml, wrapHtmlNode } from "elecon:html";
import { errors } from "@elecon/sdk";
import { hostProtocolError } from "./errors.js";
import { dateOnly } from "./normalize.js";
import { parseUrl, resolveUrl } from "./session.js";

const BASE = "https://jwc.xidian.edu.cn/index.htm";
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_COLS = 16;
const MAX_TABLE_CELL_CHARS = 240;

function noticeId(href) {
  return (
    href.match(/(?:^|\/)(\d+)\.htm(?:[?#]|$)/)?.[1] || href.match(/[?&]wbnewsid=(\d+)(?:&|$)/)?.[1] || href
  );
}

/**
 * Checks whether an HTML `<table>` is a genuine 2D data table rather than an
 * obsolete CMS layout wrapper, normalizes `colspan`/`rowspan` into a rectangular
 * text matrix, and returns `{ kind: "table", ... }` or `null` when infeasible.
 */
export function extractFeasibleTableBlock(tableNode) {
  const node = tableNode instanceof HtmlNode ? tableNode : wrapHtmlNode(tableNode);
  const table = node.table({
    maxRows: MAX_TABLE_ROWS,
    maxCols: MAX_TABLE_COLS,
    maxCellChars: MAX_TABLE_CELL_CHARS,
  });
  if (!table) return null;
  return {
    kind: "table",
    ...(table.caption ? { caption: table.caption } : {}),
    ...(table.headerRowCount > 0 ? { headerRowCount: table.headerRowCount } : {}),
    rows: table.rows,
  };
}

function extractNoticeBlocks(root) {
  const blocks = [];
  let inlineBuffer = [];

  const pushParagraphs = (text) => {
    if (!text) return;
    for (const part of text.split(/\n{2,}/)) {
      const trimmed = part.trim();
      if (trimmed) blocks.push({ kind: "paragraph", text: trimmed });
    }
  };

  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const text = inlineBuffer
      .map((n) => (n.type === "text" ? n.data : wrapHtmlNode(n).readableText()))
      .join("")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    inlineBuffer = [];
    pushParagraphs(text);
  };

  const walk = (rawNode) => {
    for (const child of getChildren(rawNode)) {
      if (child.type === "text") {
        if (child.data?.trim()) inlineBuffer.push(child);
        continue;
      }
      if (!isTag(child)) continue;
      const wrapped = wrapHtmlNode(child);
      const tag = wrapped.tag;
      if (["script", "style", "noscript"].includes(tag)) continue;

      if (/^h[1-6]$/.test(tag)) {
        flushInline();
        const text = wrapped.readableText();
        if (text) {
          const level = Math.min(4, Math.max(1, Number.parseInt(tag.slice(1), 10) || 2));
          blocks.push({ kind: "heading", level, text });
        }
        continue;
      }

      if (tag === "table") {
        flushInline();
        const tableBlock = extractFeasibleTableBlock(wrapped);
        if (tableBlock) {
          blocks.push(tableBlock);
        } else {
          pushParagraphs(wrapped.readableText());
        }
        continue;
      }

      if (tag === "ul" || tag === "ol") {
        flushInline();
        const items = wrapped.children("li");
        if (items.length > 0) {
          items.forEach((li, idx) => {
            const text = li.readableText();
            if (text) {
              const prefix = tag === "ol" ? `${idx + 1}. ` : "• ";
              blocks.push({ kind: "paragraph", text: `${prefix}${text}` });
            }
          });
        } else {
          pushParagraphs(wrapped.readableText());
        }
        continue;
      }

      if (tag === "p" || tag === "blockquote" || tag === "li") {
        flushInline();
        if (wrapped.has("table")) {
          walk(child);
          flushInline();
        } else {
          pushParagraphs(wrapped.readableText());
        }
        continue;
      }

      if (tag === "div" || tag === "section" || tag === "article" || tag === "center") {
        flushInline();
        walk(child);
        flushInline();
        continue;
      }

      inlineBuffer.push(child);
    }
    flushInline();
  };

  walk(root instanceof HtmlNode ? root.raw : root);
  return blocks.slice(0, 512);
}

export async function noticeList(ctx, params = {}) {
  if ((params.page ?? 1) !== 1)
    throw hostProtocolError("input_invalid_request", "xidian_notice_page_unsupported");
  const size = params.size ?? 100;
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw hostProtocolError("input_invalid_request", "xidian_invalid_size");
  }
  const response = await ctx.fetch(BASE);
  if (!response.ok) throw errors.unavailable({ reason: "xidian_notice_http_failed" });
  const doc = loadHtml(await response.text(), { baseUrl: BASE });
  const title = doc.find({ tag: "div", className: "tit", text: "通知公告" });
  const list = title?.next();
  if (!list) throw errors.invalidResponse("xidian_notice_layout_changed");
  const items = [];
  for (const row of list.all("li")) {
    const anchor = row.one("a");
    const href = anchor?.attr("href");
    const name = anchor && (anchor.attr("title")?.trim() || anchor.readableText({ skip: ".time" }));
    if (!href || !name) continue;
    const item = {
      id: noticeId(href),
      title: name,
      url: resolveUrl(href, BASE),
      category: "academic",
      source: "西电教务处",
    };
    const time = row.one("div.time");
    const month = time?.one("span");
    const day = time?.one("p");
    const raw = month && day ? `${month.text()}.${day.text()}` : row.text();
    const match = raw.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (match) {
      try {
        item.publishedAt = `${dateOnly(`${match[1]}-${match[2]}-${match[3]}`)}T00:00:00Z`;
      } catch {
        /* Missing/invalid publication day is optional. */
      }
    }
    items.push(item);
  }
  return {
    items: params.category && params.category !== "academic" ? [] : items.slice(0, size),
    sourceSystem: "xidian-jwc",
  };
}

/** ADR-025 §2.2: fetch the selected notice only after a detail request. */
export async function noticeDetail(ctx, params = {}) {
  if (typeof params.id !== "string" || !params.id) {
    throw hostProtocolError("input_invalid_request", "xidian_notice_invalid_id");
  }
  let url = params.url;
  if (url == null) {
    const list = await noticeList(ctx);
    url = list.items.find((item) => item.id === params.id)?.url;
  }
  if (typeof url !== "string") throw errors.invalidResponse("xidian_notice_missing");
  const target = parseUrl(url);
  if (
    target.origin !== "https://jwc.xidian.edu.cn" ||
    !(/^\/info\/\d+\/\d+\.htm$/.test(target.path) || target.path === "/2j-ce-nry.jsp") ||
    noticeId(url) !== params.id
  )
    throw hostProtocolError("input_invalid_request", "xidian_notice_invalid_url");
  // Public school content is fetched without the authentication cookie jar.
  const response = await ctx.fetch(url);
  if (!response.ok) throw errors.unavailable({ reason: "xidian_notice_http_failed" });
  const doc = loadHtml(await response.text(), { baseUrl: url });
  const article = doc.one(".nry_con .con");
  const title = doc.one(".nry_con .con > .tit");
  const body = doc.one(".v_news_content") || doc.one('[id^="vsb_content"]');
  const heading = title?.readableText();
  if (!heading || !body) throw errors.invalidResponse("xidian_notice_layout_changed");
  const content = body.readableText();
  const blocks = extractNoticeBlocks(body);
  const attachments = [];
  const seen = new Set();
  // JWC lists downloadable attachments beside the body, inside the article.
  for (const anchor of (article || body).all("a[href]")) {
    const href = anchor.attr("href");
    if (
      !href ||
      !/(?:\/system\/resource\/storage\/|\/download\.jsp(?:\?|$)|\.(?:pdf|docx?|xlsx?|pptx?|wps|csv|zip|rar|7z|txt)(?:[?#]|$))/i.test(
        href,
      )
    )
      continue;
    const name = anchor.readableText();
    if (!name) continue;
    const resolved = resolveUrl(href, url);
    if (!seen.has(resolved)) {
      attachments.push({ name, url: resolved });
      seen.add(resolved);
    }
  }
  return {
    id: params.id,
    title: heading,
    url,
    ...(content ? { content } : {}),
    ...(blocks.length ? { blocks } : {}),
    ...(attachments.length ? { attachments } : {}),
  };
}
