// Synthetic source sessions; no real accounts, tickets or device cookies.
import assert from "node:assert/strict";
import test from "node:test";
import { exchangeChaoxing, verifyChaoxing } from "../../xidian-chaoxing/src/account_derivation.js";
import { createAccountDerivationHandlers, verifyIds } from "../src/account_derivation.js";
import { harness as httpHarness } from "./fixtures/http_login.fixture.mjs";

const IDS = "https://ids.xidian.edu.cn";
const now = Date.UTC(2026, 10, 12);
function response(url, value, status = 200, headers = {}) {
  return {
    url,
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name) => headers[name] ?? null, getSetCookie: () => headers.cookies ?? [] },
    text: async () => (typeof value === "string" ? value : JSON.stringify(value)),
  };
}
function harness(fetch) {
  const writes = [];
  const records = new Map([
    [
      "xidian.auth/ids",
      {
        version: 1,
        service: "ids",
        data: { studentId: "untrusted-saved-name" },
        cookies: [
          {
            name: "CASTGC",
            value: "EXAMPLE_SYNTHETIC_ROOT",
            domain: "ids.xidian.edu.cn",
            hostOnly: true,
            path: "/",
            isSecure: true,
          },
        ],
      },
    ],
  ]);
  const ctx = {
    now: () => now,
    fetch,
    credentials: {
      delete: async (key, { namespace }) => records.delete(`${namespace}/${key}`),
      get: async (key, { namespace }) => {
        assert.notEqual(namespace, "xidian.primary", "silent derivation cannot access saved passwords");
        const value = records.get(`${namespace}/${key}`);
        return value ? { value: JSON.stringify(value) } : null;
      },
      set: async (key, value, { namespace }) => {
        writes.push(`${namespace}/${key}`);
        records.set(`${namespace}/${key}`, JSON.parse(value));
      },
    },
    get browser() {
      throw new Error("silent browser forbidden");
    },
    get accounts() {
      throw new Error("silent password forbidden");
    },
  };
  return { ctx, records, writes };
}

test("IDS verifies the server principal instead of saved metadata", async () => {
  const h = harness(async (url, init) => {
    assert.equal(url, `${IDS}/personalInfo/accountSecurity/accountSetting`);
    assert.equal(init.method, "POST");
    assert.equal(init.body, "");
    return response(url, { code: 0, datas: { userid: "SOURCE_PRINCIPAL" } });
  });
  assert.equal((await verifyIds(h.ctx)).accountId, "SOURCE_PRINCIPAL");
});

test("a changed or unbound IDS subject revokes legacy jars before storing the new binding", async () => {
  for (const previous of [undefined, "SOURCE_A"]) {
    const h = harness(async (url) => response(url, { code: 0, datas: { userid: "SOURCE_B" } }));
    h.records.get("xidian.auth/ids").data.verifiedSubject = previous;
    for (const key of ["ehall", "yjspt", "card", "library", "energy"])
      h.records.set(`xidian.auth/${key}`, { old: true });
    await verifyIds(h.ctx);
    assert.equal(h.records.get("xidian.auth/ids").data.verifiedSubject, "SOURCE_B");
    assert.equal(h.records.get("xidian.auth/ids").data.studentId, undefined);
    for (const key of ["ehall", "yjspt", "card", "library", "energy"])
      assert.equal(h.records.has(`xidian.auth/${key}`), false);
    h.records.set("xidian.auth/ehall", { sameSubject: true });
    await verifyIds(h.ctx);
    assert.deepEqual(h.records.get("xidian.auth/ehall"), { sameSubject: true });
  }
});

test("failed legacy cleanup cannot mark the new IDS subject as bound", async () => {
  const h = harness(async (url) => response(url, { code: 0, datas: { userid: "SOURCE_B" } }));
  h.records.get("xidian.auth/ids").data.verifiedSubject = "SOURCE_A";
  h.ctx.credentials.delete = async () => {
    throw new Error("synthetic_storage_failure");
  };
  await assert.rejects(verifyIds(h.ctx), /synthetic_storage_failure/);
  assert.equal(h.records.get("xidian.auth/ids").data.verifiedSubject, "SOURCE_A");
});

