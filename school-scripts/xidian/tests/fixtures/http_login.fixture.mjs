// Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// Synthetic IDS HTTP protocol; images are generated gradients, never school data.
import assert from "node:assert/strict";
import { createDecipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("./captcha/", import.meta.url));
export const BACKGROUND = readFileSync(`${directory}background.jpg`);
export const PIECE = readFileSync(`${directory}piece.png`);
export const FORM = `<!doctype html><html><body>
<form id="pwdFromId" action="/authserver/login" method="post">
  <input type="hidden" id="pwdEncryptSalt" value="0123456789abcdef">
  <input type="hidden" name="lt" value="">
  <input type="hidden" name="execution" value="EXAMPLE_SYNTHETIC_EXECUTION">
  <input id="username" name="username" type="text">
  <input id="password" name="password" type="password">
</form></body></html>`;
export const MOBILE_FORM = `<!doctype html><html><body>
<div id="dynamicLoginDiv">
  <form id="loginFromId" action="/authserver/login" method="post">
    <input type="hidden" name="_eventId" value="submit">
    <input type="hidden" id="lt" name="lt" value="">
    <input type="hidden" id="cllt" name="cllt" value="dynamicLogin">
    <input type="hidden" id="dllt" name="dllt" value="generalLogin">
    <input type="hidden" id="encryptSalt" value="">
    <input type="hidden" name="execution" value="EXAMPLE_SYNTHETIC_EXECUTION">
  </form>
</div>
<div id="pwdLoginDiv">
  <form id="loginFromId" action="/authserver/login" method="post">
    <div id="formErrorTip2" style="display: none"></div>
    <input type="checkbox" name="rememberMe" id="rememberMe" value="true">
    <input type="hidden" name="_eventId" value="submit">
    <input type="hidden" id="lt" name="lt" value="">
    <input type="hidden" id="cllt" name="cllt" value="userNameLogin">
    <input type="hidden" id="dllt" name="dllt" value="generalLogin">
    <input type="hidden" id="pwdEncryptSalt" value="0123456789abcdef">
    <input type="hidden" name="execution" value="EXAMPLE_SYNTHETIC_EXECUTION">
  </form>
</div></body></html>`;
export const SALT = "0123456789abcdef";
export const KEY = "SYNTHETICKEY0123";
export const EXPECTED_DISTANCE = 107;

export function registeredFingerprint(events) {
  const registration = events.find(
    ([kind, url]) => kind === "request" && new URL(url).pathname === "/authserver/bfp/info",
  );
  return registration ? new URL(registration[1]).searchParams.get("bfp") : null;
}

function reply(url, body, { status = 200, location, cookies = [] } = {}) {
  return {
    url,
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name) => (name.toLowerCase() === "location" ? (location ?? null) : null),
      getSetCookie: () => cookies,
    },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  };
}

function decrypt(encoded) {
  const decipher = createDecipheriv("aes-128-cbc", Buffer.from(KEY), Buffer.alloc(16));
  return Buffer.concat([decipher.update(Buffer.from(encoded, "base64")), decipher.final()])
    .subarray(64)
    .toString();
}

