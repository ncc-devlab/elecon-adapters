// Synthetic official-page DOM and native bridge; never real credentials.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { createAccountDerivationHandlers } from "../src/account_derivation.js";
import { recoverAcademicSession } from "../src/login.js";
import { IDS_ACCOUNT_DISABLED, IDS_PASSWORD_REJECTED } from "../src/login_fields.js";
import { passwordLogin } from "../src/password_login.js";
import {
  inspectPasswordOutcome,
  interactForIdsSession,
  loginIds,
  selectRememberMe,
  submitSavedPassword,
} from "../src/webview_login.js";
import { harness as httpHarness, registeredFingerprint } from "./fixtures/http_login.fixture.mjs";
import { harness, response } from "./fixtures/webview.fixture.mjs";

function passwordHarness(options = {}) {
  const h = harness(options);
  const calls = [];
  const sliderCalls = [];
  // These cases exercise the official-page path. The HTTP protocol fixture
  // lives in http_login.test.mjs; here the first protocol request fails so
  // the saved-password flow falls back exactly once.
  const webviewFetch = h.ctx.fetch;
  h.ctx.fetch = async (url, init) => {
    const parsed = new URL(url);
    if (
      parsed.host === "ids.xidian.edu.cn" &&
      parsed.pathname === "/authserver/login" &&
      !parsed.searchParams.has("service")
    )
      throw Object.assign(new Error("fetch_failed"), { code: "fetch_failed" });
    return webviewFetch(url, init);
  };
  const evaluate = h.ctx.browser.evaluate;
  const interact = h.ctx.browser.interact;
  let outcomeChecks = 0;
  h.ctx.browser.evaluate = async (fn, ...args) => {
    if (typeof fn === "string") {
      sliderCalls.push(fn);
      if (typeof options.slider === "function") return options.slider(sliderCalls.length);
      return options.slider ?? { status: "absent" };
    }
    if (fn.name === "submitSavedPassword") {
      if (args[2] === true) return "ready";
      calls.push(["submit", ...args]);
      if (options.submitError) throw options.submitError;
      return options.submission ?? "submitted";
    }
    return evaluate(fn, ...args);
  };
  h.ctx.browser.interact = async (interactOptions) => {
    if (options.outcomeError) {
      outcomeChecks++;
      throw options.outcomeError;
    }
    if (options.outcome !== undefined) {
      for (let poll = 0; poll < 10; poll++) {
        outcomeChecks++;
        const state =
          typeof options.outcome === "function" ? options.outcome(outcomeChecks) : options.outcome;
        if (state === "credentialsRejected" || state === "accountDisabled") {
          return { status: "completed", value: { outcome: state }, cookies: [] };
        }
        if (state === null) {
          return interact(interactOptions);
        }
      }
      return { status: "timedOut", value: null, cookies: [] };
    }
    return interact(interactOptions);
  };
  h.ctx.accounts = {
    async password(id, request) {
      calls.push(["password", id, request]);
      if (options.cancel) return null;
      if (options.fallback) {
        const error = new Error("account_interactive_fallback");
        error.code = error.message;
        throw error;
      }
      return {
        username: options.username ?? "EXAMPLE_USER",
        password: "EXAMPLE_PASSWORD",
        attemptId: "EXAMPLE_ATTEMPT",
      };
    },
    async completePassword(id, request) {
      calls.push(["complete", id, request]);
      if (request.outcome === "authenticated") {
        assert.ok(
          h.records.has(options.system ?? "ehall"),
          "commit only after business probe and cookie storage",
        );
      }
      if (options.storageFailure) {
        const error = new Error("account_storage_failed");
        error.code = error.message;
        throw error;
      }
    },
    async report(id, event) {
      calls.push(["report", id, event]);
    },
  };
  return { ...h, calls, sliderCalls, outcomeChecks: () => outcomeChecks };
}

