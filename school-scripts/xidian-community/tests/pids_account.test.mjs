import assert from "node:assert/strict";
import test from "node:test";
import { pidsBindingFor } from "../src/pids.js";
import { accountSession, acquirePidsSession, verifyPidsSession } from "../src/pids_account.js";

const SYNTHETIC_TX_ID = "abcdef0123456789abcdef0123456789";
const SYNTHETIC_REDEEM = "k".repeat(43);
const syntheticJwt = "a.b.c";

function createAccountHarness({ withIds = true, subject = "1111111111", cachedSubject = "1111111111" } = {}) {
  const now = 1800000000000;
  const records = new Map();
  const calls = [];
  const proofCalls = [];

  if (withIds) {
    records.set(
      "xidian.auth/ids",
      JSON.stringify({
        version: 1,
        service: "ids",
        data: cachedSubject ? { verifiedSubject: cachedSubject } : {},
        cookies: [
          {
            name: "CASTGC",
            value: "SYNTHETIC_TGT",
            domain: "ids.xidian.edu.cn",
            hostOnly: true,
            path: "/",
            isSecure: true,
          },
        ],
      }),
    );
    records.set(
      "xidian.auth/ehall",
      JSON.stringify({
        version: 1,
        service: "ehall",
        data: {},
        cookies: [
          {
            name: "MOD_AMP_AUTH",
            value: "SYNTHETIC_EHALL",
            domain: "ehall.xidian.edu.cn",
            hostOnly: true,
            path: "/",
            isSecure: true,
          },
        ],
      }),
    );
  }

  const ctx = {
    now: () => now,
    credentials: {
      get: async (k, o) =>
        records.has(`${o.namespace}/${k}`) ? { value: records.get(`${o.namespace}/${k}`) } : null,
      set: async (k, v, o) => records.set(`${o.namespace}/${k}`, v),
      delete: async (k, o) => records.delete(`${o.namespace}/${k}`),
      flush: async () => {},
    },
    signing: {
      publicKey: async () => ({ kty: "EC", crv: "P-256", x: "x".repeat(43), y: "y".repeat(43) }),
      sign: async () => "s".repeat(86),
    },
    tlsNotary: {
      proveProxy: async (request) => {
        proofCalls.push(request);
        return { closeCode: 1000, closeReason: "verified", httpStatus: 200 };
      },
    },
    fetch: async (url, init = {}) => {
      calls.push({ url, init });
      if (url.startsWith("https://ids.xidian.edu.cn/")) {
        const data = { code: 0, datas: { userid: subject } };
        return {
          url,
          ok: true,
          status: 200,
          headers: { get: () => null, getSetCookie: () => [] },
          json: async () => data,
          text: async () => JSON.stringify(data),
        };
      }
      if (url === "https://ehall.xidian.edu.cn/jsonp/userInfo.json") {
        const data = { hasLogin: true, userId: subject };
        return {
          url,
          ok: true,
          status: 200,
          headers: { get: () => null, getSetCookie: () => [] },
          json: async () => data,
          text: async () => JSON.stringify(data),
        };
      }
      if (url === "https://pids.xidian.one/v1/transactions") {
        const data = { id: SYNTHETIC_TX_ID, redeem: SYNTHETIC_REDEEM, expires: now / 1000 + 300 };
        return {
          url,
          ok: true,
          status: 201,
          headers: { get: () => null, getSetCookie: () => [] },
          json: async () => data,
          text: async () => JSON.stringify(data),
        };
      }
      if (url === "https://pids.xidian.one/v1/ticket") {
        const data = { ticket: syntheticJwt, expires_at: now / 1000 + 90 * 86400 };
        return {
          url,
          ok: true,
          status: 200,
          headers: { get: () => null, getSetCookie: () => [] },
          json: async () => data,
          text: async () => JSON.stringify(data),
        };
      }
      throw new Error(`unexpected_url:${url}`);
    },
  };

  return { ctx, records, calls, proofCalls, now };
}

test("pIDS status reports signedOut when IDS or ticket is absent and never runs TLSNotary", async () => {
  const noIds = createAccountHarness({ withIds: false });
  assert.deepEqual(await verifyPidsSession(noIds.ctx), { status: "signedOut" });
  assert.equal(noIds.proofCalls.length, 0);
  assert.equal(noIds.calls.length, 0);

  const absent = createAccountHarness({ withIds: true });
  assert.deepEqual(await accountSession(absent.ctx, { account: "pids", operation: "status" }), {
    status: "signedOut",
  });
  assert.equal(absent.proofCalls.length, 0);
  assert.equal(absent.calls.length, 0);
});

test("pIDS status validates cached ticket locally and detects expiry or subject change", async () => {
  const h = createAccountHarness();
  h.records.set(
    "xidian.pids/ticket",
    JSON.stringify({
      version: 1,
      binding: pidsBindingFor("1111111111"),
      ticket: syntheticJwt,
      expiresAt: h.now + 10 * 86400 * 1000,
    }),
  );
  const valid = await verifyPidsSession(h.ctx);
  assert.equal(valid.status, "authenticated");
  assert.equal(valid.accountId, "1111111111");
  assert.equal(h.proofCalls.length, 0);
  assert.equal(h.calls.length, 0);

  // Expiring within safety margin reports expired.
  h.records.set(
    "xidian.pids/ticket",
    JSON.stringify({
      version: 1,
      binding: pidsBindingFor("1111111111"),
      ticket: syntheticJwt,
      expiresAt: h.now + 60 * 1000,
    }),
  );
  assert.equal((await verifyPidsSession(h.ctx)).status, "expired");
  assert.equal(h.proofCalls.length, 0);

  // Ticket bound to a different student ID reports expired.
  h.records.set(
    "xidian.pids/ticket",
    JSON.stringify({
      version: 1,
      binding: pidsBindingFor("2222222222"),
      ticket: syntheticJwt,
      expiresAt: h.now + 10 * 86400 * 1000,
    }),
  );
  assert.equal((await verifyPidsSession(h.ctx)).status, "expired");
  assert.equal(h.proofCalls.length, 0);
});

test("pIDS explicit login runs TLSNotary proof, persists ticket, and verifies cleanly", async () => {
  const h = createAccountHarness();
  const loggedIn = await acquirePidsSession(h.ctx);
  assert.equal(loggedIn.status, "authenticated");
  assert.equal(loggedIn.accountId, "1111111111");
  assert.equal(h.proofCalls.length, 1);
  assert.ok(h.records.has("xidian.pids/ticket"));

  const statusAfter = await accountSession(h.ctx, { account: "pids", operation: "status" });
  assert.equal(statusAfter.status, "authenticated");
  assert.equal(statusAfter.accountId, "1111111111");
  assert.equal(h.proofCalls.length, 1);
});

test("accountSession rejects unknown account or unsupported operation", async () => {
  const h = createAccountHarness();
  await assert.rejects(accountSession(h.ctx, { account: "school", operation: "status" }), {
    code: "input_invalid_request",
  });
  await assert.rejects(accountSession(h.ctx, { account: "pids", operation: "logout" }), {
    code: "input_invalid_request",
  });
});
