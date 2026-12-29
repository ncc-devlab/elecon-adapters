// Synthetic IDS HTTP protocol and generated captcha images; no school traffic.
import assert from "node:assert/strict";
import test from "node:test";
import { HTTP_LOGIN_FALLBACK, httpPasswordLogin } from "../src/http_login.js";
import { EXPECTED_DISTANCE, FORM, harness, registeredFingerprint } from "./fixtures/http_login.fixture.mjs";

const ATTEMPT = {
  attemptId: "EXAMPLE_ATTEMPT",
  username: "EXAMPLE_SYNTHETIC_ACCOUNT",
  password: "EXAMPLE_SYNTHETIC_PASSWORD",
};

function login(ctx, username = ATTEMPT.username) {
  return httpPasswordLogin(ctx, {
    attempt: { ...ATTEMPT, username },
    role: "undergraduate",
    deadline: ctx.now() + 100000,
  });
}

test("saved password completes the whole IDS protocol over HTTP", async () => {
  const h = harness();
  const { metadata, deadline } = await login(h.ctx);
  assert.equal(metadata.authFlow, "http");
  assert.equal(metadata.studentId, undefined);
  assert.equal(metadata.verifiedSubject, "EXAMPLE_SYNTHETIC_SUBJECT");
  assert.ok(deadline > h.ctx.now());
  const saved = JSON.parse(h.records.get("ids"));
  assert.equal(saved.data.authFlow, "http");
  assert.equal(saved.data.studentId, undefined);
  assert.equal(saved.data.browserFingerprint, undefined);
  assert.deepEqual(h.deviceState.get("device"), {
    username: ATTEMPT.username,
    subject: metadata.verifiedSubject,
    fingerprint: registeredFingerprint(h.events),
  });
  assert.ok(saved.cookies.some((cookie) => cookie.name === "CASTGC"));
  assert.equal(h.casts(), 2, "the page primes the endpoint once, then requests one puzzle");
  const verifies = h.events.filter(
    ([kind, url]) => kind === "request" && url.includes("verifySliderCaptcha"),
  );
  assert.equal(verifies.length, 1);
});

test("an independent HTTP login reuses the same account's identifier without an IDS session", async () => {
  const first = harness({ needCaptcha: false });
  await login(first.ctx);
  const fingerprint = registeredFingerprint(first.events);
  const second = harness({ needCaptcha: false, deviceState: first.deviceState });
  await login(second.ctx);
  assert.equal(registeredFingerprint(second.events), fingerprint);

  const username = "EXAMPLE_OTHER_ACCOUNT";
  const other = harness({ needCaptcha: false, username, subject: username, deviceState: first.deviceState });
  await login(other.ctx, username);
  assert.notEqual(registeredFingerprint(other.events), fingerprint);
  assert.equal(other.deviceState.get("device").username, username);
});

test("a legacy verified HTTP identifier migrates on successful login for its own account", async () => {
  const h = harness({ needCaptcha: false, subject: ATTEMPT.username });
  const fingerprint = "A".repeat(32);
  h.records.set(
    "ids",
    JSON.stringify({
      version: 1,
      service: "ids",
      cookies: [],
      data: { authFlow: "http", verifiedSubject: ATTEMPT.username, browserFingerprint: fingerprint },
    }),
  );
  await login(h.ctx);
  assert.equal(registeredFingerprint(h.events), fingerprint);
  assert.equal(h.deviceState.get("device").fingerprint, fingerprint);
  assert.equal(JSON.parse(h.records.get("ids")).data.browserFingerprint, undefined);
});

test("a password answer that needs no slider skips the captcha endpoints", async () => {
  const h = harness({ needCaptcha: false });
  const { metadata } = await login(h.ctx);
  assert.equal(metadata.authFlow, "http");
  assert.equal(h.casts(), 0);
  assert.equal(
    h.events.some(([kind, url]) => kind === "request" && url.includes("verifySliderCaptcha")),
    false,
  );
});

test("repeated captcha rejection hands the visible page the same session", async () => {
  const h = harness({ verify: 0 });
  await assert.rejects(login(h.ctx), (error) => {
    assert.equal(error.code, HTTP_LOGIN_FALLBACK);
    assert.equal(error.reason, "captcha");
    assert.ok(error.cookies.some((cookie) => cookie.name === "JSESSIONID"));
    return true;
  });
  assert.equal(h.casts(), 4, "one prime plus three fresh puzzles");
  assert.equal(
    h.events.filter(([kind, url]) => kind === "request" && url.includes("verifySliderCaptcha")).length,
    3,
  );
  assert.equal(h.records.has("ids"), false);
});

