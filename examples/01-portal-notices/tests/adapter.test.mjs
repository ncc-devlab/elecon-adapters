import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { compilePackageProject } from "@elecon/cli";
import { createMockContext, withMockElecon } from "@elecon/sdk/testing";
import { assertValidSchema } from "../../test-support.mjs";
import { capabilities } from "../src/index.js";

const projectDir = fileURLToPath(new URL("..", import.meta.url));
const ORIGIN = "https://example1.sandbox.elecon.app";

const SAMPLE_LIST_HTML = `<!DOCTYPE html><html><body>
  <ul class="notice-list">
    <li class="notice-item is-pinned">
      <span class="notice-dept">[教务处]</span>
      <a class="notice-link" href="/notices/detail/n-2026-001.htm" title="[置顶] 选课通知完整标题">截断...</a>
      <span class="notice-date">2026年09月10日</span>
    </li>
    <li class="notice-item">
      <span class="notice-dept">[图书馆]</span>
      <a class="notice-link" href="./detail/n-2026-002.htm"><span>  图书馆 &amp; 自习室安排  </span></a>
      <span class="notice-date">2026-09-08</span>
    </li>
    <li class="notice-item is-pinned">
      <span class="notice-dept">[教务处]</span>
      <a class="notice-link" href="/notices/detail/n-2026-001.htm#dup" title="重复条目">重复</a>
      <span class="notice-date">2026/09/10</span>
    </li>
    <li class="notice-item">
      <span class="notice-dept">[外链]</span>
      <a class="notice-link" href="javascript:void(0)">非法脚本链接</a>
      <span class="notice-date">2026-09-01</span>
    </li>
    <li class="notice-item">
      <span class="notice-dept">[外链]</span>
      <a class="notice-link" href="https://evil.example.invalid/phish">钓鱼外链</a>
      <span class="notice-date">2026-09-01</span>
    </li>
  </ul>
  <nav class="pager"><a class="next-page" href="/notices/list.htm?page=2">下一页</a></nav>
</body></html>`;

const SAMPLE_DETAIL_HTML = `<!DOCTYPE html><html><body>
  <article class="notice-article">
    <h1 class="article-title">选课通知完整标题</h1>
    <div class="article-content">
      <style>body{color:red}</style>
      <script>window.__hack = 1;</script>
      <p>请按时选课 &amp; 注意学分上限。</p>
      <div class="attachments">
        <a href="../files/guide.pdf">选课手册.pdf</a>
        <a href="javascript:void(0)">非法附件</a>
        <a href="https://evil.example.invalid/bad.exe">站外附件</a>
      </div>
    </div>
  </article>
</body></html>`;

