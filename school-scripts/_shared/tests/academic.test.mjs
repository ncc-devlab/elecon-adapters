import assert from "node:assert/strict";
import test from "node:test";
import { createMockContext } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import { createAcademicPortal } from "../academic.js";

const origin = "https://study.example.invalid";
const sso = "https://login.example.invalid";
const entry = origin + "/home";
const address = "demo.auth/academic";
const sample = {
  name: "example", value: "demo", domain: "study.example.invalid", path: "/",
  hostOnly: true, isSecure: true, isHttpOnly: true,
};
const credentials = { [address]: { cookies: [sample] } };
const options = {
  id: "academic", namespace: "demo.auth", name: "示例教务", entry, loginOrigins: [sso],
  async verify(client) {
    const data = await client.json("/me");
    return data.active;
  },
  read: {
    "term.list": (client, { url = "/terms" }) => client.json(url),
  },
};
const { account, capabilities } = createAcademicPortal(options);
const [credential] = account.credentials;
const validateAccount = validatorFor("account.session");
const status = ctx => account.dispatchSession(ctx, { operation: "status" });
const login = ctx => account.dispatchSession(ctx, { operation: "login" });
const query = (ctx, url) => capabilities["term.list"].run(ctx, { url });
const required = { code: "authentication_required", accountId: "academic" };

function context(opts = {}) {
  return createMockContext({
    now: Date.UTC(2026, 8, 7), allowedCredentials: [address], allowedOrigins: [origin, sso], ...opts,
  });
}

const snapshot = {
  trigger: "manual", url: entry,
  cookies: [
    { url: sso, cookies: [{ name: "other", value: "example", path: "/" }] },
    { url: entry, cookies: [sample, { ...sample, name: "parent", domain: ".example.invalid" }] },
  ],
};

test("academic: only manual same-service confirmation plus private data commits a login", async () => {
  const ctx = context({
    browser: {
      async interact({ url, origins, cookieUrls, onCheck }) {
        assert.equal(url, entry);
        assert.deepEqual(origins, [origin, sso]);
        assert.deepEqual(cookieUrls, [entry]);
        for (const patch of [{ trigger: "navigation" }, { url: sso }, { cookies: [] }]) {
          assert.equal((await onCheck({ ...snapshot, ...patch })).done, false);
        }
        assert.equal(ctx.fetchCalls.length, 0);
        assert.equal((await onCheck(snapshot)).done, false);
        assert.equal(await credential.entry(ctx), null);
        assert.deepEqual(await onCheck(snapshot), { done: true });
        assert.equal(await credential.entry(ctx), null);
        return { status: "completed" };
      },
    },
    fetch(url, init) {
      assert.equal(url, origin + "/me");
      assert.equal(init.headers.Cookie, "example=demo");
      assert.equal(init.redirect, "manual");
      if (ctx.fetchCalls.length === 1) return { status: 401 };
      return { json: { active: true }, headers: { "set-cookie": "example=updated; Path=/; Secure" } };
    },
  });
  const state = await login(ctx);
  assert.ok(validateAccount(state));
  assert.deepEqual(state, { status: "authenticated", checkedAt: "2026-09-07T00:00:00.000Z" });
  const record = await credential.entry(ctx);
  assert.equal(record.type, "cookie");
  assert.deepEqual(record.scope, [origin + "/"]);
  assert.deepEqual(JSON.parse(record.value).cookies.map(c => [c.name, c.value]), [["example", "updated"]]);
  assert.deepEqual(ctx.logs, []);
  assert.deepEqual(await account.dispatchSession(ctx, { operation: "logout" }), { status: "signedOut" });
  assert.equal(await credential.entry(ctx), null);
});

test("academic: interrupted or unverified interaction cannot overwrite saved login", async () => {
  for (const [outcome, code] of [
    ["closed", "input_cancelled"], ["timedOut", "authentication_timeout"],
    ["completed", "authentication_required"],
  ]) {
    const ctx = context({
      credentials,
      browser: {
        async interact({ onCheck }) {
          if (outcome !== "completed") await onCheck(snapshot);
          return { status: outcome, cookies: snapshot.cookies, value: true };
        },
      },
      routes: { [origin + "/me"]: { json: { active: true }, headers: { "set-cookie": "new=demo; Path=/" } } },
    });
    await assert.rejects(login(ctx), { code });
    assert.deepEqual(await credential.getJSON(ctx), credentials[address]);
  }
});

