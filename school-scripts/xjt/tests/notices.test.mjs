import assert from "node:assert/strict";
import test from "node:test";
import { createAdapterHarness } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import undergraduate from "../src/undergraduate.js";

const PAGE = "https://dean.xjtu.edu.cn/";
const ARTICLE = PAGE + "info/1093/90001.htm";

function serve(body, status = 200, url = PAGE) {
  let count = 0;
  const harness = createAdapterHarness(undergraduate, {
    // Invalid requests exercise the script's own parameter checks.
    validatorFor: name => name.startsWith("params.") ? undefined : validatorFor(name),
    defaults: {
      allowedCredentials: [],
      fetch(target, init) {
        count++;
        assert.notEqual(body, undefined, "unexpected_network");
        assert.equal(target, url);
        assert.equal(init.redirect, "manual");
        assert.equal(init.headers?.Cookie, undefined);
        return { body, status };
      },
    },
  });
  return {
    calls: () => count,
    list: async (params = {}) => (await harness.invoke("notice.list", params)).result,
    detail: async params => (await harness.invoke("notice.detail", params)).result,
  };
}

test("xjt: emits only notices from the 通知公告 section", async () => {
  const h = serve(
    `<div class="tz"><h2>教学资源</h2><ul><li><a href="info/1000/90000.htm">Other</a></li></ul></div>
     <div class="tz"><h2>通知公告</h2><ul>
       <li><a href="info/1093/90001.htm" title="示例教学安排通知">截断标题</a><span>2026-06-12</span></li>
       <li><a href="/info/1093/90002.htm">示例课程调整 &amp; 说明</a></li>
     </ul></div>`,
  );
  const result = await h.list();
  assert.deepEqual(result.items, [
    {
      id: "90001",
      title: "示例教学安排通知",
      url: "https://dean.xjtu.edu.cn/info/1093/90001.htm",
      category: "academic",
      source: "教务处",
      publishedAt: "2026-06-12T00:00:00Z",
    },
    {
      id: "90002",
      title: "示例课程调整 & 说明",
      url: "https://dean.xjtu.edu.cn/info/1093/90002.htm",
      category: "academic",
      source: "教务处",
    },
  ]);
  assert.equal(h.calls(), 1);
});

test("xjt: unsafe links, duplicates and invalid dates are not emitted", async () => {
  const h = serve(
    `<div class="tz"><h2>通知公告</h2><ul>
       <li><a href="/info/1093/90003.htm">Example</a><span>2026.02.30</span></li>
       <li><a href="/info/1093/90003.htm#again">Duplicate</a></li>
       <li><a href="javascript:alert(1)">Unsafe</a></li>
       <li><a href="//elsewhere.example/info/1093/90004.htm">Elsewhere</a></li>
       <li><a href="https://example@dean.xjtu.edu.cn/info/1093/90005.htm">User info</a></li>
       <li><a href="index/list.htm">Navigation</a></li>
     </ul></div>`,
  );
  const result = await h.list();
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "90003");
  assert.equal(Object.hasOwn(result.items[0], "publishedAt"), false);
});

test("xjt: recognized empty list is valid", async () => {
  const h = serve('<div class="tz"><h2>通知公告</h2><ul></ul></div>');
  assert.deepEqual(await h.list(), { items: [] });
});

for (const [name, body, status, error] of [
  ["HTTP failure", "unavailable", 503, "notice_http_failed"],
  ["redirect", "login", 302, "notice_http_failed"],
  ["challenge", '<script>var challengeId = "synthetic";</script>', 200, "notice_challenge_required"],
  ["alternate challenge", '<script>fetch("/dynamic_challenge")</script>', 200, "notice_challenge_required"],
  ["changed page", "<html>maintenance</html>", 200, "notice_page_changed"],
]) {
  test(`xjt: ${name} fails without retries`, async () => {
    const h = serve(body, status);
    await assert.rejects(h.list(), { message: error });
    assert.equal(h.calls(), 1);
  });
}

test("xjt: invalid page and size fail before networking", async () => {
  const h = serve();
  for (const params of [{ page: 2 }, { size: 0 }, { size: 1.5 }]) {
    await assert.rejects(h.list(params), /notice_(pagination_unsupported|size_invalid)/);
  }
});