describe("Example 1: Public Portal (example1.sandbox.elecon.app)", () => {
  it("compiles cleanly with zero permissions and single origin", async () => {
    const compiled = await compilePackageProject(projectDir);
    assert.equal(compiled.length, 1);
    assert.equal(compiled[0].source.manifest.id, "example-sandbox-portal");
    assert.deepEqual(compiled[0].source.manifest.network.origins, [ORIGIN]);
    assert.deepEqual(compiled[0].permissions, []);
  });

  it("parses notice.list: title attr fallback, relative URL, Chinese date, dedupe, and bait-link filtering", async () => {
    const ctx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/list.htm?page=1`]: { status: 200, body: SAMPLE_LIST_HTML },
      },
    });
    const out = await withMockElecon(ctx, () => capabilities["notice.list"](ctx, {}));
    assertValidSchema("notice.list", out);
    assert.equal(out.items.length, 2);
    assert.equal(out.hasNext, true);
    assert.equal(out.items[0].id, "n-2026-001");
    assert.equal(out.items[0].title, "[置顶] 选课通知完整标题");
    assert.equal(out.items[0].publishedAt, "2026-09-10T00:00:00Z");
    assert.equal(out.items[0].pinned, true);
    assert.equal(out.items[1].id, "n-2026-002");
    assert.equal(out.items[1].title, "图书馆 & 自习室安排");
    assert.equal(out.items[1].url, `${ORIGIN}/notices/detail/n-2026-002.htm`);
  });

  it("distinguishes legal empty list from structural change, WAF challenge, 503, and offsite redirect", async () => {
    // Legal empty list
    const emptyCtx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/list.htm?page=1`]: { status: 200, body: '<html><body><ul class="notice-list"></ul></body></html>' },
      },
    });
    const emptyRes = await withMockElecon(emptyCtx, () => capabilities["notice.list"](emptyCtx, {}));
    assertValidSchema("notice.list", emptyRes);
    assert.deepEqual(emptyRes.items, []);

    // Structural change -> source_response_invalid
    const changedCtx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/list.htm?page=1`]: { status: 200, body: "<html><body><div id='v2'>redesigned</div></body></html>" },
      },
    });
    await assert.rejects(
      withMockElecon(changedCtx, () => capabilities["notice.list"](changedCtx, {})),
      { code: "source_response_invalid" },
    );

    // WAF challenge -> source_unavailable (never silent empty!)
    const wafCtx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/list.htm?page=1`]: { status: 200, body: '<div id="waf-challenge">安全校验中</div>' },
      },
    });
    await assert.rejects(
      withMockElecon(wafCtx, () => capabilities["notice.list"](wafCtx, {})),
      { code: "source_unavailable" },
    );

    // 503 + Retry-After -> source_unavailable with retryAfterSeconds
    const s503Ctx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/list.htm?page=1`]: { status: 503, headers: { "retry-after": "45" }, body: "down" },
      },
    });
    await assert.rejects(
      withMockElecon(s503Ctx, () => capabilities["notice.list"](s503Ctx, {})),
      (err) => err?.code === "source_unavailable" && err?.retryAfterSeconds === 45,
    );

    // Offsite 302 redirect -> network_denied
    const redirCtx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/list.htm?page=1`]: {
          status: 302,
          headers: { location: "https://evil.example.invalid/login" },
        },
      },
    });
    await assert.rejects(
      withMockElecon(redirCtx, () => capabilities["notice.list"](redirCtx, {})),
      { code: "network_denied" },
    );
  });

  it("cleans dirty HTML in notice.detail and flags login wall as authentication_required", async () => {
    const ctx = createMockContext({
      routes: {
        [`${ORIGIN}/notices/detail/n-2026-001.htm`]: { status: 200, body: SAMPLE_DETAIL_HTML },
        [`${ORIGIN}/notices/detail/private-403.htm`]: {
          status: 302,
          headers: { location: "/login-required.htm" },
        },
      },
    });
    const detail = await withMockElecon(ctx, () => capabilities["notice.detail"](ctx, { id: "n-2026-001" }));
    assertValidSchema("notice.detail", detail);
    assert.ok(detail.content.includes("请按时选课 & 注意学分上限"));
    assert.ok(!detail.content.includes("__hack"));
    assert.ok(!detail.content.includes("color:red"));
    assert.deepEqual(detail.attachments, [{ name: "选课手册.pdf", url: `${ORIGIN}/notices/files/guide.pdf` }]);

    await assert.rejects(
      withMockElecon(ctx, () => capabilities["notice.detail"](ctx, { id: "private-403" })),
      { code: "authentication_required" },
    );
  });

  it("normalizes directory.phones and strips malformed entries", async () => {
    const ctx = createMockContext({
      routes: {
        [`${ORIGIN}/api/phones.json`]: {
          status: 200,
          json: {
            departments: [
              { id: "jwc", name: "教务处", category: "教务教学", phone: "029-88201001", location: "行政楼204" },
              { id: "bad", name: "空号码", category: "其他", phone: "   " },
            ],
          },
        },
      },
    });
    const out = await withMockElecon(ctx, () => capabilities["directory.phones"](ctx, {}));
    assertValidSchema("directory.phones", out);
    assert.equal(out.items.length, 1);
    assert.equal(out.items[0].phone, "02988201001");
  });
});
