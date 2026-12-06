import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT_URL } from "../src/account.js";
import { exchangeChaoxing, verifyChaoxing } from "../src/account_derivation.js";

function fixture({
  landing = "http://mobile.fanya.chaoxing.com/synthetic-display",
  callback = "/login/auth",
} = {}) {
  const old = JSON.stringify({
    version: 1,
    serviceId: "chaoxing",
    accountId: "999",
    cookies: [{ name: "OLD", value: "SYNTHETIC_OLD", domain: "chaoxing.com", path: "/", secure: true }],
  });
  const records = new Map([
    [
      "xidian.auth/ids",
      JSON.stringify({
        version: 1,
        service: "ids",
        data: {},
        cookies: [
          { name: "CASTGC", value: "SYNTHETIC_ROOT", domain: "ids.xidian.edu.cn", path: "/", secure: true },
        ],
      }),
    ],
    ["xidian.services/chaoxing", old],
  ]);
  const calls = [];
  const redirects = [
    "https://learning.xidian.edu.cn/cassso/xidian?ticket=SYNTHETIC",
    "https://learning.xidian.edu.cn/sso/logindsso",
    "https://passport2.chaoxing.com/v2/loginfanya",
    `https://learning.xidian.edu.cn${callback}`,
    landing,
  ];
  let probe = { msg: { puid: "123", uid: "234", fid: "345", hxToken: "SYNTHETIC_IM" } };
  const ctx = {
    now: () => 1800000000000,
    credentials: {
      get: async (k, o) =>
        records.has(`${o.namespace}/${k}`) ? { value: records.get(`${o.namespace}/${k}`) } : null,
      set: async (k, v, o) => records.set(`${o.namespace}/${k}`, v),
    },
    accounts: { password: async () => assert.fail("must not read passwords") },
    browser: { open: async () => assert.fail("must not open browser") },
    fetch: async (url, init) => {
      assert.ok(url.startsWith("https://"), "no HTTP presentation request");
      calls.push(url);
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "manual");
      if (url === ACCOUNT_URL) {
        assert.equal(init.headers.Cookie, "CX=SYNTHETIC_TARGET");
        if (probe instanceof Error) throw probe;
        return {
          ok: true,
          status: 200,
          url,
          headers: { getSetCookie: () => [] },
          text: async () => JSON.stringify(probe),
        };
      }
      const index = calls.length - 1;
      if (index === 0) assert.equal(init.headers.Cookie, "CASTGC=SYNTHETIC_ROOT");
      else assert.equal(init.headers.Cookie, undefined, "root and old-target cookies stay separate");
      assert.ok(index < redirects.length, "unexpected redirect request");
      return {
        ok: false,
        status: 302,
        url,
        headers: {
          get: (name) => (name === "location" ? redirects[index] : null),
          getSetCookie: () =>
            index === 0
              ? ["CASTGC=SYNTHETIC_ROTATED; Path=/; Secure"]
              : index === 3
                ? ["CX=SYNTHETIC_TARGET; Domain=chaoxing.com; Path=/; Secure"]
                : [],
        },
        text: async () => assert.fail("redirect landing HTML is not identity proof"),
      };
    },
  };
  return { ctx, records, calls, old, answer: (value) => (probe = value) };
}

test("official HTTPS callback can end at an unrequested HTTP display landing before HTTPS identity proof", async () => {
  const h = fixture();
  const result = await exchangeChaoxing(h.ctx);
  assert.equal(result.status, "authenticated");
  assert.equal(result.accountId, "123");
  assert.equal(h.calls.length, 6);
  const target = JSON.parse(h.records.get("xidian.services/chaoxing"));
  assert.equal(target.accountId, "123");
  assert.deepEqual(
    target.cookies.map((c) => c.name),
    ["CX"],
  );
  assert.equal((await verifyChaoxing(h.ctx)).accountId, "123");
});

test("redirect completion without business proof never replaces the prior target; root rotation persists", async () => {
  for (const answer of [{ msg: { puid: 0, uid: 0 } }, new Error("invocation_cancelled")]) {
    const h = fixture();
    h.answer(answer);
    await assert.rejects(exchangeChaoxing(h.ctx));
    assert.equal(h.records.get("xidian.services/chaoxing"), h.old);
    assert.ok(h.records.get("xidian.auth/ids").includes("SYNTHETIC_ROTATED"));
  }
});

test("unknown redirect destinations and a display landing from another callback remain denied", async () => {
  for (const options of [
    { landing: "http://mobile.fanya.chaoxing.com.attacker.invalid/display" },
    { landing: "https://unknown.example.invalid/display" },
    { callback: "/different-auth" },
  ]) {
    const h = fixture(options);
    await assert.rejects(exchangeChaoxing(h.ctx), { code: "network_denied" });
    assert.equal(h.calls.length, 5);
    assert.equal(h.records.get("xidian.services/chaoxing"), h.old);
  }
});