test("IDS missing credentials and explicit login form are distinct from unknown JSON", async () => {
  const h = harness(async (url) => response(url, "maintenance"));
  await assert.rejects(() => verifyIds(h.ctx), /source_response_invalid/);
  h.ctx.fetch = async () => response(`${IDS}/authserver/login`, '<form id="pwdFromId"></form>');
  assert.equal((await verifyIds(h.ctx)).status, "expired");
  h.records.clear();
  assert.equal((await verifyIds(h.ctx)).status, "signedOut");
});

test("IDS status skips HTTP without usable local cookies and probes a CAS-only session", async () => {
  let requests = 0;
  const h = harness(async (url) => {
    requests++;
    return response(url, { code: 0, datas: { userid: "SOURCE_PRINCIPAL" } });
  });
  const saved = h.records.get("xidian.auth/ids");
  const [cookie] = saved.cookies;
  for (const change of [
    { expiresDate: now },
    { path: "/other" },
    { domain: "ehall.xidian.edu.cn" },
    { value: "" },
  ]) {
    saved.cookies = [{ ...cookie, ...change }];
    assert.equal((await verifyIds(h.ctx)).status, "expired");
  }
  saved.cookies = [];
  assert.equal((await verifyIds(h.ctx)).status, "signedOut");
  assert.equal(requests, 0);
  saved.cookies = [{ ...cookie, path: "/authserver" }];
  assert.equal((await verifyIds(h.ctx)).status, "authenticated");
  assert.equal(requests, 1);
});

function exchangeHarness({ rejected = false, forbidden = false, challenge = false } = {}) {
  const seen = [];
  const h = harness(async (url, init) => {
    seen.push(url);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "manual");
    if (url.startsWith(`${IDS}/authserver/login`)) {
      assert.equal(init.headers.Cookie, "CASTGC=EXAMPLE_SYNTHETIC_ROOT");
      if (challenge) return response(url, '<form id="pwdFromId"></form>');
      return response(url, "", 302, {
        location: forbidden
          ? "https://unapproved.invalid/"
          : "https://learning.xidian.edu.cn/cassso/xidian?ticket=EXAMPLE_SYNTHETIC_ST",
        cookies: ["CASTGC=EXAMPLE_SYNTHETIC_ROTATED; Path=/; Secure; HttpOnly"],
      });
    }
    assert.ok(!String(init.headers.Cookie).includes("EXAMPLE_SYNTHETIC_ROOT"));
    assert.ok(!String(init.headers.Cookie).includes("EXAMPLE_SYNTHETIC_ROTATED"));
    if (url.startsWith("https://learning.xidian.edu.cn/"))
      return response(url, "", 302, { location: "https://passport2.chaoxing.com/synthetic/callback" });
    if (url.startsWith("https://passport2.chaoxing.com/"))
      return response(url, "ok", 200, {
        cookies: ["CX=EXAMPLE_SYNTHETIC_CHILD; Domain=.chaoxing.com; Path=/; Secure"],
      });
    assert.equal(url, "https://learn.chaoxing.com/apis/user/getUserImToken");
    assert.equal(init.headers.Cookie, "CX=EXAMPLE_SYNTHETIC_CHILD");
    return response(url, {
      msg: rejected
        ? { puid: 0, uid: 0 }
        : { puid: "123", uid: "456", fid: "789", hxToken: "EXAMPLE_SYNTHETIC_IM" },
    });
  });
  return { ...h, seen };
}

test("CAS exchange verifies a different target subject and keeps root cookies separate", async () => {
  const h = exchangeHarness();
  assert.equal((await exchangeChaoxing(h.ctx)).accountId, "123");
  assert.equal(h.seen.length, 4);
  assert.equal(h.records.get("xidian.auth/ids").cookies[0].value, "EXAMPLE_SYNTHETIC_ROTATED");
  assert.ok(
    h.records.get("xidian.services/chaoxing").cookies.every((cookie) => cookie.domain === "chaoxing.com"),
  );
  assert.deepEqual(h.writes, ["xidian.auth/ids", "xidian.services/chaoxing"]);
  assert.equal((await verifyChaoxing(h.ctx)).accountId, "123");
});

