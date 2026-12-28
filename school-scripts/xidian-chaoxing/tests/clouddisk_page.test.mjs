import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync(new URL("../assets/clouddisk.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

class FakeElement {
  constructor(tag, id = "") {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.checked = false;
    this.className = "";
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.children = [];
    this.listeners = new Map();
    this._text = "";
  }
  get textContent() {
    return this._text || this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this._text = String(v ?? "");
    this.children = [];
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
  }
  getAttribute(k) {
    return this.attributes[k] ?? null;
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  async click() {
    for (const fn of this.listeners.get("click") ?? []) {
      await fn({ target: this, preventDefault() {} });
    }
  }
  focus() {}
}

async function openCloudDiskPage({ queryHandler, invokeHandler }) {
  const byId = new Map();
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    byId.set(id, new FakeElement("div", id));
  }
  const queries = [];
  const invokes = [];
  vm.runInNewContext(script, {
    navigator: { language: "zh-CN" },
    setTimeout,
    document: {
      documentElement: new FakeElement("html"),
      title: "",
      getElementById: (id) => byId.get(id),
      querySelectorAll: () => [],
      createElement: (tag) => new FakeElement(tag),
    },
    window: {
      eleconPage: {
        query: async (cap, params) => {
          queries.push({ cap, params: { ...params, parsed: JSON.parse(params.input || "{}") } });
          return queryHandler(params.query, JSON.parse(params.input || "{}"));
        },
        invoke: async (action, input) => {
          invokes.push({ action, parsed: JSON.parse(input || "{}") });
          return invokeHandler(action, JSON.parse(input || "{}"));
        },
      },
    },
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return { byId, queries, invokes };
}

test("clouddisk.html stays under 256 KiB, zero-egress, never uses innerHTML, and uses schema-valid query/action names", () => {
  assert.ok(Buffer.byteLength(html, "utf8") < 64 * 1024);
  assert.equal(/\binnerHTML\b/.test(html), false);
  assert.equal(/https?:\/\//.test(html), false);
  const idPattern = /^[a-z][a-z0-9_.]{0,63}$/;
  const refs = [...html.matchAll(/"(clouddisk\.[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 12);
  for (const id of refs) {
    assert.match(id, idPattern, `invalid page.query/page.action id: ${id}`);
  }
});

test("clouddisk.html loads root list, navigates into folder, and triggers upload", async () => {
  const { byId, queries, invokes } = await openCloudDiskPage({
    queryHandler: async (query, input) => {
      if (query === "clouddisk.list" && input.fldid === "") {
        return {
          data: {
            fldid: "",
            page: 1,
            size: 50,
            hasMore: false,
            accountLabel: "Test Student",
            capacity: { usedBytes: 1024 * 1024, totalBytes: 10 * 1024 * 1024 },
            items: [
              {
                resid: "dir-1",
                objectId: "",
                name: "课件",
                isFolder: true,
                size: 0,
                suffix: "",
                modifiedAt: "",
              },
              {
                resid: "file-1",
                objectId: "obj-1",
                name: "exam.pdf",
                isFolder: false,
                size: 2048,
                suffix: "pdf",
                modifiedAt: "",
              },
            ],
          },
        };
      }
      if (query === "clouddisk.list" && input.fldid === "dir-1") {
        return { data: { fldid: "dir-1", page: 1, size: 50, hasMore: false, items: [] } };
      }
      throw new Error("unexpected query");
    },
    invokeHandler: async (action, input) => {
      if (action === "clouddisk.upload") {
        return {
          status: "succeeded",
          referenceId: "file-2",
          data: { file: { resid: "file-2", name: "hw.pdf", fldid: input.fldid } },
        };
      }
      return { status: "cancelled" };
    },
  });

  assert.equal(queries.length, 1);
  assert.equal(queries[0].cap, "page.query");
  assert.equal(queries[0].params.query, "clouddisk.list");
  assert.equal(byId.get("capacityBox").hidden, false);
  assert.match(byId.get("capacityText").textContent, /1\.0 MB \/ 10\.0 MB/);
  assert.equal(byId.get("itemList").children.length, 2);

  // Tap first row (folder "课件") -> enters folder dir-1.
  await byId.get("itemList").children[0].children[0].click();
  await new Promise((r) => setImmediate(r));
  assert.equal(queries.length, 2);
  assert.equal(queries[1].params.parsed.fldid, "dir-1");

  // Tap Upload button -> invokes clouddisk.upload with current fldid "dir-1".
  await byId.get("uploadBtn").click();
  await new Promise((r) => setImmediate(r));
  assert.equal(invokes.length, 1);
  assert.equal(invokes[0].action, "clouddisk.upload");
  assert.equal(invokes[0].parsed.fldid, "dir-1");
  assert.match(byId.get("statusText").textContent, /hw\.pdf/);
});

test("clouddisk.html shows login button for authentication_required and retry guidance for session_interaction_required", async () => {
  const auth = await openCloudDiskPage({
    queryHandler: async () => {
      throw new Error("authentication_required");
    },
    invokeHandler: async () => ({ status: "succeeded" }),
  });
  assert.equal(auth.byId.get("statusBox").hidden, false);
  assert.equal(auth.byId.get("authLoginBtn").hidden, false);
  assert.equal(auth.byId.get("statusBox").dataset.tone, "warn");

  const session = await openCloudDiskPage({
    queryHandler: async () => {
      throw new Error("session_interaction_required");
    },
    invokeHandler: async () => ({ status: "succeeded" }),
  });
  assert.equal(session.byId.get("statusBox").hidden, false);
  assert.equal(session.byId.get("authLoginBtn").hidden, true);
  assert.equal(session.byId.get("retryBtn").hidden, false);
  assert.equal(session.byId.get("statusBox").dataset.tone, "warn");
});

test("clouddisk.html forwards root curDir on root upload and tracks shared folder context", async () => {
  const { byId, queries, invokes } = await openCloudDiskPage({
    queryHandler: async (query, input) => {
      if (query === "clouddisk.list" && input.fldid === "") {
        return {
          data: {
            fldid: "",
            curDir: "9876543210987654321",
            page: 1,
            size: 50,
            hasMore: false,
            items: [
              {
                resid: "-1000",
                objectId: "",
                name: "分享给我的",
                isFolder: true,
                isSharedRoot: true,
                size: 0,
                suffix: "",
                modifiedAt: "",
              },
            ],
          },
        };
      }
      if (query === "clouddisk.list" && input.fldid === "-1000") {
        return {
          data: {
            fldid: "-1000",
            page: 1,
            size: 50,
            hasMore: false,
            items: [
              {
                resid: "5555555555555555551",
                objectId: "",
                name: "课程共享",
                isFolder: true,
                shareId: "7777777777777777771",
                shareOwner: "300001",
                size: 0,
                suffix: "",
                modifiedAt: "",
              },
            ],
          },
        };
      }
      if (query === "clouddisk.list" && input.fldid === "5555555555555555551") {
        assert.equal(input.shareId, "7777777777777777771");
        return {
          data: {
            fldid: "5555555555555555551",
            shareId: "7777777777777777771",
            page: 1,
            size: 50,
            hasMore: false,
            items: [],
          },
        };
      }
      throw new Error(`unexpected query: ${query} ${JSON.stringify(input)}`);
    },
    invokeHandler: async (action, input) => {
      if (action === "clouddisk.upload") {
        return {
          status: "succeeded",
          referenceId: "f-up",
          data: { file: { resid: "f-up", name: "ok.pdf", fldid: input.fldid } },
        };
      }
      return { status: "cancelled" };
    },
  });

  // Upload at root forwards rootDirId captured from curDir.
  await byId.get("uploadBtn").click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(invokes[0].action, "clouddisk.upload");
  assert.equal(invokes[0].parsed.fldid, "");
  assert.equal(invokes[0].parsed.rootDirId, "9876543210987654321");

  // Enter virtual shared root "-1000" -> hides personalToolbar and searchForm.
  await byId.get("itemList").children[0].children[0].click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(byId.get("personalToolbar").hidden, true);
  assert.equal(byId.get("searchForm").hidden, true);
  assert.equal(queries[queries.length - 1].params.parsed.fldid, "-1000");

  // Enter shared folder -> restores personalToolbar and searchForm and propagates shareId on upload.
  await byId.get("itemList").children[0].children[0].click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(byId.get("personalToolbar").hidden, false);
  assert.equal(byId.get("searchForm").hidden, false);
  assert.equal(queries[queries.length - 1].params.parsed.shareId, "7777777777777777771");

  await byId.get("uploadBtn").click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(invokes[1].parsed.fldid, "5555555555555555551");
  assert.equal(invokes[1].parsed.shareId, "7777777777777777771");
});

test("clouddisk.html retries the same page after loadMore failure instead of skipping a page", async () => {
  let page2Calls = 0;
  const { byId } = await openCloudDiskPage({
    queryHandler: async (query, input) => {
      assert.equal(query, "clouddisk.list");
      if (input.page === 1) {
        return {
          data: {
            fldid: "",
            page: 1,
            size: 50,
            hasMore: true,
            items: [{ resid: "1", objectId: "o1", name: "a.pdf", isFolder: false, size: 10, suffix: "pdf" }],
          },
        };
      }
      assert.equal(input.page, 2);
      page2Calls += 1;
      if (page2Calls === 1) {
        throw new Error("request_timeout");
      }
      return {
        data: {
          fldid: "",
          page: 2,
          size: 50,
          hasMore: false,
          items: [{ resid: "2", objectId: "o2", name: "b.pdf", isFolder: false, size: 20, suffix: "pdf" }],
        },
      };
    },
    invokeHandler: async () => ({ status: "cancelled" }),
  });

  await byId.get("loadMoreBtn").click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(page2Calls, 1);
  assert.equal(byId.get("itemList").children.length, 1);

  await byId.get("loadMoreBtn").click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(page2Calls, 2);
  assert.equal(byId.get("itemList").children.length, 2);
});
