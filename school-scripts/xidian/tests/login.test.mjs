// Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { cardLogin, createLogin, extractCardOpenId, LOGIN_TARGETS } from "../src/login.js";
import { normalizeBrowserCookies } from "../src/session.js";
import { IDS_URLS } from "../src/webview_login.js";
import { harness as webviewHarness } from "./fixtures/webview.fixture.mjs";

const IDS = "https://ids.xidian.edu.cn/authserver/login";
const CARD_HOME = "https://v8scan.xidian.edu.cn/home/openHomePage";
const OPAC_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.EXAMPLE_SIGNATURE";

function savedSession(service, url, rawCookies, data = {}) {
  return { version: 1, service, cookies: normalizeBrowserCookies(url, rawCookies), data, updatedAt: 100 };
}

function defaultCardCookies(url) {
  return [
    {
      name: "EXAMPLE_SYNTHETIC_SESSION",
      value: url.includes("ids.xidian.edu.cn") ? "example-synthetic-ids" : "example-synthetic-card",
      path: "/",
      isSecure: true,
      isHttpOnly: true,
    },
  ];
}

function cardHarness({
  saved = {},
  snapshots,
  cookies = defaultCardCookies,
  interactOverride,
} = {}) {
  let clock = 5000;
  const events = [];
  const records = new Map(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)]));
  const ctx = {
    now: () => clock,
    log: (_, message) => events.push(["log", message]),
    credentials: {
      async get(key, options) {
        assert.equal(options.namespace, "xidian.auth");
        events.push(["read", key]);
        return records.has(key) ? { key, value: records.get(key), namespace: options.namespace } : null;
      },
      async set(key, value, options) {
        assert.equal(options.namespace, "xidian.auth");
        records.set(key, value);
        events.push(["save", key]);
      },
    },
    browser: {
      async setCookies(url, values) {
        events.push(["restore", url, values]);
      },
      async interact(options) {
        events.push(["interact", options]);
        if (interactOverride) return interactOverride(options);
        const rounds = snapshots ?? [
          {
            trigger: "until",
            url: CARD_HOME,
            value: { openid: "EXAMPLE_SYNTHETIC_OPENID" },
          },
        ];
        for (const round of rounds) {
          const cookieSnapshots =
            round.cookies ??
            options.cookieUrls.map((url) => ({
              url,
              cookies: cookies(url),
            }));
          const verdict = await options.onCheck({
            trigger: round.trigger ?? "until",
            url: round.url ?? "",
            value: round.value ?? null,
            ...(round.extracted !== undefined ? { extracted: round.extracted } : {}),
            cookies: cookieSnapshots,
          });
          events.push(["onCheck", verdict]);
          if (verdict === true || verdict?.done === true) {
            return {
              status: "completed",
              value: verdict === true ? round.value : verdict.value,
              cookies: cookieSnapshots,
            };
          }
        }
        return { status: "timedOut", value: null, cookies: [] };
      },
    },
  };
  return { ctx, events, records };
}

test("a campus-card login request opens and harvests the card target via browser.interact({ onCheck })", async () => {
  const h = cardHarness({
    saved: {
      ids: savedSession("ids", IDS, [{ name: "CASTGC", value: "example-synthetic-tgc", path: "/authserver" }], {
        role: "undergraduate",
        fingerprint: "EXAMPLE_SYNTHETIC_BFP",
      }),
      card: savedSession("card", CARD_HOME, [{ name: "OLD", value: "example-synthetic-old", path: "/home" }]),
    },
  });
  const result = await createLogin("undergraduate")(h.ctx, { requiredRef: "card-session" });
  const interactAt = h.events.findIndex(([kind]) => kind === "interact");
  const restores = h.events
    .map(([kind], idx) => (kind === "restore" ? idx : -1))
    .filter((idx) => idx >= 0);
  assert.ok(restores.length >= 2);
  assert.ok(restores.every((idx) => idx < interactAt), "cookies must be restored before interact opens");

  const options = h.events[interactAt][1];
  assert.equal(options.url, LOGIN_TARGETS.card.openUrl);
  assert.deepEqual(options.origins, [
    "https://v8scan.xidian.edu.cn",
    "https://xxcapp.xidian.edu.cn",
    "https://ids.xidian.edu.cn",
  ]);
  assert.deepEqual(options.cookieUrls, [...LOGIN_TARGETS.card.cookieUrls, ...IDS_URLS]);
  assert.equal(typeof options.onCheck, "function");

  assert.ok(h.records.has("card"));
  assert.equal(h.records.has("ehall"), false);
  const card = JSON.parse(h.records.get("card"));
  assert.equal(card.data.openid, "EXAMPLE_SYNTHETIC_OPENID");
  assert.equal(card.data.openidFetchedAt, h.ctx.now());
  const ids = JSON.parse(h.records.get("ids"));
  assert.equal(ids.data.fingerprint, "EXAMPLE_SYNTHETIC_BFP");
  assert.equal(ids.data.role, "undergraduate");
  assert.equal(result.sectionId, "xidian.login");
  assert.doesNotMatch(JSON.stringify(result), /EXAMPLE_SYNTHETIC/);
});