test("failed child proof preserves root rotation without publishing a child", async () => {
  const h = exchangeHarness({ rejected: true });
  await assert.rejects(() => exchangeChaoxing(h.ctx), /authentication_required/);
  assert.equal(h.records.get("xidian.auth/ids").cookies[0].value, "EXAMPLE_SYNTHETIC_ROTATED");
  assert.equal(h.records.has("xidian.services/chaoxing"), false);
});

test("exchange stops at an unapproved origin or root challenge without input", async () => {
  const bad = exchangeHarness({ forbidden: true });
  await assert.rejects(() => exchangeChaoxing(bad.ctx), /network_denied/);
  assert.equal(bad.seen.length, 1);
  const challenge = exchangeHarness({ challenge: true });
  await assert.rejects(() => exchangeChaoxing(challenge.ctx), /authentication_required/);
  assert.equal(challenge.seen.length, 1);
  challenge.records.clear();
  await assert.rejects(() => exchangeChaoxing(challenge.ctx), /authentication_required/);
  assert.equal(challenge.seen.length, 1);
});

for (const role of ["undergraduate", "postgraduate"]) {
  test(`${role} registered IDS acquisition signs in from a clean HTTP session`, async () => {
    const h = httpHarness({ needCaptcha: false });
    const attempt = {
      attemptId: "TEST",
      username: "EXAMPLE_SYNTHETIC_ACCOUNT",
      password: "EXAMPLE_SYNTHETIC_PASSWORD",
    };
    const children = ["ehall", "yjspt", "card", "library", "energy"];
    const old = {
      version: 1,
      service: "ids",
      data: { verifiedSubject: "OLD" },
      cookies: [{ name: "CASTGC", value: "STALE", path: "/", domain: "ids.xidian.edu.cn", hostOnly: true }],
    };
    h.records.set("ids", JSON.stringify(old));
    for (const key of children) h.records.set(key, "OLD");
    const completions = [];
    h.ctx.accounts = {
      password: async () => attempt,
      completePassword: async (_, result) => completions.push(result.outcome),
    };
    const result = await createAccountDerivationHandlers(role).acquireIds(h.ctx);
    assert.equal(result.accountId, "EXAMPLE_SYNTHETIC_SUBJECT");
    assert.equal(h.events.find(([kind]) => kind === "request")[2].headers.Cookie, undefined);
    for (const key of children) assert.equal(h.records.has(key), false);
    assert.deepEqual(completions, ["authenticated"]);
    assert.equal(attempt.password, "");
    const probes = () =>
      h.events.filter(
        ([kind, url]) => kind === "request" && url.endsWith("/personalInfo/accountSecurity/accountSetting"),
      );
    assert.equal(probes().length, 1);
    assert.equal((await verifyIds(h.ctx)).accountId, result.accountId);
    assert.equal(probes().length, 2);
  });
}
test("account login solves a required slider over HTTP before the password POST", async () => {
  const h = httpHarness();
  h.ctx.accounts = {
    password: async () => ({
      attemptId: "TEST",
      username: "EXAMPLE_SYNTHETIC_ACCOUNT",
      password: "EXAMPLE_SYNTHETIC_PASSWORD",
    }),
    completePassword: async (_, { outcome }) => assert.equal(outcome, "authenticated"),
  };
  let opens = 0;
  h.ctx.browser = {
    setCookies: async () => {},
    open: async () => {
      opens++;
      throw new Error("local slider solve must not open the official page");
    },
  };
  const result = await createAccountDerivationHandlers("undergraduate").acquireIds(h.ctx);
  assert.equal(result.accountId, "EXAMPLE_SYNTHETIC_SUBJECT");
  assert.equal(opens, 0);
  assert.ok(h.casts() > 0, "the local protocol fetched a puzzle");
  const verifies = h.events.filter(
    ([kind, url]) => kind === "request" && String(url).includes("verifySliderCaptcha"),
  );
  assert.equal(verifies.length, 1);
  assert.ok(
    h.events.some(([kind, , init]) => kind === "request" && init.method === "POST"),
    "the HTTP password POST follows the accepted slider",
  );
  assert.equal(h.records.has("ids"), true);
});
test("a lost HTTP submit reply cannot dispatch another password in the official page", async () => {
  const h = httpHarness({ needCaptcha: false });
  let sends = 0;
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/authserver/login") && init.method === "POST") {
      sends++;
      throw Object.assign(new Error("lost reply"), { code: "request_timeout" });
    }
    return h.fetch(url, init);
  };
  const outcomes = [];
  h.ctx.accounts = {
    password: async () => ({
      attemptId: "TEST",
      username: "EXAMPLE_SYNTHETIC_ACCOUNT",
      password: "EXAMPLE_SYNTHETIC_PASSWORD",
    }),
    completePassword: async (_, { outcome }) => outcomes.push(outcome),
  };
  let interactions = 0;
  h.ctx.browser = {
    open: async () => {},
    setCookies: async () => {},
    interact: async () => {
      interactions++;
      return { status: "closed" };
    },
  };
  await assert.rejects(createAccountDerivationHandlers("undergraduate").acquireIds(h.ctx), /input_cancelled/);
  assert.equal(interactions, 1);
  assert.equal(sends, 1);
  assert.deepEqual(outcomes, ["unknown"]);
  assert.equal(h.records.has("ids"), false);
});

