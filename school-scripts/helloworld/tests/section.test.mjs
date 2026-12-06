import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadPackage, validatorFor } from "../../test-support.mjs";

const { capabilities } = await loadPackage(
  fileURLToPath(new URL("../src/index.js", import.meta.url)),
);
const validate = validatorFor("generic.section");

test("helloworld: welcome section matches generic.section@1.0", async () => {
  const result = await capabilities["generic.section"]({}, { section: "welcome" });
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  assert.equal(result.sectionId, "welcome");
});

test("helloworld: unknown section fails explicitly", async () => {
  await assert.rejects(capabilities["generic.section"]({}, { section: "other" }), {
    message: "unsupported_section",
  });
});