test("card onCheck waits through IDS/OAuth hops and completes on real v8scan openid (until or extracted)", async () => {
  for (const mode of ["until", "extracted"]) {
    const h = cardHarness({
      snapshots: [
        { trigger: "navigation", url: IDS, value: null },
        { trigger: "navigation", url: "https://xxcapp.xidian.edu.cn/oauth/authorize", value: null },
        { trigger: "navigation", url: LOGIN_TARGETS.card.openUrl, value: null },
        { trigger: "navigation", url: "https://evil.invalid/home/openHomePage", value: { openid: "SPOOFED" } },
        { trigger: "navigation", url: CARD_HOME, value: { openid: "   " } },
        { trigger: "navigation", url: CARD_HOME, value: { openid: "REAL_OPENID" }, cookies: [] },
        mode === "until"
          ? { trigger: "until", url: CARD_HOME, value: { openid: " example-synthetic-actual-openid " } }
          : { trigger: "manual", url: CARD_HOME, value: null, extracted: { openid: "example-synthetic-actual-openid" } },
      ],
      saved: {
        ids: savedSession("ids", IDS, [], {
          role: "postgraduate",
          fingerprint: "EXAMPLE_SYNTHETIC_FINGERPRINT",
        }),
      },
    });
    const result = await cardLogin(h.ctx, { studentId: "EXAMPLE_SYNTHETIC_STUDENT" }, "postgraduate");
    const verdicts = h.events.filter(([kind]) => kind === "onCheck").map(([, v]) => v);
    assert.equal(verdicts.length, 7);
    assert.ok(verdicts.slice(0, 6).every((v) => v?.done === false));
    assert.equal(verdicts[6].done, true);
    assert.equal(JSON.parse(h.records.get("card")).data.openid, "example-synthetic-actual-openid");
    assert.equal(JSON.parse(h.records.get("card")).data.studentId, "EXAMPLE_SYNTHETIC_STUDENT");
    assert.equal(JSON.parse(h.records.get("card")).data.openidFetchedAt, h.ctx.now());
    assert.deepEqual(JSON.parse(h.records.get("ids")).data, {
      role: "postgraduate",
      fingerprint: "EXAMPLE_SYNTHETIC_FINGERPRINT",
      studentId: "EXAMPLE_SYNTHETIC_STUDENT",
    });
    assert.doesNotMatch(JSON.stringify(result), /example-synthetic-actual-openid|EXAMPLE_SYNTHETIC_STUDENT/);
  }
});

test("card login removes deleted known/unknown cookies while preserving unrelated paths", async () => {
  const old = savedSession("card", CARD_HOME, [
    { name: "SID", value: "EXAMPLE_SYNTHETIC_DELETED_KNOWN", path: "/home" },
    { name: "UNRELATED", value: "EXAMPLE_SYNTHETIC_UNRELATED", path: "/unvisited" },
  ]);
  old.cookies.push(
    ...normalizeBrowserCookies(CARD_HOME, [{ name: "OLD_UNKNOWN", value: "EXAMPLE_SYNTHETIC_DELETED_UNKNOWN" }]),
  );
  const h = cardHarness({
    saved: {
      ids: savedSession("ids", IDS, [{ name: "TGC", value: "EXAMPLE_SYNTHETIC_DELETED_TGC", path: "/authserver" }], {
        fingerprint: "EXAMPLE_SYNTHETIC_FINGERPRINT",
      }),
      card: old,
    },
    cookies: (url) =>
      url.includes("v8scan.xidian.edu.cn/home")
        ? [{ name: "SID", value: "EXAMPLE_SYNTHETIC_NEW", path: "/home" }]
        : [],
  });
  await cardLogin(h.ctx, {}, "undergraduate");
  const session = JSON.parse(h.records.get("card"));
  assert.ok(session.cookies.some((c) => c.value === "EXAMPLE_SYNTHETIC_NEW"));
  assert.ok(session.cookies.some((c) => c.value === "EXAMPLE_SYNTHETIC_UNRELATED"));
  assert.doesNotMatch(JSON.stringify(session), /EXAMPLE_SYNTHETIC_DELETED/);
  const ids = JSON.parse(h.records.get("ids"));
  assert.deepEqual(ids.cookies, []);
  assert.equal(ids.data.fingerprint, "EXAMPLE_SYNTHETIC_FINGERPRINT");
});

