import assert from "node:assert/strict";
import test from "node:test";
import { exchangeLibrary, libraryClient, libraryJSON, verifyLibrary } from "../src/library_session.js";

const IDS = "https://ids.xidian.edu.cn",
  CAS = "https://tyrzfw.chaoxing.com",
  LIB = "https://mfindxidian.libsp.cn";
const jwt = "synthetic.header.signature";
function fixture({ expired = false, badProof = false, denied = false, network = false } = {}) {
  const records = new Map([
      [
        "ids",
        JSON.stringify({
          version: 1,
          service: "ids",
          data: { verifiedSubject: "SYNTHETIC" },
          cookies: [
            {
              name: "CASTGC",
              value: "ROOT",
              domain: "ids.xidian.edu.cn",
              hostOnly: true,
              path: "/",
              isSecure: true,
            },
          ],
        }),
      ],
    ]),
    calls = [];
  const ctx = {
    now: () => 1800000000000,
    credentials: {
      get: async (key) => (records.has(key) ? { value: records.get(key) } : null),
      set: async (key, value) => records.set(key, value),
    },
    get browser() {
      throw new Error("exchange must not open browser");
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const u = new URL(url);
      let body = "",
        status = 200,
        location;
      if (u.origin !== IDS) assert.ok(!String(init.headers.Cookie).includes("ROOT"));
      if (u.origin === IDS) {
        assert.ok(init.headers.Cookie.includes("ROOT"));
        if (expired) body = '<form id="pwdFromId"></form>';
        else {
          status = 302;
          location = denied
            ? "https://evil.invalid/collect"
            : CAS + "/auth/xidian/cas/index?ticket=synthetic";
        }
      } else if (u.pathname === "/auth/xidian/cas/init") {
        body =
          "window.location = " +
          JSON.stringify(
            IDS + "/authserver/login?service=" + encodeURIComponent(CAS + "/auth/xidian/cas/index"),
          ) +
          ";";
      } else if (u.pathname === "/auth/xidian/cas/index")
        body =
          'data: "SYNTHETIC_DATA", time: 1234, enc: "SYNTHETIC_ENC", displayName: "Synthetic", userRole: 1,';
      else if (u.pathname === "/auth/xidian/cas/login") body = { status: true };
      else if (u.pathname === "/find/sso/login/xidian/1") {
        status = 302;
        location = LIB + "/#/home?jwt=" + jwt;
      } else if (u.pathname === "/find/homePage/getGroupCode")
        body = { data: { groupCode: "SYNTHETIC_GROUP" } };
      else if (u.pathname === "/find/loanInfo/loanList") {
        if (network) throw new Error("synthetic_network");
        assert.equal(init.headers.jwtOpacAuth, jwt);
        assert.ok(init.headers.Cookie.includes("jwt=" + jwt));
        body = badProof ? { data: null } : { success: true, data: { searchResult: [], total: 0 } };
      } else assert.fail("unexpected path " + u.pathname);
      return {
        url,
        status,
        ok: status >= 200 && status < 300,
        headers: { get: (name) => (name === "location" ? location : null), getSetCookie: () => [] },
        text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
        json: async () => body,
      };
    },
  };
  return { ctx, records, calls };
}
test("IDS exchange stages OPAC JWT and verifies target before saving; no browser or password", async () => {
  const h = fixture();
  assert.deepEqual(await verifyLibrary(h.ctx), { status: "signedOut" });
  assert.equal((await exchangeLibrary(h.ctx)).status, "authenticated");
  const saved = JSON.parse(h.records.get("library"));
  assert.equal(saved.data.idsSubject, "SYNTHETIC");
  assert.equal(saved.data.groupCode, "SYNTHETIC_GROUP");
  assert.equal((await verifyLibrary(h.ctx)).status, "authenticated");
  assert.equal(h.calls.filter((c) => c.url.includes("/auth/xidian/cas/login?")).length, 1);
});
test("expired IDS, rejected target proof, network and external redirects never save a child", async () => {
  for (const options of [{ expired: true }, { badProof: true }, { network: true }, { denied: true }]) {
    const h = fixture(options);
    await assert.rejects(exchangeLibrary(h.ctx));
    assert.equal(h.records.has("library"), false);
    assert.ok(h.calls.every((c) => !c.url.includes("evil.invalid")));
  }
});
test("child binding cannot survive root subject replacement", async () => {
  const h = fixture();
  await exchangeLibrary(h.ctx);
  const root = JSON.parse(h.records.get("ids"));
  root.data.verifiedSubject = "OTHER";
  h.records.set("ids", JSON.stringify(root));
  const before = h.calls.length;
  assert.deepEqual(await verifyLibrary(h.ctx), { status: "expired" });
  assert.equal(h.calls.length, before);
});
test("only explicit authentication rejection expires a child; errors and redirects stay failures", async () => {
  for (const status of [401, 500, 302]) {
    const h = fixture();
    await exchangeLibrary(h.ctx);
    h.ctx.fetch = async () => ({
      status,
      ok: status === 200,
      headers: { getSetCookie: () => [] },
      json: async () => ({ data: null }),
    });
    if (status === 401) assert.deepEqual(await verifyLibrary(h.ctx), { status: "expired" });
    else await assert.rejects(verifyLibrary(h.ctx), { code: "source_response_invalid" });
  }
});
test("a query with no token requests authentication rather than opening an invisible browser", async () => {
  const h = fixture();
  await assert.rejects(libraryClient(h.ctx), { code: "authentication_required" });
  assert.equal(h.calls.length, 0);
});
test("business error-shaped empty data is not successful empty loans", async () => {
  const client = {
    session: { data: { token: jwt } },
    request: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: false, errCode: 9999, data: { searchResult: [] } }),
    }),
  };
  await assert.rejects(libraryJSON(client, "/find/loanInfo/loanList", {}), {
    code: "source_response_invalid",
  });
});
