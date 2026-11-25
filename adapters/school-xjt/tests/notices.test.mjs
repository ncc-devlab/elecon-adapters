import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertCapabilityResult, assertImplementedCapabilities, loadAdapter } from "../../../scripts/test-support.mjs";

const module = await loadAdapter(fileURLToPath(new URL("../index.js", import.meta.url)));
const { capabilities } = module;
const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const capability = manifest.capabilities[0];

test("XJTU: manifest declares exactly the implemented capability", () => {
  assertImplementedCapabilities(manifest, module);
});
const html = readFileSync(new URL("../fixtures/notices.html", import.meta.url), "utf8");

function serve(t, body, status = 200) {
  return t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://dean.xjtu.edu.cn/");
    assert.deepEqual(options, { redirect: "manual" });
    return new Response(body, { status });
  });
}

test("XJTU: synthetic first page emits only notices with exact schema", async (t) => {
  const request = serve(t, html);
  const result = await capabilities["notice.list"]({}, {});
  assert.deepEqual(result, { items: [
    { id: "90001", title: "示例教学安排通知", url: "https://dean.xjtu.edu.cn/info/1093/90001.htm", category: "academic", source: "教务处", publishedAt: "2026-06-12T00:00:00Z" },
    { id: "90002", title: "示例课程调整 & 说明", url: "https://dean.xjtu.edu.cn/info/1093/90002.htm", category: "academic", source: "教务处" },
  ] });
  assertCapabilityResult(capability, result);
  assert.equal(request.mock.callCount(), 1);
});

test("XJTU: unsafe/off-origin links, duplicates and invalid dates are not emitted", async (t) => {
  serve(t, `<div class="tz"><h2>通知公告</h2><ul>
    <li><a href="/info/1093/90003.htm">Example</a><span>2026.02.30</span></li>
    <li><a href="/info/1093/90003.htm#again">Duplicate</a></li>
    <li><a href="javascript:alert(1)">Unsafe</a></li>
    <li><a href="//elsewhere.example/info/1093/90004.htm">Elsewhere</a></li>
    <li><a href="https://example@dean.xjtu.edu.cn/info/1093/90005.htm">User info</a></li>
    <li><a href="index/list.htm">Navigation</a></li>
  </ul></div>`);
  const result = await capabilities["notice.list"]({}, {});
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "90003");
  assert.equal(Object.hasOwn(result.items[0], "publishedAt"), false);
  assertCapabilityResult(capability, result);
});

test("XJTU: recognized empty list is valid", async (t) => {
  serve(t, '<div class="tz"><h2>通知公告</h2><ul></ul></div>');
  assert.deepEqual(await capabilities["notice.list"]({}, {}), { items: [] });
});

for (const [name, body, status, error] of [
  ["HTTP failure", "unavailable", 503, "notice_http_failed"],
  ["redirect", "login", 302, "notice_http_failed"],
  ["challenge", '<script>var challengeId = "synthetic";</script>', 200, "notice_challenge_required"],
  ["alternate challenge", '<script>fetch("/dynamic_challenge")</script>', 200, "notice_challenge_required"],
  ["changed page", "<html>maintenance</html>", 200, "notice_page_changed"],
]) {
  test(`XJTU: ${name} fails without POST or retries`, async (t) => {
    const request = serve(t, body, status);
    await assert.rejects(capabilities["notice.list"]({}, {}), { message: error });
    assert.equal(request.mock.callCount(), 1);
  });
}

test("XJTU: transport errors propagate", async (t) => {
  const failure = new Error("synthetic_transport_failure");
  const request = t.mock.method(globalThis, "fetch", async () => { throw failure; });
  await assert.rejects(capabilities["notice.list"]({}, {}), (error) => error === failure);
  assert.equal(request.mock.callCount(), 1);
});

test("XJTU: unsupported paging and size fail before networking", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected_network"); });
  for (const params of [{ page: 2 }, { size: 0 }, { size: 1.5 }]) {
    await assert.rejects(capabilities["notice.list"]({}, params), /notice_(pagination_unsupported|size_invalid)/);
  }
  assert.equal(request.mock.callCount(), 0);
});

test("XJTU: category and size filter the one page", async (t) => {
  serve(t, html);
  const result = await capabilities["notice.list"]({}, { category: "academic", size: 1 });
  assert.equal(result.items.length, 1);
  assertCapabilityResult(capability, result);
  assert.deepEqual(await capabilities["notice.list"]({}, { category: "event" }), { items: [] });
});