export function harness({
  system = "ehall",
  needCaptcha = true,
  verify = 1,
  wrongPassword = false,
  mfa = false,
  username = "EXAMPLE_SYNTHETIC_ACCOUNT",
  subject = "EXAMPLE_SYNTHETIC_SUBJECT",
  deviceState = new Map(),
  alreadySigned = false,
  unknownLogin = false,
  badProbe = false,
  mobile = false,
  userAgent = /XDYou\/2\.0\.0/,
  form = mobile ? MOBILE_FORM : FORM,
} = {}) {
  const origin = system === "yjspt" ? "https://yjspt.xidian.edu.cn" : "https://ehall.xidian.edu.cn";
  const service = system === "yjspt" ? `${origin}/` : `${origin}/appShow?appId=4770397878132218`;
  const events = [];
  const records = new Map();
  let clock = 1_000_000;
  let casts = 0;
  const fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    const headers = init.headers || {};
    events.push(["request", url, init]);
    assert.equal(init.redirect, "manual");
    if (parsed.origin === "https://ids.xidian.edu.cn") {
      if (parsed.pathname === "/authserver/login" && !parsed.searchParams.has("service")) {
        if (typeof userAgent === "string") assert.equal(headers["User-Agent"], userAgent);
        else assert.match(headers["User-Agent"] || "", userAgent);
        if (init.method === "POST") {
          const fields = new URLSearchParams(init.body);
          assert.equal(fields.get("username"), username);
          assert.equal(fields.get("lt"), "");
          assert.equal(fields.get("execution"), "EXAMPLE_SYNTHETIC_EXECUTION");
          assert.equal(fields.get("cllt"), "userNameLogin");
          const decipher = createDecipheriv("aes-128-cbc", Buffer.from(SALT), Buffer.alloc(16));
          const plain = Buffer.concat([
            decipher.update(Buffer.from(fields.get("password"), "base64")),
            decipher.final(),
          ])
            .subarray(64)
            .toString();
          assert.equal(plain, "EXAMPLE_SYNTHETIC_PASSWORD");
          if (wrongPassword)
            return reply(
              url,
              mobile
                ? '<html><div id="formErrorTip2" style="display: none">用户名或密码有误</div></html>'
                : '<html><span id="showErrorTip">用户名或密码有误</span></html>',
              { status: 200 },
            );
          if (unknownLogin) return reply(url, "<html>maintenance</html>");
          if (mfa)
            return reply(url, "", {
              status: 302,
              location: "/authserver/reAuthCheck/reAuthLoginView.do?isMultifactor=true",
              cookies: ["JSESSIONID=EXAMPLE_SYNTHETIC_MFA; Path=/; Secure; HttpOnly"],
            });
          return reply(url, "", {
            status: 302,
            location: "/authserver/index.do",
            cookies: ["CASTGC=EXAMPLE_SYNTHETIC_GLOBAL; Path=/authserver; Secure; HttpOnly"],
          });
        }
        if (alreadySigned)
          return reply(url, "", {
            status: 302,
            location: "/personalInfo/personCenter/index.html",
            cookies: [
              "JSESSIONID=EXAMPLE_SYNTHETIC_JSESSION; Path=/; Secure; HttpOnly",
              "CASTGC=EXAMPLE_SYNTHETIC_GLOBAL; Path=/authserver; Secure; HttpOnly",
            ],
          });
        return reply(url, form, {
          cookies: ["JSESSIONID=EXAMPLE_SYNTHETIC_JSESSION; Path=/; Secure; HttpOnly"],
        });
      }
      if (parsed.pathname === "/authserver/bfp/info") {
        assert.match(parsed.searchParams.get("bfp"), /^[A-F0-9]{32}$/);
        return reply(url, "ok", {
          cookies: ["MULTIFACTOR_BROWSER_FINGERPRINT=EXAMPLE_SYNTHETIC_BFP; Path=/; Secure; HttpOnly"],
        });
      }
      if (parsed.pathname === "/authserver/checkNeedCaptcha.htl") {
        assert.equal(parsed.searchParams.get("username"), username);
        assert.match(headers.Cookie || "", /JSESSIONID=EXAMPLE_SYNTHETIC_JSESSION/);
        return reply(url, { isNeed: needCaptcha });
      }
      if (parsed.pathname === "/authserver/common/openSliderCaptcha.htl") {
        casts++;
        return reply(url, {
          bigImage: BACKGROUND.toString("base64"),
          smallImage: PIECE.toString("base64"),
          tagWidth: 93,
          yHeight: 0,
        });
      }
      if (parsed.pathname === "/authserver/common/verifySliderCaptcha.htl") {
        assert.equal(headers["X-Requested-With"], "XMLHttpRequest");
        assert.equal(headers.Origin, "https://ids.xidian.edu.cn");
        const fields = new URLSearchParams(init.body);
        const payload = JSON.parse(decrypt(fields.get("sign")));
        assert.equal(payload.canvasLength, 280);
        assert.equal(payload.moveLength, EXPECTED_DISTANCE);
        assert.ok(payload.tracks.length >= 20);
        assert.equal(payload.tracks.at(-1).a, EXPECTED_DISTANCE);
        assert.ok(payload.tracks.reduce((sum, track) => sum + track.c, 0) >= 2200);
        return reply(url, { errorCode: verify, errorMsg: verify === 1 ? "success" : "error" });
      }
      if (parsed.pathname === "/authserver/index.do")
        return reply(url, "", { status: 302, location: "/personalInfo/personCenter/index.html" });
      if (parsed.pathname === "/personalInfo/personCenter/index.html")
        return reply(url, "<html>personal center</html>");
      if (parsed.pathname === "/personalInfo/accountSecurity/accountSetting")
        return reply(url, { code: "0", datas: { userid: subject } });
      if (parsed.pathname.startsWith("/authserver/reAuthCheck/"))
        return reply(url, '<html>"reAuthUserId": "EXAMPLE_SYNTHETIC_DELIVERY"</html>');
      if (parsed.pathname === "/authserver/login" && parsed.searchParams.has("service")) {
        assert.equal(parsed.searchParams.get("service"), service);
        assert.match(headers.Cookie || "", /CASTGC=EXAMPLE_SYNTHETIC_GLOBAL/);
        return reply(url, "", {
          status: 302,
          location: `${service}${service.includes("?") ? "&" : "?"}ticket=EXAMPLE_SYNTHETIC_TICKET`,
        });
      }
    }
    if (parsed.origin === origin) {
      if (init.method === "POST")
        return reply(
          url,
          badProbe
            ? { code: "1", datas: {} }
            : {
                code: "0",
                data: { xnxqdm: "2026-2027-1" },
                datas: { dqxnxq: { rows: [{ DM: "2026-2027-1" }], extParams: { code: 1 } } },
              },
        );
      return reply(url, "<html>app</html>", {
        cookies: ["MOD_AUTH_CAS=EXAMPLE_SYNTHETIC_BUSINESS; Path=/; Secure; HttpOnly"],
      });
    }
    throw new Error(`unexpected_http_fixture_request ${parsed.origin}${parsed.pathname}`);
  };
  const ctx = {
    now: () => (clock += 3000),
    log: (_level, message) => events.push(["log", message]),
    storage: {
      open(dataset) {
        assert.equal(dataset, "ids-http-device");
        return {
          async get(key) {
            return deviceState.get(key) ?? null;
          },
          async set(key, value) {
            deviceState.set(key, value);
          },
        };
      },
    },
    credentials: {
      async get(key) {
        return records.has(key) ? { value: records.get(key) } : null;
      },
      async set(key, value) {
        records.set(key, value);
        events.push(["save", key]);
      },
      async delete(key) {
        records.delete(key);
        events.push(["delete", key]);
      },
    },
    fetch,
  };
  return { ctx, events, records, deviceState, fetch, service, origin, casts: () => casts };
}