test("academic: status distinguishes signed out, expired and verified without UI", async () => {
  const empty = context();
  assert.deepEqual(await status(empty), { status: "signedOut" });
  await assert.rejects(query(empty), required);
  assert.equal(empty.fetchCalls.length, 0);
  const expired = context({ credentials: { [address]: { cookies: [{ ...sample, expiresDate: 1 }] } } });
  assert.deepEqual(await status(expired), { status: "expired" });
  assert.equal(expired.fetchCalls.length, 0);
  for (const response of [
    { status: 401 }, { status: 302, headers: { location: sso + "/start" } },
    { status: 307, headers: { location: "/login" } },
    { body: '<form><input type="password"></form>' },
  ]) {
    const ctx = context({ credentials, fetch: () => response });
    assert.deepEqual(await status(ctx), { status: "expired" });
    await assert.rejects(query(ctx), required);
    assert.equal(ctx.fetchCalls.length, 2);
  }
  const ok = context({ credentials, fetch: () => ({ json: { active: "example-user" } }) });
  assert.equal((await status(ok)).accountId, "example-user");
});

test("academic: never send service requests to an identity provider or a different origin", async () => {
  const ctx = context({ credentials });
  for (const url of [sso, "//other.example.invalid/", "http://study.example.invalid/", "https://u@study.example.invalid/"]) {
    await assert.rejects(query(ctx, url), { code: "network_denied" });
  }
  assert.equal(ctx.fetchCalls.length, 0);
  for (const config of [
    { cookieUrls: [sso] }, { entry: "http://study.example.invalid" },
    { loginOrigins: ["http://login.example.invalid"] }, { cookieUrls: [entry, entry] },
  ]) assert.throws(() => createAcademicPortal({ ...options, ...config }), TypeError);
});

test("academic: failed reads preserve cookies, errors and cancellations", async () => {
  for (const [spec, expected] of [
    [{ status: 302, headers: { location: "https://other.example.invalid/" } }, { code: "network_denied" }],
    [{ status: 302, headers: { location: "/changed" } }, { code: "source_response_invalid" }],
    [{ status: 403 }, { code: "script_business_error" }],
    [{ status: 429, headers: { "retry-after": "60" } }, { code: "source_unavailable", retryAfterSeconds: 60 }],
    [{ status: 503 }, { code: "source_unavailable" }],
    [{ body: "<title>系统维护中</title>" }, { code: "source_unavailable" }],
    [{ body: "<html>changed</html>" }, { code: "source_response_invalid" }],
    [{ json: { active: false } }, { code: "source_response_invalid" }],
  ]) {
    const ctx = context({
      credentials,
      fetch: () => ({ ...spec, headers: { ...spec.headers, "set-cookie": "example=changed; Path=/" } }),
    });
    await assert.rejects(status(ctx), expected);
    assert.deepEqual(await credential.getJSON(ctx), credentials[address]);
    assert.equal(ctx.fetchCalls.length, 1);
  }
  for (const error of [
    Object.assign(new Error(), { category: "host", ...required }),
    Object.assign(new Error(), { name: "AbortError" }),
  ]) {
    const ctx = context({ credentials, fetch() { throw error; } });
    await assert.rejects(status(ctx), err => err === error);
    await assert.rejects(query(ctx), err => err === error);
  }
});

test("academic: unknown browser cookie path stays confined to the captured URL", async () => {
  const ctx = context({
    browser: {
      async interact({ onCheck }) {
        const cookie = { name: "example", value: "demo" };
        const reply = await onCheck({ ...snapshot, cookies: [{ url: entry, cookies: [cookie] }] });
        assert.equal(reply.done, false);
        return { status: "closed" };
      },
    },
    fetch(_url, init) {
      assert.equal(init.headers.Cookie, undefined);
      return { status: 401 };
    },
  });
  await assert.rejects(login(ctx), { code: "input_cancelled" });
  assert.equal(await credential.entry(ctx), null);
});
