import { defineAdapter, errors } from "@elecon/sdk";
import { createAcademicPortal } from "../../_shared/academic.js";
import { GRADUATE_ENTRY, GRADUATE_GRADES, graduateReads, preferences, termStart, verifyGraduate } from "./gmis.js";
import { noticeDetail, noticeItems, publicPage, sameOrigin, sizedPage, validateId, validateList } from "./notices.js";

const ORIGIN = "https://gs.xjtu.edu.cn";
const PAGE = `${ORIGIN}/tzgg/pygz.htm`;

function noticeId(url) {
  if (url.search) return undefined;
  return /^\/info\/1146\/(\d{1,32})\.htm$/.exec(url.pathname)?.[1];
}

// The archive counts down to 1. The printed page count on older snapshots
// can be stale, so use the number of pages remaining, not the printed index.
async function readPage(pageUrl, expectedRemaining) {
  const doc = await publicPage(pageUrl);
  const section = doc.one("#wrapper .list_right_con");
  const lists = section?.children("ul");
  if (!lists?.length) throw errors.invalidResponse("notice_page_changed");
  const items = noticeItems(lists, {
    pageUrl,
    source: "研究生院",
    tags: ["培养工作"],
    identify: noticeId,
    dateSelector: "span.time",
  });
  const pager = section.one("table");
  if (!items.length && !pager && pageUrl === PAGE) return { items, remaining: 0 };
  const match = /(\d+)\s*\/\s*(\d+)/.exec(pager?.text() ?? "");
  if (!match || !items.length) throw errors.invalidResponse("notice_pager_changed");
  const current = Number(match[1]);
  const remaining = Number(match[2]) - current;
  const next = pager.all("a").find((a) => /^下一?页$/.test(a.text().trim()));
  const link = next && sameOrigin(next.attr("href"), pageUrl);
  if (next && !link) throw errors.networkDenied("notice_offsite_pager");
  if (
    !Number.isSafeInteger(remaining) || current < 1 || remaining < 0 ||
    (pageUrl === PAGE && current !== 1) ||
    (expectedRemaining !== undefined && remaining !== expectedRemaining) ||
    (remaining > 0 ? link?.href !== archiveUrl(remaining) : !!next)
  ) {
    throw errors.invalidResponse("notice_pager_changed");
  }
  return { items, remaining };
}

function archiveUrl(index) {
  return `${ORIGIN}/tzgg/pygz/${index}.htm`;
}

// Source page lengths vary. Only callers overriding size need a scan from
// the start. Reject deeper windows explicitly instead of silently skipping rows.
const MAX_SIZED_SOURCE_PAGES = 4;

async function readSizedPage(first, page, size) {
  const items = new Map();
  let batch = first;
  for (let count = 1; count <= MAX_SIZED_SOURCE_PAGES; count++) {
    if (count > 1) batch = await readPage(archiveUrl(batch.remaining), batch.remaining - 1);
    for (const item of batch.items) {
      if (!items.has(item.id)) items.set(item.id, item);
    }
    if (items.size >= page * size || batch.remaining === 0) {
      return sizedPage([...items.values()], page, size, batch.remaining > 0);
    }
  }
  throw errors.invalidInput("notice_use_native_pagination");
}

async function noticeList(_ctx, params = {}) {
  validateList(params);
  const page = params.page ?? 1;
  if (params.category && params.category !== "academic") return { items: [], page, hasNext: false };
  const first = await readPage(PAGE);
  if (params.size !== undefined) return readSizedPage(first, page, params.size);
  const remaining = first.remaining + 1 - page;
  if (remaining < 0) throw errors.invalidInput("notice_page_out_of_range");
  const { items } = page === 1 ? first : await readPage(archiveUrl(remaining + 1), remaining);
  return { items, page, hasNext: remaining > 0 };
}

async function detail(_ctx, params = {}) {
  const id = validateId(params.id);
  const rawUrl = params.url === undefined ? `/info/1146/${id}.htm` : params.url;
  const target = sameOrigin(rawUrl, PAGE);
  if (!target || noticeId(target) !== id) throw errors.invalidInput("notice_invalid_url");
  const doc = await publicPage(target.href);
  const article = doc.one("#wrapper .list_right_con1 form");
  const heading = article?.one(".con1");
  const body = article?.one("#vsb_content");
  return noticeDetail({ id, target, heading, body, article });
}

const portal = createAcademicPortal({
  id: "academic",
  namespace: "xjtu.auth",
  name: "研究生教务",
  entry: GRADUATE_ENTRY,
  cookieUrls: [GRADUATE_ENTRY, GRADUATE_GRADES],
  loginOrigins: ["https://org.xjtu.edu.cn", "https://login.xjtu.edu.cn"],
  verify: verifyGraduate,
  read: graduateReads,
});

export default defineAdapter({
  id: "school-xjtu-postgraduate",
  version: "1.1.0",
  schoolId: "xjtu_postgraduate",
  name: "西安交通大学（研究生）",
  school: {
    id: "xjtu",
    name: "西安交通大学",
    type: { id: "postgraduate", name: "研究生" },
  },
  origins: [ORIGIN, ...portal.origins],
  defaultLocale: "zh",
  datasets: [preferences],
  settings: [termStart],
  permissions: { browser: true },
  accounts: [portal.account],
  capabilities: {
    "notice.list": noticeList,
    "notice.detail": detail,
    ...portal.capabilities,
    "schedule.week": { ...portal.capabilities["schedule.week"], datasets: [preferences] },
  },
  cards: [
    { type: "notice", defaultVariant: "regular" },
    { type: "schedule", defaultVariant: "regular" },
    { type: "grades", defaultVariant: "regular" },
  ],
});
