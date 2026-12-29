import assert from "node:assert/strict";
import test from "node:test";
import { facultyPhotos } from "../src/faculty_photos.js";

const jpeg = (size) => Uint8Array.from({ length: size }, (_, i) => [255, 216, 255][i] ?? 0);
const path = (n = 1) => `/_resource/fileshow/SYNTHETIC${n}.jpg`;
function context({
  bytes = jpeg(300 * 1024),
  mime = "image/jpeg",
  size = bytes.length,
  budget = 19,
  status = 200,
  error,
} = {}) {
  const calls = [];
  return {
    calls,
    budget: { remaining: async () => ({ requests: budget }) },
    get credentials() {
      throw new Error("No credentials for public images");
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (error) throw error;
      return {
        ok: status === 200,
        status,
        headers: new Map([
          ["content-type", mime],
          ["content-length", String(size)],
        ]),
        arrayBuffer: async () => bytes.buffer,
      };
    },
  };
}

test("public large photos use bounded inline bytes and deduplicate same-page requests", async () => {
  const ctx = context();
  const rows = [{ picUrl: path() }, { picUrl: `http://faculty.xidian.edu.cn:80${path()}` }];
  const items = [{ id: "1" }, { id: "2" }];
  await facultyPhotos(ctx, rows, items);
  assert.equal(ctx.calls.length, 1);
  assert.deepEqual(ctx.calls[0], {
    url: `https://faculty.xidian.edu.cn${path()}`,
    init: { redirect: "error", headers: {} },
  });
  assert.equal(items[0].photo, items[1].photo);
  assert.deepEqual(Buffer.from(items[0].photo.split(",")[1], "base64"), Buffer.from(jpeg(300 * 1024)));
});

test("unexpected locations are never fetched", async () => {
  const ctx = context();
  const urls = [
    "https://other.invalid/a.jpg",
    "https://user@faculty.xidian.edu.cn/a.jpg",
    "/private/a.jpg",
    "javascript:alert(1)",
    "/system/resource/tsites/images/defaultteacherimg.png",
    null,
  ];
  const items = urls.map(() => ({}));
  await facultyPhotos(
    ctx,
    urls.map((picUrl) => ({ picUrl })),
    items,
  );
  assert.equal(ctx.calls.length, 0);
  assert.ok(items.every((item) => !item.photo));
});

test("photo failures preserve text and do not follow redirects", async () => {
  for (const options of [
    { status: 302 },
    { status: 404 },
    { error: new Error("offline") },
    { mime: "text/html" },
    { mime: "image/png" },
    { bytes: new Uint8Array(8) },
    { size: 512 * 1024 + 1 },
    { bytes: jpeg(512 * 1024 + 1), size: 0 },
  ]) {
    const ctx = context(options);
    const items = [{ name: "Synthetic", email: "teacher@example.invalid" }];
    await facultyPhotos(ctx, [{ picUrl: path() }], items);
    assert.deepEqual(items, [{ name: "Synthetic", email: "teacher@example.invalid" }]);
    assert.equal(ctx.calls.length, 1);
  }
});

test("remaining request budget and repeated output bytes are both bounded", async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ picUrl: path(i) }));
  for (const budget of [0, 1, 2]) {
    const ctx = context({ budget });
    const items = rows.map(() => ({}));
    await facultyPhotos(ctx, rows, items);
    assert.equal(ctx.calls.length, budget);
    assert.equal(items.filter((item) => item.photo).length, budget);
  }
  const ctx = context({ bytes: jpeg(512 * 1024) });
  const items = rows.map(() => ({}));
  await facultyPhotos(
    ctx,
    rows.map(() => ({ picUrl: path() })),
    items,
  );
  assert.equal(ctx.calls.length, 1);
  assert.equal(items.filter((item) => item.photo).length, 5);
});

test("cancellation and host resource failures stop the query", async () => {
  for (const code of ["invocation_cancelled", "input_cancelled", "request_limit", "wall_timeout"]) {
    const error = Object.assign(new Error("synthetic"), { code });
    const ctx = context({ error });
    await assert.rejects(facultyPhotos(ctx, [{ picUrl: path() }, { picUrl: path(2) }], [{}, {}]), error);
    assert.equal(ctx.calls.length, 1);
  }
});