for (const [choice, expectedRequests] of [
  ["web", 0],
  ["password", 1],
]) {
  test(`${choice}: explicit web or a failed HTTP request opens one manual IDS page`, async () => {
    const h = httpHarness();
    const outcomes = [];
    h.ctx.accounts = {
      password: async () => {
        if (choice === "web") throw Object.assign(new Error(), { code: "account_interactive_fallback" });
        return {
          attemptId: "TEST",
          username: "EXAMPLE_SYNTHETIC_ACCOUNT",
          password: "EXAMPLE_SYNTHETIC_PASSWORD",
        };
      },
      completePassword: async (_, { outcome }) => outcomes.push(outcome),
    };
    let requests = 0;
    let opens = 0;
    h.ctx.fetch = async () => {
      requests++;
      throw Object.assign(new Error(), { code: "request_timeout" });
    };
    h.ctx.browser = {
      open: async (url) => {
        assert.equal(url, IDS + "/authserver/login");
        opens++;
      },
      evaluate: async (fn, ...args) => {
        if (typeof fn === "string") return { status: "solved" };
        if (fn.name === "submitSavedPassword") return args[2] === true ? "ready" : "submitted";
        return null;
      },
      interact: async () => ({ status: "closed" }),
    };
    await assert.rejects(
      createAccountDerivationHandlers("undergraduate").acquireIds(h.ctx),
      /input_cancelled/,
    );
    assert.equal(opens, 1);
    assert.equal(requests, expectedRequests);
    assert.deepEqual(outcomes, choice === "web" ? [] : ["unknown"]);
  });
}

for (const [message, outcome] of [
  ["用户名或密码有误", "credentialsRejected"],
  ["账号不存在", "credentialsRejected"],
  ["账号已被锁定", "accountDisabled"],
]) {
  test(`IDS “${message}” ends the HTTP attempt without creating a browser`, async () => {
    const h = httpHarness({ needCaptcha: false });
    let posts = 0;
    const outcomes = [];
    h.ctx.accounts = {
      password: async () => ({
        attemptId: "TEST",
        username: "EXAMPLE_SYNTHETIC_ACCOUNT",
        password: "EXAMPLE_SYNTHETIC_PASSWORD",
      }),
      completePassword: async (_, result) => outcomes.push(result.outcome),
    };
    h.ctx.fetch = async (url, init) => {
      if (url === IDS + "/authserver/login" && init.method === "POST") {
        posts++;
        return response(url, `<div id='errorMsg'><b>${message}</b></div>`);
      }
      return h.fetch(url, init);
    };
    await assert.rejects(createAccountDerivationHandlers("undergraduate").acquireIds(h.ctx), {
      authOutcome: outcome,
    });
    assert.equal(posts, 1);
    assert.deepEqual(outcomes, [outcome]);
    assert.equal(h.records.has("ids"), false);
  });
}
