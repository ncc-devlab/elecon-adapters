import assert from "node:assert/strict";
import test from "node:test";
import { createAdapterHarness, createMockContext } from "@elecon/sdk/testing";
import { errors } from "@elecon/sdk";
import { validatorFor } from "../../test-support.mjs";
import undergraduate from "../src/undergraduate.js";
import postgraduate from "../src/postgraduate.js";

const { capabilities } = undergraduate;

const ORIGIN = "https://jwc.fudan.edu.cn";
const PAGE = ORIGIN + "/9397/list.htm";
const PAGE2 = ORIGIN + "/9397/list2.htm";
const ARTICLE = ORIGIN + "/aa/bb/c9397a90002/page.htm";
const ARTICLE_PSP = ARTICLE.replace(".htm", ".psp");
const FILE = ORIGIN + "/_upload/article/files/aa/bb/guide.pdf";
const PARAMS = { id: "90002", url: ARTICLE };

function context(routes) {
  return createMockContext({ allowedOrigins: [ORIGIN], routes });
}

async function invoke(ctx, capability, params = {}) {
  const result = await capabilities[capability](ctx, params);
  const validate = validatorFor(capability);
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  return result;
}

function listHtml(page) {
  return `<a href="/info/1001/90001.htm">Outside list</a>
    <table class="wp_article_list_table">
      <tr><td><table>
        <tr><td><a href="/aa/bb/c9397a90002/page.htm" title="Complete &amp; synthetic title">Short</a></td>
            <td>2024-02-29</td></tr>
        <tr><td colspan="2"></td></tr>
      </table></td></tr>
      <tr><td><table>
        <tr><td><a href="../info/1001/90003.htm">Unknown date</a></td><td>2026-02-30</td></tr>
      </table></td></tr>
    </table>
    <div class="wp_paging"><em class="curr_page">${page}</em><em class="all_pages">2</em></div>`;
}

const DETAIL_HTML = `<title>Archive title</title>
  <h2 class="arti_title">Test &amp; guide</h2>
  <div class="wp_articlecontent">
    <p>First paragraph</p><script>malicious()</script><style>p {color: red}</style>
    <p>Second paragraph</p>
    <a href="${FILE}">Guide.pdf</a>
    <a href="${FILE}#copy">Duplicate.pdf</a>
    <a href="../../page.htm">Other page</a>
    <a href="https://evil.invalid/_upload/article/files/test.pdf">Outside</a>
    <a href="/_upload/article/files/a.exe">Program</a>
    <a href="javascript:alert(1)">Bad link</a>
  </div>`;

test("fudan: nested WebPlus tables pair each title with its own date", async () => {
  const ctx = context({ [PAGE]: { body: listHtml(1) } });
  const result = await invoke(ctx, "notice.list");
  assert.deepEqual(result.items.map(({ id }) => id), ["90002", "90003"]);
  assert.equal(result.items[0].title, "Complete & synthetic title");
  assert.equal(result.items[0].publishedAt, "2024-02-29T00:00:00Z");
  assert.equal(result.items[1].url, ORIGIN + "/info/1001/90003.htm");
  assert.equal(Object.hasOwn(result.items[1], "publishedAt"), false);
  assert.equal(result.page, 1);
  assert.equal(result.hasNext, true);
  assert.deepEqual(ctx.fetchCalls, [{ url: PAGE, init: { redirect: "manual" } }]);
});

test("fudan: legacy list dates, duplicate and unsafe links", async () => {
  const ctx = context({ [PAGE]: { body: `<div class="wp_article_list">
    <a href="${ARTICLE}#anchor" data-date="2024-2-29">First</a>
    <a href="${ARTICLE}">Duplicate</a>
    <a href="/9397/list2.htm">Next page</a>
    <a href="javascript:alert(1)">Unsafe</a>
    <a href="https://elsewhere.invalid/info/1001/90004.htm">Elsewhere</a>
    <a href="https://example@jwc.fudan.edu.cn/info/1001/90005.htm">User info</a>
  </div>` } });
  const result = await invoke(ctx, "notice.list");
  assert.deepEqual(result.items, [{
    ...PARAMS, title: "First", source: "本科生院", category: "academic", publishedAt: "2024-02-29T00:00:00Z",
  }]);
  assert.equal(Object.hasOwn(result, "hasNext"), false);
});

test("fudan: exact WebPlus page redirect, category, last page", async () => {
  const psp = PAGE2.replace(".htm", ".psp");
  const ctx = context({
    [PAGE2]: { status: 301, headers: { location: "/9397/list2.psp" } },
    [psp]: { body: listHtml(2) },
  });
  const result = await invoke(ctx, "notice.list", { page: 2, category: "academic" });
  assert.equal(result.items.length, 2);
  assert.equal(result.page, 2);
  assert.equal(result.hasNext, false);
  assert.deepEqual(ctx.fetchCalls.map(call => call.url), [PAGE2, psp]);
  const filtered = await invoke(ctx, "notice.list", { page: 2, category: "event" });
  assert.deepEqual(filtered.items, []);
});

