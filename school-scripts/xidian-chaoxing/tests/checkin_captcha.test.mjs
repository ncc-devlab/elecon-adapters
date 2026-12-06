import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { checkinCaptcha, inspectCheckinCaptcha, mountCheckinCaptcha } from "../src/checkin_captcha.js";

function documentHarness({ wrongOrigin = false, loadFailure = false } = {}) {
  const scripts = [],
    elements = [];
  let options;
  const element = () => ({
    style: {},
    append(...children) {
      elements.push(...children);
    },
    replaceChildren() {},
  });
  const body = element(),
    head = element();
  head.append = (node) => {
    if (node.src) {
      scripts.push(node.src);
      queueMicrotask(() => (loadFailure ? node.onerror() : node.onload()));
    }
  };
  const sandbox = {
    location: {
      origin: wrongOrigin ? "https://other.invalid" : "https://captcha.chaoxing.com",
      pathname: "/captcha/get/conf",
    },
    navigator: { language: "zh-CN" },
    document: { head, body, createElement: element },
    window: {
      initCXCaptcha: (value) => {
        options = value;
      },
    },
  };
  const context = vm.createContext(sandbox);
  return {
    context,
    scripts,
    elements,
    get options() {
      return options;
    },
  };
}
test("real injected adapter loads only official components and waits for successful callback", async () => {
  const h = documentHarness();
  await vm.runInContext(`(${mountCheckinCaptcha.toString()})('PUBLIC_ID')`, h.context);
  assert.deepEqual(h.scripts, [
    "https://mobilelearn-static.chaoxing.com/mobilelearn/js/jquery.min.js",
    "https://captcha.chaoxing.com/load.min.js",
  ]);
  const inspect = () => vm.runInContext(`(${inspectCheckinCaptcha.toString()})()`, h.context);
  assert.equal(inspect(), null);
  assert.equal(h.options.type, "rotate");
  h.options.onVerify(true, { validate: "INVALID" });
  assert.equal(inspect(), null);
  h.options.onVerify(null, { validate: "SYNTHETIC_TOKEN" });
  assert.equal(inspect().value, "SYNTHETIC_TOKEN");
  assert.equal(inspect().done, true);
});
test("wrong document never initializes; load failure remains visible for manual dismissal", async () => {
  for (const options of [{ wrongOrigin: true }, { loadFailure: true }]) {
    const h = documentHarness(options);
    await vm.runInContext(`(${mountCheckinCaptcha.toString()})('PUBLIC_ID')`, h.context);
    assert.equal(h.options, undefined);
    assert.equal(vm.runInContext(`(${inspectCheckinCaptcha.toString()})()`, h.context), null);
    if (options.loadFailure) assert.ok(h.elements.some((n) => n.textContent?.includes("加载失败")));
    else assert.equal(h.scripts.length, 0);
  }
});
test("interaction uses no business values or cookie snapshot and validates the returned token", async () => {
  let seen;
  const result = await checkinCaptcha({
    browser: {
      interact: async (options) => {
        seen = options;
        return { status: "completed", value: "SYNTHETIC_TOKEN" };
      },
    },
  });
  assert.equal(result.token, "SYNTHETIC_TOKEN");
  assert.equal(seen.cookieUrls, undefined);
  assert.equal(seen.args.length, 1);
  assert.equal(seen.timeoutMs, 180000);
  assert.equal(new URL(seen.url).pathname, "/captcha/get/conf");
});
