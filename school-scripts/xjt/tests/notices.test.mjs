import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadPackage, validatorFor } from "../../test-support.mjs";

const { capabilities } = await loadPackage(
  fileURLToPath(new URL("../src/index.js", import.meta.url)),
);
const validate = validatorFor("notice.list");
const PAGE = "https://dean.xjtu.edu.cn/";

function serve(t, body, status = 200) {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls += 1;
    assert.equal(url, PAGE);
    assert.deepEqual(options, { redirect: "manual" });
    return new Response(body, { status });
  };
  return () => calls;
}

function assertResult(result) {
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
}

test("xjt: emits only notices from the 通知公告 section", async (t) => {
  const calls = serve(
    t,
    `<div class="tz"><h2>教学资源</h2><ul><li><a href="info/1000/90000.htm">Other</a></li></ul></div>
     <div class="tz"><h2>通知公告</h2><ul>
       <li><a href="info/1093/90001.htm" title="示例教学安排通知">截断标题</a><span>2026-06-12</span></li>
       <li><a href="/info/1093/90002.htm">示例课程调整 &amp; 说明</a></li>
     </ul></div>`,
  );
  const result = await capabilities["notice.list"]({}, {});
  assertResult(result);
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
  assert.equal(calls(), 1);
});

test("xjt: unsafe links, duplicates and invalid dates are not emitted", async (t) => {
  serve(
    t,
    `<div class="tz"><h2>通知公告</h2><ul>
       <li><a href="/info/1093/90003.htm">Example</a><span>2026.02.30</span></li>
       <li><a href="/info/1093/90003.htm#again">Duplicate</a></li>
       <li><a href="javascript:alert(1)">Unsafe</a></li>
       <li><a href="//elsewhere.example/info/1093/90004.htm">Elsewhere</a></li>
       <li><a href="https://example@dean.xjtu.edu.cn/info/1093/90005.htm">User info</a></li>
       <li><a href="index/list.htm">Navigation</a></li>
     </ul></div>`,
  );
  const result = await capabilities["notice.list"]({}, {});
  assertResult(result);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "90003");
  assert.equal(Object.hasOwn(result.items[0], "publishedAt"), false);
});

test("xjt: recognized empty list is valid", async (t) => {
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
  test(`xjt: ${name} fails without retries`, async (t) => {
    serve(t, body, status);
    await assert.rejects(capabilities["notice.list"]({}, {}), { message: error });
  });
}

test("xjt: invalid page and size fail before networking", async (t) => {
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
