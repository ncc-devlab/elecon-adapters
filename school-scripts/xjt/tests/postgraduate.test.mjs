import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compilePackageProject } from "@elecon/cli";
import { errors } from "@elecon/sdk";
import { createAdapterHarness } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import postgraduate from "../src/postgraduate.js";
import undergraduate from "../src/undergraduate.js";

const ORIGIN = "https://gs.xjtu.edu.cn";
const PAGE = `${ORIGIN}/tzgg/pygz.htm`;
const ARCHIVE = `${ORIGIN}/tzgg/pygz/`;
const ARTICLE = `${ORIGIN}/info/1146/90001.htm`;
const harness = createAdapterHarness(postgraduate, { validatorFor });

function list(rows, pager = "") {
  return `<div id="wrapper"><div class="list_right_con">
    <ul>${rows}</ul>${pager ? `<div><table><tr><td>${pager}</td></tr></table></div>` : ""}
  </div></div>`;
}

const ROW = `<li><span class="time fr">2026-09-01</span>
  <a href="../info/1146/90001.htm" title="合成培养通知">截断标题</a></li>`;
const FIRST = list(ROW, '1/3 <a class="Next" href="pygz/2.htm">下页</a><a class="Next" href="pygz/1.htm">尾页</a>');
const DETAIL = `<div id="wrapper"><div class="list_right_con1"><form>
  <div class="con1">合成培养通知</div>
  <div id="vsb_content" class="con3"><p>说明 &amp; 示例<br>第二行</p>
    <script>hidden()</script><style>.hide{}</style>
  </div><ul><li>
    <a href="../../system/_content/download.jsp?wbfileid=10">附件.pdf</a>
    <a href="/system/_content/download.jsp?wbfileid=10#same">重复附件</a>
    <a href="https://dean.xjtu.edu.cn/info/1093/example.pdf">本科附件</a>
    <a href="/go.jsp?name=other.pdf">错误下载地址</a>
  </li></ul>
</form></div></div>`;

test("xjt: school types and origin permissions are independent", async () => {
  const entries = await compilePackageProject(fileURLToPath(new URL("..", import.meta.url)));
  assert.equal(entries.length, 2);
  for (const [id, schoolId, type, label, origin] of [
    ["school-xjtu", "xjtu", "undergraduate", "本科生", "https://dean.xjtu.edu.cn"],
    ["school-xjtu-postgraduate", "xjtu_postgraduate", "postgraduate", "研究生", ORIGIN],
  ]) {
    const entry = entries.find((item) => item.source.manifest.id === id);
    const manifest = entry.source.manifest;
    assert.equal(manifest.schoolId, schoolId);
    assert.equal(manifest.school.id, "xjtu");
    assert.equal(manifest.name, `西安交通大学（${label}）`);
    assert.deepEqual(manifest.school.type, { id: type, name: label });
    const extra = type === "undergraduate"
      ? ["https://jwxt.xjtu.edu.cn"]
      : ["https://gmis.xjtu.edu.cn"];
    const expected = [origin, ...extra, "https://login.xjtu.edu.cn", "https://org.xjtu.edu.cn"];
    assert.deepEqual([...manifest.network.origins].sort(), expected.sort());
    assert.deepEqual(entry.permissions, ["browser"]);
    for (const cap of ["exam.list", "calendar.academic"]) {
      assert.equal(manifest.capabilities.some(({ id }) => id === cap), type === "undergraduate");
    }
    for (const cap of manifest.capabilities.filter((cap) => cap.id.startsWith("notice."))) {
      assert.deepEqual(cap.credentials, []);
      assert.equal(cap.session, undefined);
    }
  }
});