test("closed, timedOut, invalid, or blocked card interaction never saves or overwrites prior sessions", async () => {
  const oldCard = savedSession("card", CARD_HOME, [], { openid: "EXAMPLE_SYNTHETIC_OLD_OPENID" });
  const oldIds = savedSession("ids", IDS, [{ name: "CASTGC", value: "EXAMPLE_SYNTHETIC_OLD_TGC", path: "/authserver" }]);
  for (const [label, override, expected] of [
    ["closed", async () => ({ status: "closed", value: null, cookies: [] }), /input_cancelled/],
    ["timedOut", async () => ({ status: "timedOut", value: null, cookies: [] }), /xidian_login_timeout/],
    [
      "emptyOpenid",
      async () => ({ status: "completed", value: { openid: "", cookies: [] }, cookies: [] }),
      /academic_response_invalid/,
    ],
    [
      "blocked",
      async () => {
        throw new Error("browser_navigation_blocked");
      },
      /browser_navigation_blocked/,
    ],
  ]) {
    const h = cardHarness({ saved: { card: oldCard, ids: oldIds }, interactOverride: override });
    await assert.rejects(cardLogin(h.ctx, {}, "undergraduate"), expected, label);
    assert.deepEqual(JSON.parse(h.records.get("card")), oldCard);
    assert.deepEqual(JSON.parse(h.records.get("ids")), oldIds);
    assert.equal(
      h.events.some(([kind]) => kind === "save"),
      false,
    );
  }
});

test("extractCardOpenId DOM probe requires https v8scan origin, ready document, no password form, and hidden openid", () => {
  function runProbe(url, { openid, passwordForm = false, readyState = "complete" } = {}) {
    const context = {
      URL,
      location: { href: url },
      document: {
        readyState,
        querySelector: (selector) => {
          if (selector === "#pwdFromId") return passwordForm ? {} : null;
          if (selector === 'input#openid[type="hidden"]') return openid === undefined ? null : { value: openid };
          return null;
        },
      },
    };
    const fn = vm.runInNewContext(`(${extractCardOpenId.toString()})`, context);
    const out = fn();
    return out === null ? null : JSON.parse(JSON.stringify(out));
  }

  assert.equal(runProbe("https://ids.xidian.edu.cn/authserver/login", { openid: "fake" }), null);
  assert.equal(runProbe("http://v8scan.xidian.edu.cn/home/openHomePage", { openid: "fake" }), null);
  assert.equal(runProbe("https://v8scan.xidian.edu.cn.evil.example/home/openHomePage", { openid: "fake" }), null);
  assert.equal(runProbe(LOGIN_TARGETS.card.openUrl, {}), null);
  assert.equal(runProbe(CARD_HOME, { openid: "   " }), null);
  assert.equal(runProbe(CARD_HOME, { openid: "abc", readyState: "interactive" }), null);
  assert.equal(runProbe(CARD_HOME, { openid: "abc", passwordForm: true }), null);
  assert.deepEqual(runProbe(CARD_HOME, { openid: " example-synthetic-openid " }), {
    openid: "example-synthetic-openid",
  });
});

