import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadPackage, validatorFor } from "../../test-support.mjs";

const { capabilities } = await loadPackage(
  fileURLToPath(new URL("../src/index.js", import.meta.url)),
);
const validate = validatorFor("notice.list");
const validateDetail = validatorFor("notice.detail");
const PAGE_PREFIX = "https://app.cs.tsinghua.edu.cn/api/announce?page=";

function serve(t, pages) {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls += 1;
    assert.equal(options?.redirect, "manual");
    const match = /^https:\/\/app\.cs\.tsinghua\.edu\.cn\/api\/announce\?page=(\d+)&version=0\.0\.0$/.exec(
      String(url),
    );
    if (!match) throw new Error(`unexpected_url:${url}`);
    const spec = pages[Number(match[1])] ?? { status: 200, body: [] };
    const body = typeof spec.body === "string" ? spec.body : JSON.stringify(spec.body);
    return new Response(body, { status: spec.status ?? 200 });
  };
  return () => calls;
}

function assertResult(result) {
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
}

test("thu: emits public announcements with Shanghai timestamps", async (t) => {
  const calls = serve(t, {
    1: {
      body: [
        {
          id: 74,
          title: "关于登录需要人脸或指纹的说明",
          content: "正文说明",
          author: "ajax",
          createdTime: "2026-11-27T09:44:08.909441",
          visibleNotAfter: "3.21.1",
        },
        {
          id: 70,
          title: "更新时遇到 TUNA mirror 报错解决方案",
          content: "另一条正文",
          createdTime: "2026-10-10T12:06:30",
        },
      ],
    },
  });
  const result = await capabilities["notice.list"]({}, {});
  assertResult(result);
  assert.equal(result.page, 1);
  assert.equal(result.sourceSystem, "thu-info-app");
  assert.deepEqual(result.items, [
    {
      id: "74",
      title: "关于登录需要人脸或指纹的说明",
      category: "admin",
      source: "清华大学信息化",
      publishedAt: "2026-11-27T01:44:08.909Z",
    },
    {
      id: "70",
      title: "更新时遇到 TUNA mirror 报错解决方案",
      category: "admin",
      source: "清华大学信息化",
      publishedAt: "2026-10-10T04:06:30.000Z",
    },
  ]);
  assert.equal(calls(), 1);
});

test("thu: supports page and size, and recognizes an empty page", async (t) => {
  serve(t, {
    2: {
      body: [
        { id: 55, title: "第二页第一条", createdTime: "2025-06-04T04:27:29" },
        { id: 54, title: "第二页第二条", createdTime: "invalid" },
      ],
    },
  });
  const page2 = await capabilities["notice.list"]({}, { page: 2, size: 1 });
  assertResult(page2);
  assert.equal(page2.page, 2);
  assert.equal(page2.size, 1);
  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0].id, "55");

  const page3 = await capabilities["notice.list"]({}, { page: 3 });
  assertResult(page3);
  assert.deepEqual(page3.items, []);
});

test("thu: category filter is local and unknown categories return empty without fetch", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => {
    throw new Error("unexpected_network");
  };
  assert.deepEqual(await capabilities["notice.list"]({}, { category: "academic" }), { items: [] });
});

test("thu: malformed entries are skipped and page structure changes fail", async (t) => {
  serve(t, {
    1: {
      body: [
        { id: "", title: "缺少 id" },
        { id: 56, title: "  " },
        { id: 57, title: "有效公告", createdTime: "2025-06-04T12:04:12.350881" },
        { id: 57, title: "重复公告" },
      ],
    },
  });
  const result = await capabilities["notice.list"]({}, {});
  assertResult(result);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "57");
});

test("thu: notice.detail finds content across bounded pages", async (t) => {
  const calls = serve(t, {
    1: { body: [{ id: 74, title: "第一页", content: "第一页正文" }] },
    2: { body: [{ id: 55, title: "目标公告", content: "公告正文内容" }] },
  });
  const result = await capabilities["notice.detail"]({}, { id: "55" });
  assert.equal(validateDetail(result), true, JSON.stringify(validateDetail.errors));
  assert.deepEqual(result, { id: "55", title: "目标公告", content: "公告正文内容" });
  assert.equal(calls(), 2);
});

test("thu: notice.detail fails when missing or invalid without unsafe networks", async (t) => {
  serve(t, { 1: { body: [{ id: 74, title: "第一页" }] } });
  await assert.rejects(capabilities["notice.detail"]({}, { id: "999" }), { message: "notice_missing" });
  await assert.rejects(capabilities["notice.detail"]({}, { id: "bad id" }), { message: "notice_invalid_id" });
});

for (const [name, spec, error] of [
  ["HTTP failure", { status: 503, body: "unavailable" }, "notice_http_failed"],
  ["redirect", { status: 302, body: "login" }, "notice_http_failed"],
  ["non-JSON", { status: 200, body: "<html>changed</html>" }, "notice_page_changed"],
  ["non-array", { status: 200, body: { items: [] } }, "notice_page_changed"],
]) {
  test(`thu: ${name} fails without retries`, async (t) => {
    serve(t, { 1: spec });
    await assert.rejects(capabilities["notice.list"]({}, {}), { message: error });
  });
}

test("thu: invalid page and size fail before networking", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => {
    throw new Error("unexpected_network");
  };
  for (const params of [{ page: 0 }, { page: 1.5 }, { size: 0 }, { size: 101 }, { size: 1.5 }]) {
    await assert.rejects(capabilities["notice.list"]({}, params), /notice_(page|size)_invalid/);
  }
});
