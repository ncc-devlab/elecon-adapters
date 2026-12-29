// Public directory data is product content, not a student/contact fixture.
// Invalid cases below are synthetic; this suite performs no network requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createMockContext } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import { PHONE_DIRECTORY_ASSET, phoneDirectory } from "../src/phone_directory.js";

const validate = validatorFor("directory.phones");
const validateParams = validatorFor("params.directory.phones");
const mockCtx = createMockContext({
  assets: {
    [PHONE_DIRECTORY_ASSET]: readFileSync(new URL("../assets/phone_directory.json", import.meta.url), "utf8"),
  },
});
const noHost = new Proxy(
  { assets: mockCtx.assets },
  {
    get(target, prop) {
      if (prop === "assets") return target.assets;
      throw new Error("must stay offline and credential-free");
    },
  },
);

test("packaged directory validates, preserves campus identities and per-entry sources", async () => {
  const result = await phoneDirectory(noHost);
  assert.ok(validate(result), JSON.stringify(validate.errors));
  assert.equal(new Set(result.items.map((i) => i.id)).size, result.items.length);
  assert.ok(result.items.filter((i) => i.category === "常用电话").length === 30);
  assert.ok(result.items.some((i) => new URL(i.sourceUrl).hostname !== "tel.xidian.cc"));
  assert.ok(result.items.some((i) => i.note?.includes("转")));
  assert.ok(!result.items.some((i) => /^1[3-9]\d{9}$/.test(i.phone)), "no personal mobile contacts");
  const report = JSON.parse(
    readFileSync(new URL("../phone-directory-sources.json", import.meta.url), "utf8"),
  );
  for (const source of report.sources) {
    assert.equal(source.entries, result.items.filter((i) => i.category === source.name).length);
    if (source.status === "unverified") assert.ok(source.note);
  }
});

test("output mutation cannot change the next invocation", async () => {
  const original = await phoneDirectory(noHost);
  const modified = await phoneDirectory(noHost);
  modified.items[0].phone = "000";
  modified.items.pop();
  assert.deepEqual(await phoneDirectory(noHost), original);
});

test("directory does not accept arbitrary runtime URLs or operations", async () => {
  for (const params of [null, [], "", { url: "https://example.invalid" }, { operation: "call" }]) {
    await assert.rejects(phoneDirectory(noHost, params), /invalid_params/);
  }
});

test("missing or malformed phone directory asset fails with structured error", async () => {
  const missingCtx = createMockContext({ assets: {} });
  await assert.rejects(phoneDirectory(missingCtx), (err) => err.code === "asset_not_found");

  for (const badAsset of [
    "{not-json",
    "[]",
    JSON.stringify({ sourceUrl: "", verifiedDate: "2026-11-04", items: [] }),
    JSON.stringify({ sourceUrl: "https://tel.xidian.cc/", verifiedDate: "2026-11-04", items: "not-array" }),
    JSON.stringify({ sourceUrl: "https://tel.xidian.cc/", verifiedDate: "2026-11-04", items: [null] }),
    JSON.stringify({
      sourceUrl: "https://tel.xidian.cc/",
      verifiedDate: "2026-11-04",
      sources: ["https://jwc.xidian.edu.cn/"],
      items: [{ id: "bad-source", name: "测试", category: "测试", phone: "02981891234", source: 99 }],
    }),
    JSON.stringify({
      sourceUrl: "https://tel.xidian.cc/",
      verifiedDate: "2026-11-04",
      sources: [""],
      items: [{ id: "empty-source", name: "测试", category: "测试", phone: "02981891234", source: 0 }],
    }),
  ]) {
    const badCtx = createMockContext({ assets: { [PHONE_DIRECTORY_ASSET]: badAsset } });
    await assert.rejects(phoneDirectory(badCtx), (err) => err.code === "source_response_invalid");
  }
});

test("phone schema refuses URI schemes, USSD, extensions and invalid provenance", async () => {
  const base = {
    items: [
      {
        id: "synthetic",
        name: "合成服务",
        category: "合成部门",
        phone: "+8610000000000",
        sourceUrl: "https://example.invalid/contact",
      },
    ],
    sourceUrl: "https://example.invalid/",
    verifiedDate: "2026-11-04",
  };
  assert.ok(validate(base));
  for (const phone of ["tel:10000", "*123#", "10000;123", "10000,123", "123\n", "12", "1".repeat(16)]) {
    assert.equal(validate({ ...base, items: [{ ...base.items[0], phone }] }), false, phone);
  }
  assert.equal(validate({ ...base, verifiedDate: "2026-02-30" }), false);
  assert.equal(validate({ ...base, items: [{ ...base.items[0], sourceUrl: "javascript:alert(1)" }] }), false);
  assert.ok(
    validate({
      items: [
        {
          id: "live-item",
          name: "在线检索条目",
          category: "合成部门",
          phone: "+8610000000000",
        },
      ],
      sourceUrl: "https://example.invalid/",
      search: "script",
      sourceSystem: "合成电话系统",
      categories: ["合成部门", "后勤服务"],
      page: 1,
      hasNext: true,
      total: 12,
    }),
  );
  assert.equal(validate({ ...base, search: "complete" }), false);
  assert.equal(validate({ ...base, categories: ["重复", "重复"] }), false);
  assert.ok(validateParams({}));
  assert.ok(validateParams({ query: "保卫", category: "安全保卫", page: 1, size: 20 }));
  assert.equal(validateParams({ query: "   " }), false);
  assert.equal(validateParams({ page: 0 }), false);
  assert.equal(validateParams({ unknownKey: true }), false);
});