test("xjt: content.jsp links keep id and same-origin URL", async () => {
  const h = serve(
    `<div class="tz"><h2>通知公告</h2><ul>
       <li><a href="content.jsp?urltype=news.NewsContentUrl&wbtreeid=1101&wbnewsid=90006" title="教材通知">教材通知</a><span>2026-06-14</span></li>
     </ul></div>`,
  );
  assert.deepEqual(await h.list(), {
    items: [
      {
        id: "90006",
        title: "教材通知",
        url: "https://dean.xjtu.edu.cn/content.jsp?urltype=news.NewsContentUrl&wbtreeid=1101&wbnewsid=90006",
        category: "academic",
        source: "教务处",
        publishedAt: "2026-06-14T00:00:00Z",
      },
    ],
  });
});

test("xjt: notice.detail extracts plain text and attachment links", async () => {
  const h = serve(
    `<div class="art-main">
       <div class="art-tit cont-tit"><h3>示例教学安排通知</h3><p><span>发布日期: 2026-06-12</span></p></div>
       <div id="vsb_content"><html><body><div class="v_news_content">
         <style>.x { color: red; }</style>
         <p>第一段 &amp; 说明</p>
         <script>alert('ignored')</script>
         <p>第二段<br>换行</p>
       </div></body></html></div>
       <ul>
         <li>附件【<a href="/system/_content/download.jsp?urltype=news.DownloadAttachUrl&owner=1&wbfileid=2">安排表.pdf</a>】</li>
         <li><a href="https://example.com/x.pdf">外部链接</a></li>
         <li><a href="/system/_content/download.jsp?urltype=news.DownloadAttachUrl&owner=1&wbfileid=2">重复附件</a></li>
       </ul>
     </div>`,
    200, ARTICLE,
  );
  const result = await h.detail({ id: "90001", url: ARTICLE });
  assert.equal(result.id, "90001");
  assert.equal(result.title, "示例教学安排通知");
  assert.match(result.content, /第一段 & 说明/);
  assert.match(result.content, /第二段\n换行/);
  assert.doesNotMatch(result.content, /alert|color: red/);
  assert.deepEqual(result.attachments, [
    {
      name: "安排表.pdf",
      url: "https://dean.xjtu.edu.cn/system/_content/download.jsp?urltype=news.DownloadAttachUrl&owner=1&wbfileid=2",
    },
  ]);
});

test("xjt: notice.detail rejects invalid id, cross-origin url and missing article", async () => {
  const h = serve();
  await assert.rejects(h.detail({ id: " " }), { message: "notice_invalid_id" });
  await assert.rejects(
    h.detail({ id: "90001", url: "https://example.com/info/1093/90001.htm" }),
    { message: "notice_invalid_url" },
  );
  await assert.rejects(
    h.detail({ id: "90002", url: ARTICLE }),
    { message: "notice_invalid_url" },
  );
});

for (const [name, body, status, error] of [
  ["detail HTTP failure", "unavailable", 503, "notice_http_failed"],
  ["detail redirect", "login", 302, "notice_http_failed"],
  ["detail challenge", '<script>var challengeId = "synthetic";</script>', 200, "notice_challenge_required"],
  ["detail changed page", "<html>maintenance</html>", 200, "notice_layout_changed"],
]) {
  test(`xjt: ${name} fails without retries`, async () => {
    const h = serve(body, status, ARTICLE);
    await assert.rejects(h.detail({ id: "90001", url: ARTICLE }), { message: error });
    assert.equal(h.calls(), 1);
  });
}

test("xjt: both dean homepage columns are read, with no guessed year for month-day labels", async () => {
  const h = serve(`<div class="tz"><h2>通知公告</h2>
    <ul><li><a href="/info/1093/90001.htm">甲</a><span>12-31</span></li></ul>
    <ul><li><a href="/info/1093/90002.htm">乙</a><span>01-01</span></li>
        <li><a href="/info/1093/90001.htm">重复</a></li></ul>
  </div>`);
  const result = await h.list();
  assert.deepEqual(result.items.map((item) => item.id), ["90001", "90002"]);
  assert.ok(result.items.every((item) => !Object.hasOwn(item, "publishedAt")));
});

test("xjt: a small requested page advances inside the dean homepage", async () => {
  const h = serve(`<div class="tz"><h2>通知公告</h2>
    <ul><li><a href="/info/1093/90001.htm">甲</a></li><li><a href="/info/1093/90002.htm">乙</a></li></ul>
    <ul><li><a href="/info/1093/90003.htm">丙</a></li></ul>
  </div>`);
  for (const page of [1, 2]) {
    const result = await h.list({ page, size: 2 });
    assert.deepEqual(result.items.map((item) => item.id), page === 1 ? ["90001", "90002"] : ["90003"]);
    assert.equal(result.hasNext, page === 1);
    assert.equal(result.page, page);
    assert.equal(result.size, 2);
  }
  assert.equal(h.calls(), 2);
});
