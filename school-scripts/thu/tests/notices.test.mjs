import assert from "node:assert/strict";
import test from "node:test";
import { errors } from "@elecon/sdk";
import { createMockContext } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import { capabilities } from "../src/index.js";

const ORIGIN = "https://app.cs.tsinghua.edu.cn";
const url = (page) => ORIGIN + "/api/announce?page=" + page + "&version=0.0.0";
const row = (id) => ({ id, title: "合成公告 " + id, content: "正文 " + id });

function mock(...pages) {
  const routes = {};
  for (const [i, page] of pages.entries()) {
    routes[url(i + 1)] = Array.isArray(page) ? { json: page } : page;
  }
  return createMockContext({ allowedOrigins: [ORIGIN], routes });
}

async function invoke(ctx, capability, params = {}) {
  const result = await capabilities[capability](ctx, params);
  const validate = validatorFor(capability);
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  return result;
}

test("thu: reports the application as source, preserving plain text and Shanghai time", async () => {
  const ctx = mock([{
    id: 11, title: "  合成\t公告  ", content: " 首段\r\n\r\n第二段  内容 ",
    createdTime: "2026-11-27T09:44:08.909441", visibleNotAfter: "2.0.0", visibleExact: "3.0.1",
  }], []);
  const result = await invoke(ctx, "notice.list");
  assert.equal(result.sourceSystem, "thu-info-app");
  assert.deepEqual(result.items, [{
    id: "11", title: "合成 公告", content: "首段\n\n第二段  内容", source: "THU Info",
    category: "admin", publishedAt: "2026-11-27T01:44:08.909Z",
  }]);
  assert.equal(result.hasNext, false);
  assert.deepEqual(ctx.fetchCalls, [1, 2].map(page => ({ url: url(page), init: { redirect: "manual" } })));
});

test("thu: explicit offsets take precedence, impossible calendar dates and malformed times are omitted", async () => {
  const times = ["2024-02-29 12:30", "2026-04-01T08:00:00Z", "2026-04-01T08:00:00+02:00",
    "2026-02-29T06:01:00", "2026-11-31T08:30:00", "bad", "2026-03-10T24:30:00"];
  const ctx = mock(times.map((createdTime, index) => ({ ...row(index + 1), createdTime })), []);
  const result = await invoke(ctx, "notice.list");
  assert.deepEqual(result.items.map(item => item.publishedAt), [
    "2024-02-29T04:30:00.000Z", "2026-04-01T08:00:00.000Z", "2026-04-01T06:00:00.000Z",
    undefined, undefined, undefined, undefined,
  ]);
});

test("thu: default pagination exposes load-more only with evidence from the next source page", async () => {
  const ctx = mock([row(1), row(2)], [row(3)], []);
  const first = await invoke(ctx, "notice.list");
  assert.equal(first.page, 1);
  assert.equal(first.hasNext, true);
  assert.deepEqual(first.items.map(item => item.id), ["1", "2"]);
  const last = await invoke(ctx, "notice.list", { page: 2 });
  assert.deepEqual(last.items.map(item => item.id), ["3"]);
  assert.equal(last.hasNext, false);
  const after = await invoke(ctx, "notice.list", { page: 3 });
  assert.deepEqual(after.items, []);
  assert.equal(after.hasNext, false);
});

test("thu: size re-pages across API boundaries without dropping or duplicating announcements", async () => {
  const ctx = mock([row(1), row(2), row(3)], [row(3), row(4), row(5)], []);
  for (const [page, ids, hasNext] of [[1, ["1", "2"], true], [2, ["3", "4"], true], [3, ["5"], false]]) {
    const result = await invoke(ctx, "notice.list", { page, size: 2 });
    assert.equal(result.page, page);
    assert.equal(result.size, 2);
    assert.equal(result.hasNext, hasNext);
    assert.deepEqual(result.items.map(item => item.id), ids);
  }
});

test("thu: invalid input and unrelated categories make no requests", async () => {
  const ctx = mock();
  const result = await invoke(ctx, "notice.list", { category: "academic" });
  assert.deepEqual(result.items, []);
  for (const params of [
    { page: 0 }, { page: 1.5 }, { page: Number.MAX_SAFE_INTEGER },
    { size: 0 }, { size: 101 }, { size: 1.5 }, { category: "other" },
  ]) {
    await assert.rejects(invoke(ctx, "notice.list", params), { code: "input_invalid_request" });
  }
  for (const id of ["bad id", "", "https://elsewhere.invalid"]) {
    await assert.rejects(invoke(ctx, "notice.detail", { id }), { code: "input_invalid_request" });
  }
  assert.equal(ctx.fetchCalls.length, 0);
});

test("thu: skips isolated bad entries and deduplicates IDs, rejects all-invalid or repeated pages", async () => {
  const malformed = [{ id: "", title: "missing" }, { id: 56, title: "  " }, { id: 57, title: {} }, null];
  const ctx = mock([...malformed, row(1), row("1")], []);
  const result = await invoke(ctx, "notice.list");
  assert.deepEqual(result.items.map(item => item.id), ["1"]);
  for (const invalid of [mock(malformed), mock([row(1)], [row(1)])]) {
    await assert.rejects(invoke(invalid, "notice.list"), { code: "source_response_invalid" });
  }
});

test("thu: detail uses the same plain text, never a supplied URL, and stops at the match", async () => {
  const ctx = mock([row(1)], [{ ...row(2), content: "第一段\r第二段" }]);
  const detail = await invoke(ctx, "notice.detail", { id: "2", url: "https://elsewhere.invalid" });
  assert.deepEqual(detail, { id: "2", title: row(2).title, content: "第一段\n第二段" });
  assert.deepEqual(ctx.fetchCalls.map(call => call.url), [url(1), url(2)]);
});

test("thu: missing detail and a source that never terminates cannot become silent empty results", async () => {
  const ctx = mock([row(1)], []);
  await assert.rejects(invoke(ctx, "notice.detail", { id: "42" }), { message: "notice_missing" });
  const endless = mock(...Array.from({ length: 8 }, (_, i) => [row(i + 1)]));
  await assert.rejects(invoke(endless, "notice.detail", { id: "42" }), { message: "notice_pagination_limit" });
  assert.equal(endless.fetchCalls.length, 8);
});

for (const [name, response, error] of [
  ["maintenance", { status: 503, headers: { "retry-after": "60" } }, { code: "source_unavailable", retryAfterSeconds: 60 }],
  ["maintenance with HTTP 200", { body: "<html>系统维护中</html>" }, { code: "source_unavailable" }],
  ["redirect", { status: 302, headers: { location: "https://elsewhere.invalid" } }, { code: "network_denied" }],
  ["non-JSON", { body: "<html>changed</html>" }, { code: "source_response_invalid" }],
  ["non-array", { json: { items: [] } }, { code: "source_response_invalid" }],
]) {
  test(`thu: ${name} fails without retry`, async () => {
    const ctx = mock(response);
    await assert.rejects(invoke(ctx, "notice.list"), error);
    assert.equal(ctx.fetchCalls.length, 1);
  });
}

test("thu: body-read cancellation propagates unchanged, including during lookahead", async () => {
  const cancelled = errors.cancelled();
  const body = new Response();
  body.text = body.json = async () => { throw cancelled; };
  const ctx = mock([row(1)], body);
  await assert.rejects(invoke(ctx, "notice.list"), error => error === cancelled);
});