test("xjt: graduate list limits results to unique notices in the correct column", async () => {
  const body = list(`${ROW}
    <li><a href="/info/1146/90001.htm#again">重复</a></li>
    <li><a href="/info/1146/90002.htm">第二条</a><span class="time">2026-02-30</span></li>
    <li><a href="/info/1147/90003.htm">其他栏目</a></li>
    <li><a href="https://dean.xjtu.edu.cn/info/1146/90004.htm">其他源</a></li>
    <li><a href="javascript:void(0)">错误</a></li>`, "1/1");
  const { result, ctx } = await harness.invoke("notice.list", { category: "academic" }, { routes: { [PAGE]: { body } } });
  assert.deepEqual(result, {
    page: 1, hasNext: false,
    items: [
      { id: "90001", title: "合成培养通知", url: ARTICLE, source: "研究生院", category: "academic", tags: ["培养工作"], publishedAt: "2026-09-01T00:00:00Z" },
      { id: "90002", title: "第二条", url: `${ORIGIN}/info/1146/90002.htm`, source: "研究生院", category: "academic", tags: ["培养工作"] },
    ],
  });
  assert.equal(ctx.fetchCalls.length, 1);
  assert.equal(ctx.fetchCalls[0].init.redirect, "manual");
  const limited = await harness.invoke("notice.list", { size: 1 }, { routes: { [PAGE]: { body } } });
  assert.equal(limited.result.items.length, 1);
});

test("xjt: graduate archive page numbering counts down, even with an older last-page label", async () => {
  const rows = ROW.replace("../info/", "../../info/");
  const routes = {
    [PAGE]: { body: FIRST },
    [`${ARCHIVE}2.htm`]: { body: list(rows, '2/3 <a href="1.htm">下页</a>') },
    [`${ARCHIVE}1.htm`]: { body: list(rows, "2/2") },
  };
  for (const page of [2, 3]) {
    const { ctx, result } = await harness.invoke("notice.list", { page }, { routes });
    assert.deepEqual(ctx.fetchCalls.map(({ url }) => url), [PAGE, `${ARCHIVE}${4 - page}.htm`]);
    assert.equal(result.items[0].url, ARTICLE);
    assert.equal(result.page, page);
    assert.equal(result.hasNext, page < 3);
  }
  await assert.rejects(harness.invoke("notice.list", { page: 4 }, { routes }), { code: "input_invalid_request" });
});

test("xjt: empty list and non-academic filter do not mask a changed or unsafe page", async () => {
  const empty = await harness.invoke("notice.list", {}, { routes: { [PAGE]: { body: list("") } } });
  assert.deepEqual(empty.result, { items: [], page: 1, hasNext: false });
  const filtered = await harness.invoke("notice.list", { category: "admin" });
  assert.equal(filtered.ctx.fetchCalls.length, 0);
  assert.deepEqual(filtered.result.items, []);
  for (const [body, code] of [
    ["<div>改版</div>", "source_response_invalid"],
    [list("<li>失效</li>"), "source_response_invalid"],
    [list(ROW, "1/3"), "source_response_invalid"],
    [list(ROW, '1/3 <a href="pygz/3.htm">下页</a>'), "source_response_invalid"],
    [list(ROW, '1/3 <a href="https://wrong.example/2.htm">下页</a>'), "network_denied"],
  ]) {
    await assert.rejects(harness.invoke("notice.list", {}, { routes: { [PAGE]: { body } } }), { code });
  }
});

test("xjt: graduate detail uses its own article layout and safe attachment paths, including id-only lookup", async () => {
  for (const params of [{ id: "90001" }, { id: "90001", url: ARTICLE }]) {
    const { result, ctx } = await harness.invoke("notice.detail", params, { routes: { [ARTICLE]: { body: DETAIL } } });
    assert.deepEqual(result, {
      id: "90001", title: "合成培养通知", url: ARTICLE, content: "说明 & 示例\n第二行",
      attachments: [{ name: "附件.pdf", url: `${ORIGIN}/system/_content/download.jsp?wbfileid=10` }],
    });
    assert.equal(ctx.fetchCalls.length, 1);
  }
  await assert.rejects(harness.invoke("notice.detail", { id: "90001" }, {
    routes: { [ARTICLE]: { body: DETAIL.replace('id="vsb_content"', 'id="new_body"') } },
  }), { code: "source_response_invalid" });
});