test("MFA is left to the official page without resubmitting the password", async () => {
  const h = harness({ mfa: true });
  await assert.rejects(login(h.ctx), (error) => {
    assert.equal(error.code, HTTP_LOGIN_FALLBACK);
    assert.equal(error.reason, "mfa");
    assert.ok(error.cookies.some((cookie) => cookie.name === "JSESSIONID"));
    return true;
  });
  assert.equal(
    h.events.filter(([kind, url]) => kind === "request" && url.includes("verifySliderCaptcha")).length,
    1,
  );
  assert.equal(h.records.has("ids"), false);
});

test("a rejected password is a definite outcome, not a page fallback", async () => {
  const h = harness({ wrongPassword: true });
  await assert.rejects(login(h.ctx), (error) => {
    assert.equal(error.code, "authentication_required");
    assert.equal(error.authOutcome, "credentialsRejected");
    assert.equal(error.message, "xidian_ids_password_rejected");
    return true;
  });
  assert.equal(h.records.has("ids"), false);
  assert.equal(h.deviceState.size, 0);
});

test("a session authenticated before the password attempt cannot verify its credentials", async () => {
  const h = harness({ alreadySigned: true });
  await assert.rejects(login(h.ctx), /xidian_ids_unbound_session/);
  assert.equal(h.records.has("ids"), false);
  assert.equal(
    h.events.some(([kind, url]) => kind === "request" && url.includes("checkNeedCaptcha")),
    false,
  );
});

test("a host network denial remains terminal", async () => {
  const h = harness();
  h.ctx.fetch = async () => {
    throw Object.assign(new Error("network_denied"), { code: "network_denied" });
  };
  await assert.rejects(login(h.ctx), (error) => {
    assert.equal(error.code, "network_denied");
    return true;
  });
});

test("an unexpected login form falls back before touching credentials", async () => {
  const h = harness({ form: FORM.replace('id="pwdFromId"', 'id="otherForm"') });
  await assert.rejects(login(h.ctx), (error) => {
    assert.equal(error.code, HTTP_LOGIN_FALLBACK);
    return true;
  });
  assert.equal(
    h.events.some(([kind, url]) => kind === "request" && url.includes("bfp/info")),
    false,
  );
});

test("the expected distance matches the generated gap", () => {
  assert.equal(EXPECTED_DISTANCE, Math.round((226 * 280) / 590));
});

for (const status of [307, 308]) {
  test(`password body is not replayed at a same-origin ${status} redirect`, async () => {
    const h = harness({ needCaptcha: false });
    let posts = 0;
    h.ctx.fetch = async (url, init) => {
      if (init.method === "POST") {
        posts++;
        return {
          url,
          status,
          ok: false,
          text: async () => "",
          headers: {
            getSetCookie: () => [],
            get: (name) => (name === "location" ? "/next" : null),
          },
        };
      }
      return h.fetch(url, init);
    };
    await assert.rejects(login(h.ctx), (e) => e.code === HTTP_LOGIN_FALLBACK && e.resume === true);
    assert.equal(posts, 1);
    assert.equal(h.records.has("ids"), false);
  });
}

test("HTTP login reuses WebView fingerprint and mobile User-Agent with mobile IDS HTML", async () => {
  const webviewUa =
    "Mozilla/5.0 (Linux; Android 15; Synthetic; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36";
  const webviewBfp = "0123456789ABCDEF0123456789ABCDEF";
  const deviceState = new Map([
    [
      "device",
      {
        username: "EXAMPLE_SYNTHETIC_SUBJECT",
        subject: "EXAMPLE_SYNTHETIC_SUBJECT",
        fingerprint: webviewBfp,
        userAgent: webviewUa,
      },
    ],
  ]);
  const h = harness({
    needCaptcha: false,
    mobile: true,
    userAgent: webviewUa,
    username: "EXAMPLE_SYNTHETIC_SUBJECT",
    subject: "EXAMPLE_SYNTHETIC_SUBJECT",
    deviceState,
  });
  await login(h.ctx, "EXAMPLE_SYNTHETIC_SUBJECT");
  assert.equal(registeredFingerprint(h.events), webviewBfp);
  assert.deepEqual(h.deviceState.get("device"), {
    username: "EXAMPLE_SYNTHETIC_SUBJECT",
    subject: "EXAMPLE_SYNTHETIC_SUBJECT",
    fingerprint: webviewBfp,
    userAgent: webviewUa,
  });

  const rejected = harness({
    needCaptcha: false,
    mobile: true,
    wrongPassword: true,
    userAgent: webviewUa,
    username: "EXAMPLE_SYNTHETIC_SUBJECT",
    subject: "EXAMPLE_SYNTHETIC_SUBJECT",
    deviceState,
  });
  await assert.rejects(login(rejected.ctx, "EXAMPLE_SYNTHETIC_SUBJECT"), (error) => {
    assert.equal(error.code, "authentication_required");
    assert.equal(error.authOutcome, "credentialsRejected");
    return true;
  });
});