test("fudan: empty list is distinct from missing, changed or repeated source pages", async () => {
  const empty = context({ [PAGE]: { body: '<div class="wp_article_list"></div>' } });
  assert.deepEqual((await invoke(empty, "notice.list")).items, []);
  for (const body of [
    "<div>Unexpected</div>",
    '<div class="wp_article_list"><a href="/new/path">Moved</a></div>',
    listHtml(1),
    '<div class="wp_article_list"></div>',
  ]) {
    const ctx = context({ [PAGE2]: { body } });
    await assert.rejects(invoke(ctx, "notice.list", { page: 2 }), { code: "source_response_invalid" });
  }
});

test("fudan: parses public notice detail and only same-origin WebPlus attachments", async () => {
  const ctx = context({ [ARTICLE]: { body: DETAIL_HTML } });
  const result = await invoke(ctx, "notice.detail", PARAMS);
  assert.equal(result.title, "Test & guide");
  assert.equal(result.url, ARTICLE);
  assert.match(result.content, /First paragraph\s+Second paragraph/);
  assert.doesNotMatch(result.content, /malicious|color/);
  assert.deepEqual(result.attachments, [{ name: "Guide.pdf", url: FILE }]);
  assert.deepEqual(ctx.fetchCalls.map(call => call.url), [ARTICLE]);
});

test("fudan: id-only lookup uses first-page metadata and the archive title fallback", async () => {
  const ctx = context({
    [PAGE]: { body: listHtml(1) },
    [ARTICLE]: { status: 301, headers: { location: ARTICLE_PSP } },
    [ARTICLE_PSP]: { body: DETAIL_HTML.replace("Test &amp; guide", "") },
  });
  const result = await invoke(ctx, "notice.detail", { id: PARAMS.id });
  assert.equal(result.title, "Archive title");
  assert.deepEqual(ctx.fetchCalls.map(call => call.url), [PAGE, ARTICLE, ARTICLE_PSP]);
  await assert.rejects(invoke(ctx, "notice.detail", { id: "700" }), { code: "input_unavailable" });
});

test("fudan: missing article container or title is a layout error", async () => {
  for (const body of ["<title>Site title</title>", '<div class="wp_articlecontent">Body</div>']) {
    await assert.rejects(invoke(context({ [ARTICLE]: { body } }), "notice.detail", PARAMS), {
      code: "source_response_invalid",
    });
  }
});

test("fudan: blocked login redirect never leaves the article or follows a second hop", async () => {
  const ctx = context({
    [ARTICLE]: { status: 301, headers: { location: ARTICLE_PSP } },
    [ARTICLE_PSP]: { status: 302, headers: { location: "https://login.invalid/login" } },
  });
  await assert.rejects(invoke(ctx, "notice.detail", PARAMS), { code: "network_denied" });
  assert.deepEqual(ctx.fetchCalls.map(call => call.url), [ARTICLE, ARTICLE_PSP]);
});

test("fudan: maintenance, 503, authentication and unsupported redirects are explicit failures", async () => {
  for (const [response, error] of [
    [{ status: 503, headers: { "retry-after": "45" } }, { code: "source_unavailable", retryAfterSeconds: 45 }],
    [{ status: 500, headers: { "retry-after": "86401" } }, { code: "source_unavailable" }],
    [{ body: "<title>Under Maintenance</title>" }, { code: "source_unavailable" }],
    [{ status: 403 }, { code: "authentication_required" }],
    [{ status: 302, headers: { location: "//other.invalid/9397/list.psp" } }, { code: "network_denied" }],
    [{ status: 302, headers: { location: "/9397/list2.psp" } }, { code: "network_denied" }],
  ]) {
    const ctx = context({ [PAGE]: response });
    await assert.rejects(invoke(ctx, "notice.list"), error);
    assert.equal(ctx.fetchCalls.length, 1);
  }
});

test("fudan: bad inputs fail before networking, cancellation propagates intact", async () => {
  const ctx = context({});
  for (const params of [{ page: 0 }, { page: "2" }, { size: 0 }, { size: 1.5 }, { category: "bad" }]) {
    await assert.rejects(invoke(ctx, "notice.list", params), { code: "input_invalid_request" });
  }
  for (const params of [
    {}, { id: 90002 }, { ...PARAMS, id: "99999" },
    { ...PARAMS, url: ARTICLE.replace("jwc.", "evil.") },
    { ...PARAMS, url: ARTICLE.slice(ORIGIN.length) },
    { ...PARAMS, url: ARTICLE.replace("/aa/bb/", "/admin/") },
    { ...PARAMS, url: ARTICLE + "?query=x" }, { ...PARAMS, url: FILE },
  ]) {
    await assert.rejects(invoke(ctx, "notice.detail", params), { code: "input_invalid_request" });
  }
  assert.equal(ctx.fetchCalls.length, 0);
  const failure = errors.cancelled();
  const cancelled = context({ [PAGE]: () => { throw failure; } });
  await assert.rejects(invoke(cancelled, "notice.list"), error => error === failure);
});

