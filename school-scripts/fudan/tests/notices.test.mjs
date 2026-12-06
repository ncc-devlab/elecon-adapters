import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadPackage, validatorFor } from "../../test-support.mjs";

const { capabilities } = await loadPackage(
  fileURLToPath(new URL("../src/index.js", import.meta.url)),
);
const validate = validatorFor("notice.list");
const PAGE = "https://jwc.fudan.edu.cn/9397/list.htm";

function serve(t, html, status = 200) {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls += 1;
    assert.equal(url, PAGE);
    assert.deepEqual(options, { redirect: "manual" });
    return new Response(html, { status });
  };
  return () => calls;
}

function assertResult(result) {
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
}

test("fudan: emits same-origin article links with parsed titles and dates", async (t) => {
  const calls = serve(
    t,
    `<a href="/info/1001/90001.htm">Outside list</a>
     <div class="wp_article_list">
       <a href="/aa/bb/c9397a90002/page.htm" title="Complete &amp; synthetic title" data-date="2024-2-29">Short</a>
       <a href="/aa/bb/c9397a90002/page.htm#again">Duplicate</a>
       <a href="../info/1001/90003.htm" data-date="2026-02-30">Unknown date</a>
       <a href="/9397/list2.htm">Next page</a>
       <a href="javascript:alert(1)">Unsafe</a>
       <a href="https://elsewhere.example/info/1001/90004.htm">Elsewhere</a>
       <a href="https://example@jwc.fudan.edu.cn/info/1001/90005.htm">User info</a>
     </div>`,
  );
  const result = await capabilities["notice.list"]({}, {});
  assertResult(result);
  assert.deepEqual(result.items.map(({ id }) => id), ["90002", "90003"]);
  assert.equal(result.items[0].title, "Complete & synthetic title");
  assert.equal(result.items[0].publishedAt, "2024-02-29T00:00:00Z");
  assert.equal(result.items[1].url, "https://jwc.fudan.edu.cn/info/1001/90003.htm");
  assert.equal(Object.hasOwn(result.items[1], "publishedAt"), false);
  assert.equal(calls(), 1);
});

test("fudan: recognized empty list is distinct from a changed page", async (t) => {
  serve(t, '<div class="wp_article_list"></div>');
  assert.deepEqual(await capabilities["notice.list"]({}, {}), { items: [] });
  serve(t, "<html><body>sign in</body></html>");
  await assert.rejects(capabilities["notice.list"]({}, {}), { message: "notice_page_changed" });
});

for (const [name, status, error] of [
  ["HTTP failure", 503, "notice_http_failed"],
  ["redirect", 302, "notice_http_failed"],
]) {
  test(`fudan: ${name} fails explicitly`, async (t) => {
    serve(t, "unavailable", status);
    await assert.rejects(capabilities["notice.list"]({}, {}), { message: error });
  });
}

test("fudan: invalid page and size fail before networking", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => {
    throw new Error("unexpected_network");
  };
  for (const params of [{ page: 2 }, { size: 0 }, { size: 1.5 }]) {
    await assert.rejects(capabilities["notice.list"]({}, params), /notice_(pagination_unsupported|size_invalid)/);
  }
});

test("fudan: category and size only filter the first source page", async (t) => {
  serve(
    t,
    `<div class="wp_article_list">
       <a href="/info/1001/90001.htm">One</a>
       <a href="/info/1001/90002.htm">Two</a>
     </div>`,
  );
  const result = await capabilities["notice.list"]({}, { page: 1, category: "academic", size: 1 });
  assertResult(result);
  assert.equal(result.items.length, 1);
  assert.deepEqual(await capabilities["notice.list"]({}, { category: "event" }), { items: [] });
});
