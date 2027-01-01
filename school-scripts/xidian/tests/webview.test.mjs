// Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { createLogin } from "../src/login.js";
import { IDS_ACCOUNT_URLS } from "../src/webview_login.js";
import { harness, response } from "./fixtures/webview.fixture.mjs";

test("IDS interaction restricts origins, proves staged cookies before save, then exchanges business ticket", async () => {
  const h = harness();
  const interact = h.ctx.browser.interact;
  let capturedOptions;
  h.ctx.browser.interact = async (options) => {
    capturedOptions = options;
    return interact(options);
  };
  await createLogin("undergraduate")(h.ctx);
  assert.deepEqual(capturedOptions.origins, ["https://ids.xidian.edu.cn"]);
  assert.deepEqual(capturedOptions.cookieUrls, IDS_ACCOUNT_URLS);
  assert.ok(capturedOptions.inject.includes("selectRememberMe"));
  const verifyAt = h.events.findIndex(
    ([type, url]) => type === "request" && url.endsWith("/personalInfo/accountSecurity/accountSetting"),
  );
  const saveIdsAt = h.events.findIndex(([type, key]) => type === "save" && key === "ids");
  const exchangeAt = h.events.findIndex(
    ([type, url]) => type === "request" && url.includes("/authserver/login?service="),
  );
  assert.ok(verifyAt >= 0 && verifyAt < saveIdsAt && saveIdsAt < exchangeAt);
});

test("closed, timedOut, or empty-cookie IDS interaction never saves or exchanges a session", async () => {
  for (const scenario of ["closed", "timedOut", "emptyCookies"]) {
    const h = harness(scenario === "emptyCookies" ? {} : { interactStatus: scenario });
    if (scenario === "emptyCookies") h.ctx.browser.cookies = async () => [];
    const expected =
      scenario === "closed"
        ? /input_cancelled/
        : scenario === "timedOut"
          ? /xidian_login_timeout/
          : /academic_response_invalid/;
    await assert.rejects(createLogin("undergraduate")(h.ctx), expected);
    assert.equal(h.records.size, 0);
    assert.ok(!h.events.some(([type]) => type === "request"));
  }
});

test("IDS page completion rejected by native accountSetting proof never saves or runs business", async () => {
  const h = harness({ verifyIdsOk: false });
  await assert.rejects(createLogin("undergraduate")(h.ctx), /authentication_required/);
  assert.equal(h.records.size, 0);
  assert.ok(!h.events.some(([type, url]) => type === "request" && url.includes("ehall.xidian.edu.cn")));
});

test("missing browser.interact fails before any I/O", async () => {
  const h = harness();
  delete h.ctx.browser.interact;
  await assert.rejects(createLogin("undergraduate")(h.ctx), /xidian_login_browser_required/);
  assert.equal(h.events.length, 0);
  assert.equal(h.records.size, 0);
});

for (const role of ["undergraduate", "postgraduate"]) {
  test(`${role}: default login only renders official IDS and commits verified API session`, async () => {
    const system = role === "postgraduate" ? "yjspt" : "ehall";
    const h = harness({ system, subject: "2026000001" });
    const out = await createLogin(role)(h.ctx);
    assert.equal(h.events.filter(([type]) => type === "open").length, 1);
    const saved = JSON.parse(h.records.get(system));
    assert.equal(saved.data.authFlow, "webview");
    assert.equal(saved.data.verifiedSubject, "2026000001");
    assert.equal(saved.data.studentId, "2026000001"); // synthetic
    assert.equal(saved.data.currentTerm, "2026-2027-1");
    assert.equal(saved.cookies[0].name, "MOD_AUTH_CAS");
    assert.equal(JSON.parse(h.records.get("ids")).cookies[0].value, "EXAMPLE_SYNTHETIC_ROTATED");
    assert.ok(
      h.events.findIndex(([type, key]) => type === "save" && key === "ids") <
        h.events.findIndex(([type, url]) => type === "request" && url.includes("/authserver/login?service=")),
    );
    assert.ok(!JSON.stringify(out).includes("SYNTHETIC"));
    assert.ok(!JSON.stringify(out).includes("2026000001"));
    assert.ok(!JSON.stringify(h.events.filter(([type]) => type === "log")).includes("SYNTHETIC"));
  });
}