for (const [role, system] of [
  ["undergraduate", "ehall"],
  ["postgraduate", "yjspt"],
]) {
  test(`${role}: editable IDS fallback submits once and keeps the native password unverified`, async () => {
    const h = passwordHarness({ system });
    await passwordLogin(h.ctx, { system }, role);
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.deepEqual(h.calls.at(-1), [
      "complete",
      "school",
      { attemptId: "EXAMPLE_ATTEMPT", outcome: "unknown" },
    ]);
    assert.equal(h.records.has(system), true);
    assert.equal(h.events.filter((e) => e[0] === "restore").length, 0);
  });
}
for (const outcome of ["credentialsRejected", "accountDisabled"]) {
  test(`${outcome}: password flow stops immediately without service exchange or resubmit`, async () => {
    const h = passwordHarness({ outcome });
    await assert.rejects(
      passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"),
      (e) => e.message === "xidian_login_required_ehall" || e.code === "xidian_login_required_ehall",
    );
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.deepEqual(h.calls.at(-1)[2], { attemptId: "EXAMPLE_ATTEMPT", outcome: "unknown" });
    assert.equal(h.events.filter((e) => e[0] === "request").length, 0);
  });
}
test("visible CAPTCHA/MFA stays open until user completes it, without password resubmission", async () => {
  const h = passwordHarness({ outcome: (poll) => (poll <= 3 ? "interactionRequired" : null) });
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(h.outcomeChecks(), 4);
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  assert.equal(h.events.filter((e) => e[0] === "open").length, 1);
});
test("pre-submit challenge handoff keeps the official page without another password attempt", async () => {
  const h = passwordHarness({
    submission: "interactionRequired",
    outcome: (poll) => (poll <= 3 ? "interactionRequired" : null),
  });
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  assert.equal(h.events.filter((e) => e[0] === "open").length, 1);
});
test("unresolved challenge times out without saving credentials or resubmitting password", async () => {
  const h = passwordHarness({ outcome: "interactionRequired" });
  await assert.rejects(
    passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"),
    (error) => error.code === "authentication_timeout" && error.authStage === "primaryVerification",
  );
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  assert.equal(h.events.filter((e) => e[0] === "request" || e[0] === "cookies").length, 0);
});
test("interaction bridge failures stop immediately at primaryVerification without resubmitting", async () => {
  for (const error of [
    Object.assign(new Error("sanitized host message"), { code: "browser_failed" }),
    Object.assign(new Error("browser_navigation_changed"), { code: "script_cancelled" }),
    new Error("unexpected text browser_navigation_changed"),
  ]) {
    const h = passwordHarness({ outcomeError: error });
    await assert.rejects(
      passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"),
      (actual) => actual === error && actual.authStage === "primaryVerification",
    );
    assert.equal(h.outcomeChecks(), 1);
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  }
});
for (const code of ["browser_navigation_changed", "browser_not_loaded", "browser_failed"]) {
  test(`a lost password submit reply (${code}) continues on the same page`, async () => {
    const h = passwordHarness({ submitError: Object.assign(new Error("host failure"), { code }) });
    await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.equal(h.events.filter((event) => event[0] === "open").length, 1);
    assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  });
}
for (const code of ["invocation_cancelled", "network_denied", "browser_closed"]) {
  test(`password submission propagates ${code} without continuing the login`, async () => {
    const error = Object.assign(new Error("browser_failed"), { code });
    const h = passwordHarness({ submitError: error });
    await assert.rejects(passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"), (e) => e === error);
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.equal(h.outcomeChecks(), 0);
    assert.equal(h.records.has("ids"), false);
  });
}

test("saved password finishes over HTTP without opening the official page", async () => {
  const h = httpHarness();
  const calls = [];
  h.ctx.accounts = {
    async password(id, request) {
      calls.push(["password", id, request]);
      return {
        username: "EXAMPLE_SYNTHETIC_ACCOUNT",
        password: "EXAMPLE_SYNTHETIC_PASSWORD",
        attemptId: "EXAMPLE_ATTEMPT",
      };
    },
    async completePassword(id, request) {
      calls.push(["complete", id, request]);
      if (request.outcome === "authenticated")
        assert.ok(h.records.has("ehall"), "commit only after the academic probe");
    },
    async report(id, event) {
      calls.push(["report", id, event]);
    },
  };
  h.ctx.browser = {
    async open() {
      throw new Error("the HTTP protocol must not open the official page");
    },
  };
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(calls.filter((call) => call[0] === "submit").length, 0);
  assert.equal(h.records.has("ids"), true);
  assert.equal(h.records.has("ehall"), true);
  assert.equal(JSON.parse(h.records.get("ids")).data.authFlow, "http");
  assert.deepEqual(calls.at(-1), [
    "complete",
    "school",
    { attemptId: "EXAMPLE_ATTEMPT", outcome: "authenticated" },
  ]);
});

test("an unknown login reply is resumed in the page instead of replaying the password", async () => {
  const h = httpHarness({ unknownLogin: true });
  const calls = [];
  const browserEvents = [];
  h.ctx.accounts = {
    async password() {
      return {
        username: "EXAMPLE_SYNTHETIC_ACCOUNT",
        password: "EXAMPLE_SYNTHETIC_PASSWORD",
        attemptId: "EXAMPLE_ATTEMPT",
      };
    },
    async completePassword(id, request) {
      calls.push(["complete", id, request]);
    },
    async report() {},
  };
  h.ctx.browser = {
    async setCookies(url, cookies) {
      browserEvents.push(["setCookies", url, cookies]);
    },
    async open(url) {
      browserEvents.push(["open", url]);
    },
    async cookies() {
      return [
        {
          name: "CASTGC",
          value: "EXAMPLE_SYNTHETIC_GLOBAL",
          path: "/authserver",
          isSecure: true,
          isHttpOnly: true,
        },
      ];
    },
    async interact(options) {
      browserEvents.push(["interact", options.origins]);
      return {
        status: "completed",
        value: { ready: true },
        cookies: await Promise.all(
          options.cookieUrls.map(async (url) => ({ url, cookies: await h.ctx.browser.cookies(url) })),
        ),
      };
    },
  };
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.ok(browserEvents.some(([kind]) => kind === "setCookies"));
  assert.ok(browserEvents.some(([kind]) => kind === "interact"));
  assert.equal(calls.at(-1)[2].outcome, "unknown");
  const posts = h.events.filter(
    ([kind, url, init]) =>
      kind === "request" && url === "https://ids.xidian.edu.cn/authserver/login" && init?.method === "POST",
  );
  assert.equal(posts.length, 1, "the HTTP protocol submitted the password exactly once");
});

for (const subject of ["EXAMPLE_SYNTHETIC_ACCOUNT", "ANOTHER_SUBJECT", null])
  test(`MFA preserves only verified same-account device state (${subject ?? "cancelled"})`, async () => {
    const h = httpHarness({ mfa: true, subject });
    const calls = [];
    const browserEvents = [];
    h.ctx.accounts = {
      async password() {
        return {
          username: "EXAMPLE_SYNTHETIC_ACCOUNT",
          password: "EXAMPLE_SYNTHETIC_PASSWORD",
          attemptId: "EXAMPLE_ATTEMPT",
        };
      },
      async completePassword(id, request) {
        calls.push(["complete", id, request]);
      },
      async report() {},
    };
    h.ctx.browser = {
      async setCookies(url, cookies) {
        browserEvents.push(["setCookies", url, cookies]);
      },
      async open(url) {
        browserEvents.push(["open", url]);
      },
      async cookies() {
        return [
          {
            name: "CASTGC",
            value: "EXAMPLE_SYNTHETIC_GLOBAL",
            path: "/authserver",
            isSecure: true,
            isHttpOnly: true,
          },
        ];
      },
      async interact(options) {
        browserEvents.push(["interact", options.origins]);
        assert.equal(h.deviceState.size, 0);
        if (subject === null) return { status: "closed" };
        return {
          status: "completed",
          value: { ready: true },
          cookies: await Promise.all(
            options.cookieUrls.map(async (url) => ({ url, cookies: await h.ctx.browser.cookies(url) })),
          ),
        };
      },
    };
    const login = passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
    if (subject === null) await assert.rejects(login, /input_cancelled/);
    else await login;
    assert.equal(h.records.has("ids"), subject !== null);
    assert.equal(h.records.has("ehall"), subject !== null);
    assert.equal(calls.at(-1)[2].outcome, "unknown");
    if (subject === "EXAMPLE_SYNTHETIC_ACCOUNT") {
      const fingerprint = registeredFingerprint(h.events);
      assert.deepEqual(h.deviceState.get("device"), { username: subject, subject, fingerprint });
      const next = httpHarness({ needCaptcha: false, subject, deviceState: h.deviceState });
      next.ctx.accounts = h.ctx.accounts;
      await passwordLogin(next.ctx, { system: "ehall" }, "undergraduate");
      assert.equal(registeredFingerprint(next.events), fingerprint);
    } else {
      assert.equal(h.deviceState.size, 0);
    }
    const setCookies = browserEvents.find(([kind]) => kind === "setCookies");
    assert.ok(setCookies, "the accepted HTTP session must be restored into the page");
    assert.ok(setCookies[2].some((cookie) => cookie.name === "JSESSIONID"));
    const open = browserEvents.findIndex(([kind]) => kind === "open");
    const restored = browserEvents.findIndex(([kind]) => kind === "setCookies");
    assert.ok(restored >= 0 && restored < open, "cookies must be present before the page opens");
    assert.equal(
      h.events.some(
        ([kind, url, init]) =>
          kind === "request" &&
          url === "https://ids.xidian.edu.cn/authserver/login" &&
          init?.method === "POST",
      ),
      true,
      "the HTTP protocol submitted the password once",
    );
  });

test("saved password auto-solves the visible slider without another password attempt", async () => {
  const h = passwordHarness({ slider: { status: "solved", distance: 120, left: 253 } });
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.sliderCalls.length, 1);
  assert.match(h.sliderCalls[0], /solveSliderPage/);
  assert.equal(h.calls.at(-1)[2].outcome, "unknown");
});
test("a rejected or absent slider stays on the official page for the user", async () => {
  for (const slider of [{ status: "absent" }, { status: "rejected", attempts: 1 }, { status: "failed" }]) {
    const h = passwordHarness({ slider });
    await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.equal(h.sliderCalls.length, 1);
    assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  }
});
for (const code of ["browser_navigation_changed", "browser_not_loaded", "browser_failed"]) {
  test(`${code} while checking the slider is left to the interaction stage`, async () => {
    const h = passwordHarness({
      slider: () => {
        throw Object.assign(new Error(code), { code });
      },
    });
    await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  });
}
test("an unexpected slider bridge failure stops the login instead of guessing", async () => {
  const error = Object.assign(new Error("browser_concurrency_limit"), {
    code: "browser_concurrency_limit",
  });
  const h = passwordHarness({ slider: () => Promise.reject(error) });
  await assert.rejects(
    passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"),
    (actual) => actual === error && actual.authStage === "passwordSubmission",
  );
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.calls.at(-1)[2].outcome, "unknown");
});
test("a pre-submit challenge handoff never runs the slider automation", async () => {
  const h = passwordHarness({
    submission: "interactionRequired",
    outcome: (poll) => (poll <= 3 ? "interactionRequired" : null),
  });
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(h.sliderCalls.length, 0);
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
});
test("cancel leaves browser closed and explicit fallback uses normal official login", async () => {
  const cancelled = passwordHarness({ cancel: true });
  await assert.rejects(passwordLogin(cancelled.ctx, { system: "ehall" }, "undergraduate"), /input_cancelled/);
  assert.equal(cancelled.events.filter((e) => e[0] === "open").length, 0);
  const fallback = passwordHarness({ fallback: true });
  await passwordLogin(fallback.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(fallback.calls.filter((c) => c[0] === "submit" || c[0] === "complete").length, 0);
});
test("bad business data and storage failure never claim verified password success or retry", async () => {
  const failed = passwordHarness({ badProbe: true });
  await assert.rejects(
    passwordLogin(failed.ctx, { system: "ehall" }, "undergraduate"),
    /academic_response_invalid/,
  );
  assert.equal(failed.calls.at(-1)[2].outcome, "unknown");
  const disk = passwordHarness({ storageFailure: true });
  await assert.rejects(
    passwordLogin(disk.ctx, { system: "ehall" }, "undergraduate"),
    /account_storage_failed/,
  );
  assert.equal(disk.calls.filter((c) => c[0] === "complete").length, 1);
});
test("SDK14 primary expiry publishes an event and never prompts from ordinary query", async () => {
  const h = passwordHarness();
  h.records.set(
    "ids",
    JSON.stringify({
      version: 1,
      service: "ids",
      cookies: [
        {
          name: "CASTGC",
          value: "EXAMPLE_OLD",
          domain: "ids.xidian.edu.cn",
          path: "/authserver",
          hostOnly: true,
        },
      ],
      data: {},
    }),
  );
  h.ctx.fetch = async (url) => response(url, "<form id='pwdFromId'></form>");
  await assert.rejects(
    recoverAcademicSession(h.ctx, "undergraduate", "ehall"),
    (e) => e.code === "authentication_required",
  );
  assert.deepEqual(h.calls, [["report", "school", { status: "expired", reason: "primaryExpired" }]]);
  assert.equal(h.events.filter((e) => e[0] === "open").length, 0);
});
test("SDK14 missing IDS never claims primary expiry or prompts from an ordinary query", async () => {
  for (const child of [false, true]) {
    const h = passwordHarness();
    if (child)
      h.records.set(
        "ehall",
        JSON.stringify({
          version: 1,
          service: "ehall",
          data: {},
          cookies: [{ name: "MOD_AUTH_CAS", value: "EXAMPLE_OLD" }],
        }),
      );
    await assert.rejects(
      recoverAcademicSession(h.ctx, "undergraduate", "ehall"),
      (error) => error.code === "authentication_required",
    );
    assert.deepEqual(h.calls, [
      [
        "report",
        "school",
        {
          status: child ? "unknown" : "signedOut",
          reason: child ? "networkUnknown" : "signedOut",
        },
      ],
    ]);
    assert.equal(h.events.length, 0);
  }
});
function passwordDom(mobile = false) {
  let clicks = 0;
  let visible = true;
  const getClientRects = () => (visible ? [{}] : []);
  const inputs = [
    { value: "", dispatchEvent() {}, getClientRects },
    { value: "", dispatchEvent() {}, getClientRects },
  ];
  let action = "/authserver/login";
  const submit = {
    getClientRects,
    click() {
      clicks++;
    },
  };
  const form = {
    getClientRects,
    getAttribute: () => action,
    querySelector: (selector) =>
      selector === "#username" ? inputs[0] : selector === "#password" ? inputs[1] : submit,
  };
  const context = {
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Event: class {},
    location: { href: "https://ids.xidian.edu.cn/authserver/login" },
    document: {
      readyState: "complete",
      querySelector: (selector) => {
        if (selector === "#pwdFromId") return mobile ? null : form;
        if (selector === "#pwdLoginDiv form#loginFromId") return mobile ? form : null;
        // Mobile also has a hidden SMS form with the same input/button ids.
        // Looking up those ids globally must never select or submit that form.
        assert.fail(`unexpected global lookup: ${selector}`);
      },
    },
  };
  let callback;
  const events = {
    on(name, fn) {
      assert.equal(name, "ajaxComplete.eleconPasswordChallenge");
      callback = fn;
    },
    off(name, fn) {
      assert.equal(name, "ajaxComplete.eleconPasswordChallenge");
      if (callback === fn) callback = undefined;
    },
  };
  context.window = {
    needCaptcha: "",
    captchaSwitch: "2",
    jQuery: () => events,
    checkNeedCaptcha: () => complete(),
  };
  function complete(data = { isNeed: false }, status = 200, account = "EXAMPLE_USER") {
    // Model the school's success callback before jQuery ajaxComplete.
    context.window.needCaptcha = data.isNeed;
    callback?.(
      null,
      { status, responseJSON: data },
      {
        url: "/authserver/checkNeedCaptcha.htl",
        data: new URLSearchParams({ username: account }).toString(),
      },
    );
  }
  const fn = vm.runInNewContext(`(${submitSavedPassword.toString()})`, context);
  return {
    fn,
    context,
    inputs,
    complete,
    get clicks() {
      return clicks;
    },
    get listening() {
      return !!callback;
    },
    set action(value) {
      action = value;
    },
    set visible(value) {
      visible = value;
    },
  };
}
for (const mobile of [false, true]) {
  test(`actual ${mobile ? "mobile" : "desktop"} DOM submit scopes password inputs and clicks the page handler once`, async () => {
    const h = passwordDom(mobile);
    assert.equal(await h.fn(null, null, true), "ready");
    assert.equal(h.clicks, 0);
    assert.equal(h.inputs[0].value, "");
    assert.equal(await h.fn("EXAMPLE_USER", "EXAMPLE_PASSWORD"), "submitted");
    assert.equal(h.clicks, 1);
    assert.equal(h.inputs[0].value, "EXAMPLE_USER");
    assert.equal(h.listening, false);
    h.action = "https://outside.example/login";
    assert.equal(await h.fn("OTHER", "OTHER"), "invalid");
    assert.equal(h.clicks, 1);
    h.action = "/authserver/other";
    assert.equal(await h.fn("OTHER", "OTHER"), "invalid");
    assert.equal(h.clicks, 1);
    h.action = "/authserver/login";
    h.visible = false;
    assert.equal(await h.fn("OTHER", "OTHER"), "pending");
    assert.equal(h.clicks, 1);
    assert.equal(h.inputs[0].value, "EXAMPLE_USER");
  });
  test(`${mobile ? "mobile" : "desktop"} waits for the entered account's CAPTCHA check before opening its slider`, async () => {
    const h = passwordDom(mobile);
    h.context.window.checkNeedCaptcha = () => {};
    const submitted = h.fn("EXAMPLE_USER", "EXAMPLE_PASSWORD");
    assert.equal(h.clicks, 0, "the initial false flag must never authorize password submission");
    h.complete({ isNeed: false }, 200, "OTHER_ACCOUNT");
    await Promise.resolve();
    assert.equal(h.clicks, 0);
    assert.equal(h.listening, true);
    h.complete({ isNeed: true });
    assert.equal(await submitted, "submitted");
    assert.equal(h.context.window.needCaptcha, true);
    assert.equal(h.clicks, 1, "the official handler now opens its slider instead of posting the password");
    assert.equal(h.listening, false);
  });
}
for (const reason of [
  "http",
  "invalid",
  "activation",
  "image",
  "missing",
  "changed",
  "disabled",
  "navigation",
]) {
  test(`pre-submit ${reason} remains interactive without clicking the password handler`, async () => {
    const h = passwordDom();
    const page = h.context.window;
    page.checkNeedCaptcha = () => {
      if (reason === "changed") h.inputs[0].value = "USER_EDIT";
      if (reason === "disabled") h.inputs[1].disabled = true;
      if (reason === "navigation")
        h.context.location.href = "https://ids.xidian.edu.cn/authserver/reAuthCheck/reAuthLogin.do";
      h.complete(
        reason === "invalid"
          ? {}
          : reason === "activation"
            ? { isNeed: true, isNeedActive: true }
            : { isNeed: true },
        reason === "http" ? 503 : 200,
      );
    };
    if (reason === "image") page.captchaSwitch = "1";
    if (reason === "missing") delete page.checkNeedCaptcha;
    assert.equal(await h.fn("EXAMPLE_USER", "EXAMPLE_PASSWORD"), "interactionRequired");
    assert.equal(h.clicks, 0);
    assert.equal(h.listening, false);
  });
}
test("actual DOM outcome uses visible IDS error evidence, not arbitrary body text", () => {
  let message = "用户名或密码错误",
    shown = true,
    captcha = false,
    challengeSelector = "#sliderCaptcha";
  const context = {
    URL,
    location: { href: "https://ids.xidian.edu.cn/authserver/login" },
    document: {
      body: { textContent: "账号已禁用" },
      querySelectorAll: (selector) =>
        selector.startsWith("#msg")
          ? [
              {
                getClientRects: () => (shown ? [{}] : []),
                get textContent() {
                  return message;
                },
              },
            ]
          : captcha && selector.split(",").some((part) => part.trim() === challengeSelector)
            ? [{ getClientRects: () => [{}] }]
            : [],
    },
  };
  const inspect = vm.runInNewContext(`(${inspectPasswordOutcome.toString()})`, context);
  const fn = () => inspect(IDS_PASSWORD_REJECTED.source, IDS_ACCOUNT_DISABLED.source);
  assert.equal(fn(), "credentialsRejected");
  message = "用户名或密码有误";
  assert.equal(fn(), "credentialsRejected");
  message = "账号已被锁定";
  assert.equal(fn(), "accountDisabled");
  message = "未知错误";
  assert.equal(fn(), null);
  message = "账号已禁用";
  assert.equal(fn(), "accountDisabled");
  message = "图形验证码错误";
  assert.equal(fn(), "interactionRequired");
  shown = false;
  assert.equal(fn(), null);
  captcha = true;
  assert.equal(fn(), "interactionRequired");
  challengeSelector = "#sliderCaptchaDiv";
  assert.equal(fn(), null, "an empty permanent container is not an active challenge");
  challengeSelector = "#sliderCaptchaDiv #captcha-id";
  assert.equal(fn(), "interactionRequired");
  challengeSelector = "#sliderCaptchaDiv #sliderDiv";
  assert.equal(fn(), "interactionRequired");
  context.location.href = "https://outside.example/login";
  assert.equal(fn(), null);
});

test("official IDS page defaults only its seven-day checkbox", () => {
  let box;
  let clicks = 0;
  const location = { href: "https://ids.xidian.edu.cn/authserver/login" };
  const document = {
    querySelector(selector) {
      assert.equal(selector, 'form#pwdFromId input#rememberMe[type="checkbox"][name="rememberMe"]');
      return box;
    },
  };
  const initialize = vm.runInNewContext(`(${selectRememberMe.toString()})`, { URL, location, document });
  initialize();
  box = {
    checked: false,
    disabled: true,
    click() {
      clicks++;
      this.checked = true;
    },
  };
  initialize();
  assert.equal(clicks, 0);
  box.disabled = false;
  initialize();
  initialize();
  assert.equal(clicks, 1);
  box.checked = false;
  for (const href of ["https://outside.example/authserver/login", "https://ids.xidian.edu.cn/other"]) {
    location.href = href;
    initialize();
  }
  assert.equal(clicks, 1);
});

test("SDK23 IDS uses the generic interaction then proves staged cookies before saving", async () => {
  const h = passwordHarness();
  const originalFetch = h.ctx.fetch;
  let interactions = 0;
  let proofs = 0;
  h.ctx.browser.interact = async (options) => {
    interactions++;
    assert.equal(options.url, undefined, "continue the document after its single password submit");
    assert.deepEqual(options.origins, ["https://ids.xidian.edu.cn"]);
    assert.ok(options.until.includes("inspectPasswordOutcome"));
    return {
      status: "completed",
      value: { ready: true },
      cookies: await Promise.all(
        options.cookieUrls.map(async (url) => ({ url, cookies: await h.ctx.browser.cookies(url) })),
      ),
    };
  };
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/personalInfo/accountSecurity/accountSetting")) {
      proofs++;
      assert.equal(h.records.has("ids"), false, "page completion cannot commit unverified cookies");
      assert.equal(init.method, "POST");
      return response(url, { code: 0, datas: { userid: "SYNTHETIC_PRINCIPAL" } });
    }
    return originalFetch(url, init);
  };
  await passwordLogin(h.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(interactions, 1);
  assert.equal(proofs, 1);
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.records.has("ehall"), true);
});

