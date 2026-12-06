import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT_URL } from "../src/account.js";
import { chaoxingImClient, exchangeIm, verifyIm } from "../src/im_session.js";

function fixture() {
  const web = {
    version: 1,
    serviceId: "chaoxing",
    accountId: "123",
    accountLabel: "Synthetic",
    cookies: [
      { name: "SESSION", value: "SYNTHETIC_WEB", domain: "learn.chaoxing.com", path: "/", secure: true },
    ],
  };
  const records = new Map([
    ["chaoxing", JSON.stringify(web)],
    ["ids", "SYNTHETIC_ROOT"],
  ]);
  const calls = [];
  let response = { ok: true, status: 200, json: async () => ({ data: [] }) };
  let token = "SYNTHETIC_TOKEN";
  const ctx = {
    now: () => 1800000000000,
    credentials: {
      get: async (key) => (records.has(key) ? { value: records.get(key) } : null),
      set: async (key, value) => records.set(key, value),
      delete: async (key) => records.delete(key),
    },
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url === ACCOUNT_URL)
        return {
          ok: true,
          status: 200,
          headers: { getSetCookie: () => [] },
          text: async () => JSON.stringify({ msg: { puid: "123", uid: "234", fid: "345", hxToken: token } }),
        };
      assert.equal(url, "https://a1-vip6.easemob.com/cx-dev/cxstudy/users/234/contacts/users");
      assert.deepEqual(options.headers, { Authorization: `Bearer ${token}` });
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "manual");
      if (response instanceof Error) throw response;
      return response;
    },
    browser: { open: async () => assert.fail("must not open browser") },
    websocket: { open: async () => assert.fail("must not open socket or ACK messages") },
  };
  return { ctx, records, calls, answer: (value) => (response = value), token: (value) => (token = value) };
}

test("IM issuance requires target proof and saves a distinct session with its own subject", async () => {
  const h = fixture();
  assert.deepEqual(await verifyIm(h.ctx), { status: "signedOut" });
  assert.equal(h.calls.length, 0);
  const result = await exchangeIm(h.ctx);
  assert.equal(result.accountId, "234");
  assert.equal(result.status, "authenticated");
  assert.equal(JSON.parse(h.records.get("chaoxing")).accountId, "123");
  assert.equal(JSON.parse(h.records.get("chaoxing-im")).token, "SYNTHETIC_TOKEN");
  assert.equal(h.records.get("ids"), "SYNTHETIC_ROOT");
  h.calls.length = 0;
  assert.equal((await verifyIm(h.ctx)).accountId, "234");
  assert.equal(h.calls.length, 1);
  const client = await chaoxingImClient(h.ctx);
  assert.equal(client.account.tid, "234");
  assert.equal(h.calls.length, 1, "business reads prepared IM token without reissuing it");
});

test("rejected IM token expires only IM and never damages Web/IDS", async () => {
  const h = fixture();
  await exchangeIm(h.ctx);
  const web = h.records.get("chaoxing"),
    root = h.records.get("ids");
  h.answer({ ok: false, status: 401 });
  assert.deepEqual(await verifyIm(h.ctx), { status: "expired" });
  assert.equal(h.records.get("chaoxing"), web);
  assert.equal(h.records.get("ids"), root);
  await assert.rejects(exchangeIm(h.ctx), { code: "authentication_required" });
  h.answer({ ok: false, status: 403 });
  await assert.rejects(verifyIm(h.ctx), { code: "source_response_invalid" });
  assert.equal(h.records.get("chaoxing"), web);
});

test("unknown target or cancelled verification never publishes a new IM ticket", async () => {
  for (const response of [
    new Error("invocation_cancelled"),
    { ok: true, status: 200, json: async () => ({ error: "unknown" }) },
    { ok: false, status: 500 },
  ]) {
    const h = fixture();
    h.answer(response);
    await assert.rejects(exchangeIm(h.ctx));
    assert.equal(h.records.has("chaoxing-im"), false);
    assert.equal(h.records.has("chaoxing"), true);
  }
});

test("same Web subject can rotate IM token, changed Web subject cannot consume old IM", async () => {
  const h = fixture();
  await exchangeIm(h.ctx);
  h.token("SYNTHETIC_ROTATED");
  await exchangeIm(h.ctx);
  assert.equal(JSON.parse(h.records.get("chaoxing-im")).token, "SYNTHETIC_ROTATED");
  const web = JSON.parse(h.records.get("chaoxing"));
  h.records.set("chaoxing", JSON.stringify({ ...web, accountId: "999" }));
  h.calls.length = 0;
  await assert.rejects(verifyIm(h.ctx), { code: "authentication_required" });
  assert.equal(h.calls.length, 0);
});
