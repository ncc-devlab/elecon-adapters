import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertCapabilityResult, assertImplementedCapabilities, loadAdapter } from "../../../scripts/test-support.mjs";

const module = await loadAdapter(fileURLToPath(new URL("../index.js", import.meta.url)));
const { capabilities } = module;
const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const capability = manifest.capabilities[0];

test("Fudan: manifest declares exactly the implemented capability", () => {
  assertImplementedCapabilities(manifest, module);
});
const fixture = JSON.parse(readFileSync(new URL("../fixtures/notice.list.json", import.meta.url), "utf8"));
const page = "https://jwc.fudan.edu.cn/9397/list.htm";

function serve(t, html, status = 200) {
  return t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, page);
    assert.deepEqual(options, { redirect: "manual" });
    return new Response(html, { status });
  });
}

test("Fudan: synthetic historical fixture returns the exact notice contract", async (t) => {
  const request = serve(t, fixture.responses.page.body);
  const result = await capabilities["notice.list"]({}, {});
  assert.deepEqual(result, fixture.expected);
  assertCapabilityResult(capability, result);
  assert.equal(request.mock.callCount(), 1);
});

test("Fudan: article ids, title, relative URLs, dates and duplicate navigation", async (t) => {
  serve(t, `<a href="/info/1001/90001.htm">Outside list</a>
    <div class="wp_article_list">
      <a href="/aa/bb/c9397a90002/page.htm" title="Complete &amp; synthetic title" data-date="2024-2-29">Short</a>
      <a href="/aa/bb/c9397a90002/page.htm#again">Duplicate</a>
      <a href="../info/1001/90003.htm" data-date="2026-02-30">Unknown date</a>
      <a href="/9397/list2.htm">Next page</a><a href="javascript:alert(1)">Unsafe</a>
      <a href="https://elsewhere.example/info/1001/90004.htm">Elsewhere</a>
      <a href="https://example@jwc.fudan.edu.cn/info/1001/90005.htm">User info</a>
    </div>`);
  const result = await capabilities["notice.list"]({}, {});
  assert.deepEqual(result.items.map(({ id }) => id), ["90002", "90003"]);
  assert.equal(result.items[0].title, "Complete & synthetic title");
  assert.equal(result.items[0].publishedAt, "2024-02-29T00:00:00Z");
  assert.equal(result.items[1].url, "https://jwc.fudan.edu.cn/info/1001/90003.htm");
  assert.equal(Object.hasOwn(result.items[1], "publishedAt"), false);
  assertCapabilityResult(capability, result);
});

test("Fudan: recognized empty list is distinct from changed or login pages", async (t) => {
  serve(t, '<div class="wp_article_list"></div>');
  assert.deepEqual(await capabilities["notice.list"]({}, {}), { items: [] });
});

for (const [name, html, status, error] of [
  ["HTTP failure", "unavailable", 503, "notice_http_failed"],
  ["redirect", "login", 302, "notice_http_failed"],
  ["changed page", "<html><body>sign in</body></html>", 200, "notice_page_changed"],
]) {
  test(`Fudan: ${name} fails explicitly`, async (t) => {
    const request = serve(t, html, status);
    await assert.rejects(capabilities["notice.list"]({}, {}), { message: error });
    assert.equal(request.mock.callCount(), 1);
  });
}

test("Fudan: network errors propagate without retries", async (t) => {
  const failure = new Error("synthetic_transport_failure");
  const request = t.mock.method(globalThis, "fetch", async () => { throw failure; });
  await assert.rejects(capabilities["notice.list"]({}, {}), (error) => error === failure);
  assert.equal(request.mock.callCount(), 1);
});

test("Fudan: unsupported pages and invalid sizes fail before networking", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected_network"); });
  for (const params of [{ page: 2 }, { size: 0 }, { size: 1.5 }]) {
    await assert.rejects(capabilities["notice.list"]({}, params), /notice_(pagination_unsupported|size_invalid)/);
  }
  assert.equal(request.mock.callCount(), 0);
});

test("Fudan: category filtering and size only select from the first source page", async (t) => {
  serve(t, fixture.responses.page.body);
  const result = await capabilities["notice.list"]({}, { page: 1, category: "academic", size: 1 });
  assert.equal(result.items.length, 1);
  assertCapabilityResult(capability, result);
  assert.deepEqual(await capabilities["notice.list"]({}, { category: "event" }), { items: [] });
});
