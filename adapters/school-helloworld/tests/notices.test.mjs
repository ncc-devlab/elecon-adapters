import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { capabilities } from "../index.js";
import { assertCapabilityResult, assertImplementedCapabilities } from "../../../scripts/test-support.mjs";

const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url)));

test("offline example returns synthetic notices conforming to the domain contract", async () => {
  const output = await capabilities["notice.list"]();
  assertImplementedCapabilities(manifest, { capabilities });
  assertCapabilityResult(manifest.capabilities[0], output);
  assert.equal(output.items[0].id, "welcome");
  output.items[0].title = "changed by caller";
  assert.equal((await capabilities["notice.list"]()).items[0].title, "欢迎编写 Elecon 学校脚本");
});