test("library login target exchanges OPAC JWT using verified IDS without browser scraping", async () => {
  const h = webviewHarness();
  h.records.set(
    "ids",
    JSON.stringify(
      savedSession(
        "ids",
        IDS,
        [{ name: "CASTGC", value: "EXAMPLE_SYNTHETIC_GLOBAL", path: "/authserver", isSecure: true }],
        { verifiedSubject: "2026000001" },
      ),
    ),
  );
  delete h.ctx.browser;
  h.ctx.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.origin === "https://tyrzfw.chaoxing.com" && parsed.pathname === "/auth/xidian/cas/init") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () =>
          `<script>window.location.href = "${IDS}?service=${encodeURIComponent("https://tyrzfw.chaoxing.com/auth/xidian/cas/index")}";</script>`,
      };
    }
    if (parsed.origin === "https://ids.xidian.edu.cn") {
      return {
        url,
        status: 302,
        ok: false,
        headers: {
          get: (k) => (k.toLowerCase() === "location" ? "https://tyrzfw.chaoxing.com/auth/xidian/cas/index" : null),
          getSetCookie: () => [],
        },
        text: async () => "",
      };
    }
    if (parsed.origin === "https://tyrzfw.chaoxing.com" && parsed.pathname === "/auth/xidian/cas/index") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () => `{data:"D",enc:"E",displayName:"N",time:123,userRole:1}`,
      };
    }
    if (parsed.origin === "https://tyrzfw.chaoxing.com" && parsed.pathname === "/auth/xidian/cas/login") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ status: true }),
      };
    }
    if (parsed.origin === "https://mfindxidian.libsp.cn" && parsed.pathname === "/find/sso/login/xidian/1") {
      return {
        url,
        status: 302,
        ok: false,
        headers: {
          get: (k) =>
            k.toLowerCase() === "location"
              ? `https://mfindxidian.libsp.cn/#/home?jwt=${OPAC_JWT}`
              : null,
          getSetCookie: () => [],
        },
        text: async () => "",
      };
    }
    if (parsed.pathname === "/find/homePage/getGroupCode") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ code: 0, data: { groupCode: "EXAMPLE_SYNTHETIC_GROUP" } }),
      };
    }
    if (parsed.pathname === "/find/loanInfo/loanList") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ code: 0, data: { searchResult: [] } }),
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const result = await createLogin("undergraduate")(h.ctx, { requiredRef: "library-session" });
  assert.equal(result.sectionId, "xidian.login");
  const saved = JSON.parse(h.records.get("library"));
  assert.equal(saved.data.token, OPAC_JWT);
  assert.equal(saved.data.groupCode, "EXAMPLE_SYNTHETIC_GROUP");
  assert.doesNotMatch(JSON.stringify(result), /EXAMPLE_SYNTHETIC|EXAMPLE_SIGNATURE/);
});