test("YJSPT accepts a compact semester only after successful verification", async () => {
  for (const [code, xnxqdm, expected] of [["0", "20262", "2026-2027-2"], ["0", "20263"], ["1", "20262"]]) {
    const h = harness({ system: "yjspt" });
    const fetch = h.ctx.fetch;
    h.ctx.fetch = (url, init) => url.endsWith("/getUserInfo.do")
      ? response(url, { code, data: { xnxqdm } })
      : fetch(url, init);
    const login = createLogin("postgraduate")(h.ctx);
    if (expected) {
      await login;
      assert.equal(JSON.parse(h.records.get("yjspt")).data.currentTerm, expected);
    } else {
      await assert.rejects(login, { code: "source_response_invalid" });
      assert.equal(h.records.has("yjspt"), false);
    }
  }
});

test("business failure preserves verified SSO but cannot restore an unbound previous account", async () => {
  const h = harness({ badProbe: true });
  const old = JSON.stringify({
    version: 1,
    service: "ehall",
    cookies: [],
    data: { marker: "EXAMPLE_SYNTHETIC_OLD" },
  });
  h.records.set("ehall", old);
  await assert.rejects(createLogin("undergraduate")(h.ctx), /academic_response_invalid/);
  assert.equal(h.records.has("ehall"), false, "old unbound business identity must remain revoked");
  assert.ok(!h.events.some(([type, key]) => type === "save" && key === "ehall"));
  assert.equal(JSON.parse(h.records.get("ids")).cookies[0].value, "EXAMPLE_SYNTHETIC_ROTATED");
});

test("unverified IDS and cancellation never issue native requests or save cookies", async () => {
  for (const options of [{ idsReady: false }, { cancel: true }]) {
    const h = harness(options);
    await assert.rejects(createLogin("undergraduate")(h.ctx), /xidian_login_timeout|script_cancelled/);
    assert.equal(h.records.size, 0);
    assert.ok(!h.events.some(([type]) => type === "request"));
  }
});

test("service MFA or renewed password page fails without submitting credentials or replacing business", async () => {
  const h = harness();
  const baseFetch = h.ctx.fetch;
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/personalInfo/accountSecurity/accountSetting")) return baseFetch(url, init);
    assert.equal(init.method, "GET");
    return response(url, "<form id=pwdFromId>学校 MFA</form>");
  };
  await assert.rejects(createLogin("undergraduate")(h.ctx), /xidian_login_required_ehall/);
  assert.ok(h.records.has("ids"));
  assert.ok(!h.records.has("ehall"));
});

test("service redirect outside declared origins is rejected before sending cookies", async () => {
  const h = harness();
  const baseFetch = h.ctx.fetch;
  let exchangeRequests = 0;
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/personalInfo/accountSecurity/accountSetting")) return baseFetch(url, init);
    exchangeRequests++;
    return response(url, "", { status: 302, location: "https://evil.invalid/?ticket=EXAMPLE_SYNTHETIC" });
  };
  await assert.rejects(createLogin("undergraduate")(h.ctx), /xidian_redirect_origin_denied/);
  assert.equal(exchangeRequests, 1);
  assert.ok(h.records.has("ids"));
  assert.ok(!h.records.has("ehall"));
});

test("harvested browser flow keeps the actual HTTP business origin without inheriting PDA rewrites", async () => {
  const h = harness();
  h.records.set(
    "ids",
    JSON.stringify({ version: 1, service: "ids", cookies: [], data: { authFlow: "pda" } }),
  );
  const baseFetch = h.ctx.fetch;
  const seen = [];
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/personalInfo/accountSecurity/accountSetting")) return baseFetch(url, init);
    seen.push(url);
    if (url.startsWith("https://ids.xidian.edu.cn/"))
      return response(url, "", {
        status: 302,
        location: "http://ehall.xidian.edu.cn/jwapp/sys/wdkb/index.do",
      });
    assert.equal(new URL(url).origin, "http://ehall.xidian.edu.cn");
    return response(
      url,
      init.method === "POST"
        ? {
            code: "0",
            datas: { dqxnxq: { rows: [{ DM: "2026-2027-1" }] } },
          }
        : "<html>调用接口异常</html>",
      { cookies: ["MOD_AUTH_CAS=EXAMPLE_SYNTHETIC_HTTP; Path=/; HttpOnly"] },
    );
  };
  await createLogin("undergraduate")(h.ctx);
  assert.equal(seen.length, 3);
  assert.equal(JSON.parse(h.records.get("ehall")).data.origin, "http://ehall.xidian.edu.cn");
  assert.equal(JSON.parse(h.records.get("ids")).data.authFlow, "webview");
});