test("SDK23 hands an ambiguous submit to the same page and respects the user's close", async () => {
  const error = Object.assign(new Error("host failure"), { code: "browser_failed" });
  const h = passwordHarness({ submitError: error });
  let interactions = 0;
  h.ctx.browser.interact = async (options) => {
    interactions++;
    assert.equal(options.url, undefined);
    assert.deepEqual(options.origins, ["https://ids.xidian.edu.cn"]);
    return { status: "closed" };
  };
  await assert.rejects(passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"), /input_cancelled/);
  assert.equal(interactions, 1);
  assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
  assert.equal(h.records.has("ids"), false);
});

test("SDK23 personal-center completion does not depend on a second in-page HTTP probe", async () => {
  const h = passwordHarness();
  let proofs = 0;
  h.ctx.fetch = async (url) => {
    proofs++;
    return response(url, { code: 0, datas: { userid: "SYNTHETIC_PRINCIPAL" } });
  };
  h.ctx.browser.interact = async (options) => {
    const context = {
      URL,
      location: { href: "https://ids.xidian.edu.cn/personalInfo/personalMobile/index.html" },
      document: {
        readyState: "complete",
        querySelector: () => null,
        querySelectorAll: () => [],
      },
      fetch: async () => {
        throw new Error("synthetic_webview_probe_unavailable");
      },
    };
    const until = vm.runInNewContext(`(${options.until})`, context);
    for (const path of ["personalMobile", "personCenter"]) {
      context.location.href = `https://ids.xidian.edu.cn/personalInfo/${path}/index.html`;
      assert.equal((await until(...options.args))?.done, true);
    }
    for (const url of [
      "https://ids.xidian.edu.cn/authserver/login",
      "https://ids.xidian.edu.cn/authserver/reAuthCheck/reAuthLoginView.do",
      "https://ids.xidian.edu.cn.evil.example/personalInfo/personCenter/index.html",
    ]) {
      context.location.href = url;
      assert.equal(await until(...options.args), null);
    }
    context.location.href = "https://ids.xidian.edu.cn/personalInfo/personCenter/index.html";
    context.document.readyState = "loading";
    assert.equal(await until(...options.args), null);
    context.document.readyState = "complete";
    context.document.querySelectorAll = () => [{ getClientRects: () => [] }];
    assert.equal(
      (await until(...options.args))?.done,
      true,
      "a hidden form template cannot hold the page open",
    );
    context.document.querySelectorAll = () => [{ getClientRects: () => [{}] }];
    assert.equal(await until(...options.args), null, "a visible login or MFA form still needs the user");
    return {
      status: "completed",
      value: { ready: true },
      cookies: await Promise.all(
        options.cookieUrls.map(async (url) => ({ url, cookies: await h.ctx.browser.cookies(url) })),
      ),
    };
  };
  const result = await interactForIdsSession(h.ctx, null, { passwordAttempt: true });
  assert.equal(result.verified.accountId, "SYNTHETIC_PRINCIPAL");
  assert.equal(proofs, 1, "only the independent native proof establishes the account");
});

for (const subject of ["1111111111", "WEB_ACCOUNT_B"]) {
  test(`editable SDK23 login for ${subject} retains the session without attesting the native password`, async () => {
    const h = passwordHarness({ username: "1111111111" });
    h.ctx.browser.interact = async ({ cookieUrls }) => ({
      status: "completed",
      value: { ready: true },
      cookies: await Promise.all(
        cookieUrls.map(async (url) => ({ url, cookies: await h.ctx.browser.cookies(url) })),
      ),
    });
    const fetch = h.ctx.fetch;
    h.ctx.fetch = (url, init) =>
      url.endsWith("/personalInfo/accountSecurity/accountSetting")
        ? Promise.resolve(response(url, { code: 0, datas: { userid: subject } }))
        : fetch(url, init);
    const result = await createAccountDerivationHandlers("undergraduate").acquireIds(h.ctx);
    assert.equal(result.accountId, subject);
    const saved = JSON.parse(h.records.get("ids")).data;
    assert.equal(saved.verifiedSubject, subject);
    assert.equal(saved.studentId, subject === "1111111111" ? subject : undefined);
    assert.equal(h.calls.at(-1)[2].outcome, "unknown");
  });
}

test("manual SDK23 login keeps the independently verified student ID and clears old business identities", async () => {
  const h = harness();
  h.records.set(
    "ehall",
    JSON.stringify({ version: 1, service: "ehall", cookies: [], data: { studentId: "1111111111" } }),
  );
  h.ctx.browser.interact = async (options) => ({
    status: "completed",
    value: { ready: true },
    cookies: await Promise.all(
      options.cookieUrls.map(async (url) => ({ url, cookies: await h.ctx.browser.cookies(url) })),
    ),
  });
  h.ctx.fetch = async (url) => response(url, { code: 0, datas: { userid: "2222222222" } });
  await loginIds(h.ctx, {}, "undergraduate");
  assert.equal(JSON.parse(h.records.get("ids")).data.studentId, "2222222222");
  assert.equal(JSON.parse(h.records.get("ids")).data.verifiedSubject, "2222222222");
  assert.equal(h.records.has("ehall"), false);
});

for (const [status, value, code] of [
  ["closed", null, "input_cancelled"],
  ["timedOut", null, "xidian_login_timeout"],
  ["completed", { outcome: "credentialsRejected" }, "xidian_login_required_ehall"],
  ["completed", { outcome: "accountDisabled" }, "xidian_login_required_ehall"],
])
  test(`SDK23 ${status}/${value?.outcome ?? "none"} cannot commit or replay login`, async () => {
    const h = passwordHarness();
    h.ctx.browser.interact = async () => ({ status, value, cookies: [] });
    await assert.rejects(
      passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"),
      (e) => e.code === code || e.message === code,
    );
    assert.equal(h.calls.filter((c) => c[0] === "submit").length, 1);
    assert.equal(h.calls.at(-1)[2].outcome, "unknown");
    assert.equal(h.records.size, 0);
    assert.equal(h.events.filter((e) => e[0] === "request").length, 0);
  });

test("SDK23 IDS page completion cannot save a session rejected by the native proof", async () => {
  const h = passwordHarness();
  h.ctx.browser.interact = async (options) => ({
    status: "completed",
    value: { ready: true },
    cookies: await Promise.all(
      options.cookieUrls.map(async (url) => ({
        url,
        cookies: await h.ctx.browser.cookies(url),
      })),
    ),
  });
  h.ctx.fetch = async (url) => response(url, { code: 0, datas: { userid: "" } });
  await assert.rejects(passwordLogin(h.ctx, { system: "ehall" }, "undergraduate"));
  assert.equal(h.records.size, 0);
  assert.equal(h.calls.filter((call) => call[0] === "submit").length, 1);
  assert.equal(
    h.calls.some((call) => call[0] === "complete" && call[2]?.outcome === "authenticated"),
    false,
  );
});

test("visible WebView login and MFA handoff capture real bfp + User-Agent for subsequent HTTP logins", async () => {
  const webviewUa =
    "Mozilla/5.0 (Linux; Android 15; Synthetic; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36";
  const webviewBfp = "FEDCBA9876543210FEDCBA9876543210";
  const subject = "1000000001";

  // 1. First login via HTTP hits MFA and hands off to visible WebView, where IDS
  // common-header.js writes localStorage["browser_fingerprint"] under the real WebView UA.
  const first = httpHarness({ mfa: true, username: subject, subject });
  first.ctx.accounts = {
    async password() {
      return { username: subject, password: "EXAMPLE_SYNTHETIC_PASSWORD", attemptId: "ATTEMPT_1" };
    },
    async completePassword() {},
    async report() {},
  };
  first.ctx.browser = {
    async setCookies() {},
    async open() {},
    async cookies() {
      return [
        {
          name: "CASTGC",
          value: "EXAMPLE_SYNTHETIC_GLOBAL",
          path: "/authserver",
          isSecure: true,
          isHttpOnly: true,
        },
      ];
    },
    async interact(options) {
      let storedBfp = ` ${webviewBfp.toLowerCase()} `;
      let currentUa = webviewUa;
      const context = {
        URL,
        location: { href: "https://ids.xidian.edu.cn/personalInfo/personalMobile/index.html" },
        document: {
          readyState: "complete",
          querySelector: () => null,
          querySelectorAll: () => [],
        },
        localStorage: {
          getItem: (key) => (key === "browser_fingerprint" ? storedBfp : null),
        },
        navigator: {
          get userAgent() {
            return currentUa;
          },
        },
      };
      const until = vm.runInNewContext(`(${options.until})`, context);
      const validOutcome = JSON.parse(JSON.stringify(await until(...options.args)));
      assert.deepEqual(validOutcome, {
        done: true,
        value: { ready: true, device: { fingerprint: webviewBfp, userAgent: webviewUa } },
      });
      // Malformed values are ignored rather than corrupting storage or headers.
      storedBfp = "not-a-valid-32-char-hex";
      currentUa = "bad\r\nheader";
      assert.deepEqual(JSON.parse(JSON.stringify(await until(...options.args))), {
        done: true,
        value: { ready: true },
      });
      return {
        status: "completed",
        value: validOutcome.value,
        cookies: await Promise.all(
          options.cookieUrls.map(async (url) => ({ url, cookies: await first.ctx.browser.cookies(url) })),
        ),
      };
    },
  };
  await passwordLogin(first.ctx, { system: "ehall" }, "undergraduate");
  const initialHttpBfp = registeredFingerprint(first.events);
  assert.notEqual(initialHttpBfp, webviewBfp);
  assert.deepEqual(first.deviceState.get("device"), {
    username: subject,
    subject,
    fingerprint: webviewBfp,
    userAgent: webviewUa,
  });

  // 2. Subsequent saved-password login runs purely over HTTP with the captured WebView bfp + UA.
  const second = httpHarness({
    needCaptcha: false,
    mobile: true,
    userAgent: webviewUa,
    username: subject,
    subject,
    deviceState: first.deviceState,
  });
  second.ctx.accounts = first.ctx.accounts;
  second.ctx.browser = {
    async open() {
      assert.fail("trusted WebView bfp + User-Agent must finish over HTTP without WebView");
    },
  };
  await passwordLogin(second.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(registeredFingerprint(second.events), webviewBfp);

  // 3. Direct manual WebView login (without prior saved password) also populates ids-http-device,
  // and a subsequent alias login for the same verified principal reuses the WebView bfp + UA.
  const manualState = new Map();
  const manual = httpHarness({ subject, deviceState: manualState });
  manual.ctx.browser = first.ctx.browser;
  await loginIds(manual.ctx, { forceLogin: true }, "undergraduate");
  assert.deepEqual(manualState.get("device"), {
    username: subject,
    subject,
    fingerprint: webviewBfp,
    userAgent: webviewUa,
  });

  const aliasLogin = httpHarness({
    needCaptcha: false,
    mobile: true,
    userAgent: webviewUa,
    username: "EXAMPLE_ALIAS_LOGIN",
    subject,
    deviceState: manualState,
  });
  aliasLogin.records.set("ids", manual.records.get("ids"));
  aliasLogin.ctx.accounts = {
    async password() {
      return {
        username: "EXAMPLE_ALIAS_LOGIN",
        password: "EXAMPLE_SYNTHETIC_PASSWORD",
        attemptId: "ATTEMPT_ALIAS",
      };
    },
    async completePassword() {},
    async report() {},
  };
  await passwordLogin(aliasLogin.ctx, { system: "ehall" }, "undergraduate");
  assert.equal(registeredFingerprint(aliasLogin.events), webviewBfp);
  assert.deepEqual(manualState.get("device"), {
    username: "EXAMPLE_ALIAS_LOGIN",
    subject,
    fingerprint: webviewBfp,
    userAgent: webviewUa,
  });
});