test("library login acquires IDS on authentication_required, preserves authSystem=library, and passes through non-auth errors", async () => {
  function libraryFetch(url, init, baseFetch) {
    const parsed = new URL(url);
    if (parsed.origin === "https://ids.xidian.edu.cn" && parsed.pathname === "/personalInfo/accountSecurity/accountSetting") {
      return baseFetch(url, init);
    }
    if (parsed.origin === "https://tyrzfw.chaoxing.com" && parsed.pathname === "/auth/xidian/cas/init") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () =>
          `<script>window.location.href = "${IDS}?service=${encodeURIComponent("https://tyrzfw.chaoxing.com/auth/xidian/cas/index")}";</script>`,
      };
    }
    if (parsed.origin === "https://ids.xidian.edu.cn") {
      return {
        url,
        status: 302,
        ok: false,
        headers: {
          get: (k) => (k.toLowerCase() === "location" ? "https://tyrzfw.chaoxing.com/auth/xidian/cas/index" : null),
          getSetCookie: () => [],
        },
        text: async () => "",
      };
    }
    if (parsed.origin === "https://tyrzfw.chaoxing.com" && parsed.pathname === "/auth/xidian/cas/index") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () => `{data:"D",enc:"E",displayName:"N",time:123,userRole:1}`,
      };
    }
    if (parsed.origin === "https://tyrzfw.chaoxing.com" && parsed.pathname === "/auth/xidian/cas/login") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ status: true }),
      };
    }
    if (parsed.origin === "https://mfindxidian.libsp.cn" && parsed.pathname === "/find/sso/login/xidian/1") {
      return {
        url,
        status: 302,
        ok: false,
        headers: {
          get: (k) =>
            k.toLowerCase() === "location"
              ? `https://mfindxidian.libsp.cn/#/home?jwt=${OPAC_JWT}`
              : null,
          getSetCookie: () => [],
        },
        text: async () => "",
      };
    }
    if (parsed.pathname === "/find/homePage/getGroupCode") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ code: 0, data: { groupCode: "EXAMPLE_SYNTHETIC_GROUP" } }),
      };
    }
    if (parsed.pathname === "/find/loanInfo/loanList") {
      return {
        url,
        status: 200,
        ok: true,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ code: 0, data: { searchResult: [] } }),
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }

  // 1. Missing IDS triggers loginIds once, then retries exchangeLibrary successfully.
  const fallback = webviewHarness();
  const baseFetch = fallback.ctx.fetch;
  fallback.ctx.fetch = async (url, init) => libraryFetch(url, init, baseFetch);
  const out = await createLogin("undergraduate")(fallback.ctx, { requiredRef: "library-session" });
  assert.equal(out.sectionId, "xidian.login");
  assert.equal(fallback.events.filter(([kind]) => kind === "open").length, 1);
  assert.equal(JSON.parse(fallback.records.get("library")).data.token, OPAC_JWT);

  // 2. Rejected IDS credentials during requiredRef="library-session" report authSystem="library", not "ehall".
  const rejected = webviewHarness();
  rejected.ctx.browser.interact = async () => ({
    status: "completed",
    value: { outcome: "credentialsRejected" },
    cookies: [],
  });
  await assert.rejects(
    createLogin("undergraduate")(rejected.ctx, { requiredRef: "library-session" }),
    (err) => err.authSystem === "library" && err.code === "authentication_required",
  );
  assert.equal(rejected.records.has("library"), false);

  // 3. Non-auth upstream failure passes through without opening browser or overwriting old library session.
  const broken = webviewHarness();
  const oldLibrary = savedSession("library", "https://mfindxidian.libsp.cn/", [], {
    token: "example-synthetic-old-jwt",
  });
  broken.records.set(
    "ids",
    JSON.stringify(
      savedSession(
        "ids",
        IDS,
        [{ name: "CASTGC", value: "EXAMPLE_SYNTHETIC_GLOBAL", path: "/authserver", isSecure: true }],
        { verifiedSubject: "2026000001" },
      ),
    ),
  );
  broken.records.set("library", JSON.stringify(oldLibrary));
  broken.ctx.fetch = async (url) => ({
    url,
    status: 500,
    ok: false,
    headers: { get: () => null, getSetCookie: () => [] },
    text: async () => "error",
  });
  await assert.rejects(
    createLogin("undergraduate")(broken.ctx, { requiredRef: "library-session" }),
    (err) => err.code === "source_response_invalid",
  );
  assert.equal(broken.events.filter(([kind]) => kind === "open").length, 0);
  assert.deepEqual(JSON.parse(broken.records.get("library")), oldLibrary);
});

test("school-bound login defaults to the correct academic service and rejects cross-school or invalid inputs before I/O", async () => {
  for (const role of ["undergraduate", "postgraduate"]) {
    const h = webviewHarness({ system: role === "postgraduate" ? "yjspt" : "ehall" });
    const bound = createLogin(role);
    await assert.rejects(
      async () => bound(h.ctx, { role: role === "undergraduate" ? "postgraduate" : "undergraduate" }),
      /school_role_mismatch/,
    );
    assert.deepEqual(h.events, []);
    await assert.rejects(async () => bound(h.ctx, { system: "constructor" }), /system_invalid/);
    assert.deepEqual(h.events, []);
    if (role === "undergraduate") {
      await assert.rejects(async () => bound(h.ctx, { system: "yjspt" }), /school_system_mismatch/);
      assert.deepEqual(h.events, []);
    }
    const withoutBrowser = { ...h.ctx, browser: undefined };
    await assert.rejects(async () => bound(withoutBrowser, { system: "card" }), /browser_required/);
    assert.deepEqual(h.events, []);
    await bound(h.ctx);
    assert.equal(JSON.parse(h.records.get("ids")).data.role, role);
    assert.ok(h.records.has(role === "postgraduate" ? "yjspt" : "ehall"));
  }
  const classroom = webviewHarness({ system: "ehall" });
  await createLogin("postgraduate")(classroom.ctx, { system: "ehall" });
  assert.equal(JSON.parse(classroom.records.get("ids")).data.role, "postgraduate");
  assert.ok(classroom.records.has("ehall"));
});