const GS = "https://gs.fudan.edu.cn";
const GS_LIST = GS + "/tzgg/list.htm";
const PDF_PATH = "/_upload/article/files/ab/cd/guide-01.pdf";
const gs = createAdapterHarness(postgraduate, { validatorFor });

function gsHtml(page, ids) {
  const entries = ids.map(id => {
    const href = id === "pdf" ? PDF_PATH : `/aa/bb/c123a${id}/page.htm`;
    return `<li><a href="${href}" title="Notice ${id}">Short</a><span class="Article_PublishDate">2024-02-29</span></li>`;
  });
  return `<ul class="wp_article_list">${entries.join("")}</ul>
    <div class="wp_paging"><em class="curr_page">${page}</em>
    <em class="per_count">3</em><em class="all_pages">3</em></div>`;
}

const GS_ROUTES = {
  [GS_LIST]: { body: gsHtml(1, [11, "pdf", 13]) },
  [GS + "/tzgg/list2.htm"]: { body: gsHtml(2, [14, 15, 16]) },
  [GS + "/tzgg/list3.htm"]: { body: gsHtml(3, [17]) },
};

test("fudan: independent school IDs share a school group but not notice origins", async () => {
  assert.equal(undergraduate.id, "school-fudan");
  assert.equal(undergraduate.schoolId, "fudan");
  assert.equal(postgraduate.id, "school-fudan-postgraduate");
  assert.equal(postgraduate.schoolId, "fudan_postgraduate");
  assert.equal(undergraduate.school.id, postgraduate.school.id);
  assert.ok(undergraduate.origins.includes(ORIGIN) && !undergraduate.origins.includes(GS));
  assert.ok(postgraduate.origins.includes(GS) && !postgraduate.origins.includes(ORIGIN));
  await assert.rejects(gs.invoke("notice.detail", PARAMS), { code: "input_invalid_request" });
});

test("fudan: graduate list accepts WebPlus HTML and direct PDF notices, no binary request", async () => {
  const { result, ctx } = await gs.invoke("notice.list", {}, { routes: GS_ROUTES });
  assert.equal(ctx.fetchCalls.length, 1);
  assert.equal(result.items.length, 3);
  const [article, pdf] = result.items;
  assert.equal(article.source, "研究生院");
  assert.equal(article.publishedAt, "2024-02-29T00:00:00Z");
  assert.equal(pdf.title, "Notice pdf");
  assert.equal(pdf.id, PDF_PATH);
  assert.deepEqual(pdf.attachments, [{ name: "Notice pdf.pdf", url: GS + PDF_PATH, mimeType: "application/pdf" }]);
  const file = await gs.invoke("notice.detail", { id: pdf.id, url: pdf.url });
  assert.equal(file.ctx.fetchCalls.length, 0);
  assert.equal(file.result.title, "guide-01.pdf");
  assert.equal(file.result.attachments[0].url, pdf.url);
  const routes = { [article.url]: { body: DETAIL_HTML.replaceAll(ORIGIN, GS) } };
  const page = await gs.invoke("notice.detail", { id: article.id, url: article.url }, { routes });
  assert.equal(page.result.title, "Test & guide");
  assert.equal(page.result.attachments[0].url, FILE.replace(ORIGIN, GS));
});

test("fudan: PDF IDs reject unsafe paths and cross-origin or mismatched links", async () => {
  for (const params of [
    { id: PDF_PATH, url: ORIGIN + PDF_PATH },
    { id: PDF_PATH, url: GS + PDF_PATH + "?extra=1" },
    { id: "/_upload/article/files/../guide.pdf" },
    { id: "/_upload/article/files/%2e%2e/guide.pdf" },
    { id: "/_upload/article/files/guide.exe" },
    { id: "/other/guide.pdf" },
  ]) {
    await assert.rejects(gs.invoke("notice.detail", params), { code: "input_invalid_request" });
  }
});

test("fudan: logical page sizes preserve every item across source-page boundaries", async () => {
  for (const size of [1, 2, 3, 50]) {
    const ids = [];
    let page = 1;
    while (true) {
      const { result, ctx } = await gs.invoke("notice.list", { page, size }, { routes: GS_ROUTES });
      assert.equal(result.size, Math.min(size, 3));
      assert.ok(result.items.length <= result.size);
      assert.ok(ctx.fetchCalls.length <= 3);
      ids.push(...result.items.map(item => item.id));
      if (!result.hasNext) break;
      assert.ok(++page <= 7);
    }
    assert.deepEqual(ids, ["11", PDF_PATH, "13", "14", "15", "16", "17"]);
  }
});