test("xjt: parameters, id mismatch and cross-package links fail before requests", async () => {
  for (const params of [{ page: 0 }, { page: 1.5 }, { size: 0 }, { category: "other" }]) {
    await assert.rejects(postgraduate.capabilities["notice.list"]({}, params), { code: "input_invalid_request" });
  }
  for (const params of [
    { id: "../bad" },
    { id: "90002", url: ARTICLE },
    { id: "90001", url: ARTICLE.replace("/1146/", "/1093/") },
    { id: "90001", url: ARTICLE.replace("gs.", "dean.") },
    { id: "90001", url: ARTICLE.replace("https://", "https://user@") },
    { id: "90001", url: ARTICLE + "?unexpected=1" },
  ]) {
    await assert.rejects(harness.invoke("notice.detail", params), { code: "input_invalid_request" });
  }
  const undergrad = createAdapterHarness(undergraduate, { validatorFor });
  for (const url of [ARTICLE, "https://dean.xjtu.edu.cn/content.jsp?wbnewsid=90001&wbnewsid=90002"]) {
    await assert.rejects(undergrad.invoke("notice.detail", { id: "90001", url }), { code: "input_invalid_request" });
  }
});

test("xjt: controlled HTTP, challenge and cancellation errors stay distinct in both capabilities", async () => {
  for (const [capability, params, url] of [["notice.list", {}, PAGE], ["notice.detail", { id: "90001" }, ARTICLE]]) {
    for (const [response, expected] of [
      [{ status: 503, headers: { "Retry-After": "30" } }, { code: "source_unavailable", retryAfterSeconds: 30 }],
      [{ status: 302, headers: { Location: "https://invalid.example/" } }, { code: "network_denied" }],
      [{ body: "<script>var challengeId = 1</script>" }, { code: "source_unavailable" }],
    ]) {
      await assert.rejects(harness.invoke(capability, params, { routes: { [url]: response } }), expected);
    }
    const aborted = errors.cancelled();
    await assert.rejects(harness.invoke(capability, params, { fetch: () => { throw aborted; } }), (e) => e === aborted);
  }
});

test("xjt: explicit size spans unequal graduate archive pages without skipping or repeating articles", async () => {
  const rows = (...ids) => ids.map((id) =>
    `<li><a href="/info/1146/${id}.htm">通知 ${id}</a></li>`).join("");
  const routes = {
    [PAGE]: { body: list(rows(1, 2, 3), '1/3 <a href="pygz/2.htm">下页</a>') },
    [`${ARCHIVE}2.htm`]: { body: list(rows(3, 4, 5, 6, 7), '2/3 <a href="1.htm">下页</a>') },
    [`${ARCHIVE}1.htm`]: { body: list(rows(8, 9), "3/3") },
  };
  const ids = [];
  for (let page = 1; page <= 5; page++) {
    const { result, ctx } = await harness.invoke("notice.list", { page, size: 2 }, { routes });
    assert.equal(result.page, page);
    assert.equal(result.size, 2);
    assert.equal(result.hasNext, page < 5);
    assert.equal(ctx.fetchCalls.length, [1, 2, 2, 3, 3][page - 1]);
    ids.push(...result.items.map((item) => item.id));
  }
  assert.deepEqual(ids, ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  await assert.rejects(harness.invoke("notice.list", { page: 6, size: 2 }, { routes }), { code: "input_invalid_request" });
});

test("xjt: explicit size caps archive reads and does not claim a false end of the feed", async () => {
  let calls = 0;
  const fetch = (url) => {
    calls++;
    const remaining = 8 - calls;
    assert.equal(url, calls === 1 ? PAGE : `${ARCHIVE}${remaining + 1}.htm`);
    const next = calls === 1 ? `pygz/${remaining}.htm` : `${remaining}.htm`;
    return { body: list(ROW.replace("../info/", "/info/").replace("90001", String(calls)), `${calls}/8 <a href="${next}">下页</a>`) };
  };
  await assert.rejects(harness.invoke("notice.list", { page: 500, size: 1 }, { fetch }), {
    code: "input_invalid_request", message: "notice_use_native_pagination",
  });
  assert.equal(calls, 4);
});
