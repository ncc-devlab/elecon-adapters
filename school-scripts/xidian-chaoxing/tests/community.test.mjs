import assert from "node:assert/strict";
import { createCipheriv, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveContractPath } from "@elecon/cli";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { ACCOUNT_URL, messagesSession } from "../src/account.js";
import { checkinPageAction, parseCheckinQr } from "../src/checkin.js";

// The host passes the generic page action envelope; tests keep the old page draft shape.
const attendanceCheckin = (ctx, params = {}) => {
  const { pageInput, ...rest } = params;
  return checkinPageAction(ctx, {
    action: "checkin",
    ...(pageInput !== undefined ? { input: pageInput } : {}),
    ...rest,
  });
};

import { clientIdentity } from "../src/client_identity.js";
import { incoming, loginPacket, messagesList } from "../src/messages.js";
import { decode, encode, one, str, sub } from "../src/protobuf.js";

const QR =
  "https://mobilelearn.chaoxing.com/widget/sign/e?id=12345678901234567890&enc=0123456789ABCDEF0123456789ABCDEF";
const flags = { ifopenAddress: 0, openCheckFaceFlag: 0, ifNeedVcode: 0 };
const ajv = new Ajv2020({ strict: true, addUsedSchema: false });
addFormats(ajv);
const validate = (cap, data) =>
  assert.equal(
    ajv.compile(JSON.parse(readFileSync(resolveContractPath("schema", `${cap}.schema.json`), "utf8")))(data),
    true,
  );
function harness({
  activityInfo = {},
  challenge = {},
  latestChallenge = challenge,
  postFailure = false,
  finalStatus = 1,
  finalReadFailure = false,
  cancel = false,
  scan = QR,
  responseText = "success",
  elapsedBeforeSubmit = 0,
  preflightFailure = false,
  responses,
} = {}) {
  let now = 1800000000000;
  let submitted = false;
  let postCount = 0;
  const calls = [];
  const logs = [];
  const saved = {
    version: 1,
    serviceId: "chaoxing",
    accountId: "123456",
    accountLabel: "Synthetic",
    cookies: [{ name: "SESSION", value: "SYNTHETIC", domain: "chaoxing.com", path: "/", isSecure: true }],
  };
  const records = new Map([
    ["chaoxing", JSON.stringify(saved)],
    ["other", "OTHER"],
  ]);
  const ctx = {
    log: (level, message) => logs.push([level, message]),
    now: () => now++,
    credentials: {
      get: async (k) => (records.has(k) ? { value: records.get(k) } : null),
      set: async (k, v) => records.set(k, v),
      delete: async (k) => records.delete(k),
    },
    ui: { scanQRCode: async () => (cancel ? null : { text: scan, format: "qrCode" }) },
    fetch: async (url, init) => {
      calls.push([url, init]);
      const path = new URL(url).pathname;
      let data;
      if (url === ACCOUNT_URL)
        data = {
          msg: { puid: 123456, uid: 456789, fid: 789012, name: "Synthetic", hxToken: "SYNTHETIC_TOKEN" },
        };
      else if (path.endsWith("getAttendInfo")) {
        if (submitted && finalReadFailure) throw new Error("SYNTHETIC_STATUS_FAILURE");
        data = { data: { status: submitted && (!responses || postCount > 1) ? finalStatus : 0 } };
      } else if (path.endsWith("getPPTActiveInfo"))
        data = {
          data: {
            status: 1,
            isdelete: 0,
            otherId: 2,
            clazzid: 567890,
            content: JSON.stringify({ ...flags, ...challenge }),
            ...activityInfo,
          },
        };
      else if (path.endsWith("getClassDetail")) {
        if (preflightFailure) throw new Error("SYNTHETIC_PREPARATION_FAILURE");
        data = { data: { courseid: 987654 } };
      } else if (path.endsWith("/analysis")) data = "0123456789abcdef0123456789abcdef";
      else if (path.endsWith("/analysis2")) data = "success";
      else if (path.endsWith("/preSign")) data = "<html>sign form</html>";
      else if (path.endsWith("/getActive")) {
        now += elapsedBeforeSubmit;
        data = { classId: 567890, courseId: 2, content: { ...flags, ...latestChallenge } };
      } else if (path.endsWith("/stuSignajax")) {
        submitted = true;
        postCount++;
        if (postFailure) throw new Error("SYNTHETIC_TIMEOUT");
        data = responses?.[postCount - 1] ?? responseText;
      } else throw new Error("unexpected endpoint");
      return {
        ok: true,
        status: 200,
        url,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () => (typeof data === "string" ? data : JSON.stringify(data)),
      };
    },
  };
  return {
    ctx,
    calls,
    records,
    logs,
    advance: (ms) => {
      now += ms;
    },
  };
}
const provision = (code = 0) =>
  encode([
    [8, 3],
    [9, encode([[8, encode([[1, code]])]])],
  ]);
const queue = encode([
  [2, "synthetic-group"],
  [3, "easemob.com"],
]);
function batch({ privateMessage = false } = {}) {
  const fields = [9007199254740993n, 9007199254740995n].map((id) => {
    const body = encode([
      [1, privateMessage ? 1 : 2],
      [2, encode([[2, "synthetic-sender"]])],
      [
        4,
        encode([
          [1, 1],
          [2, "Synthetic message " + id],
        ]),
      ],
    ]);
    return [
      4,
      encode([
        [1, id],
        [3, queue],
        [4, 1800000000000n],
        [6, body],
      ]),
    ];
  });
  return encode([
    [8, 0],
    [9, encode(fields)],
  ]);
}
test("QR validation preserves large IDs and rejects origin/path/duplicate/encoding tricks", () => {
  assert.equal(parseCheckinQr(QR).id, "12345678901234567890");
  for (const qr of [
    QR.replace("mobilelearn.chaoxing.com", "evil.invalid"),
    QR.replace("/widget/sign/e", "/other"),
    QR + "&id=12",
    QR + "&%69d=12",
    QR.replace("enc=", "enc=%"),
    QR + "#fragment",
    QR.replace("https://", "https://user@"),
    QR + "&STRATEGY_PARA=id&STRATEGY_PARA=id",
    QR + "&STRATEGY_PARA=id&%53TRATEGY_PARA=id",
    QR + "&redirect=https%3A%2F%2Fevil.invalid",
  ])
    assert.throws(() => parseCheckinQr(qr));
});
test("current primary-key QR routing hints are accepted without forwarding them", async () => {
  const scan = QR + "&c=123456&DB_STRATEGY=PRIMARY_KEY&STRATEGY_PARA=id";
  assert.deepEqual(parseCheckinQr(scan), parseCheckinQr(QR));
  const h = harness({ scan });
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 1);
  for (const [url, init] of h.calls) {
    assert.equal(new URL(url).searchParams.has("STRATEGY_PARA"), false);
    assert.ok(!String(init.body).includes("STRATEGY_PARA"));
  }
});
test("activity face switch checks both representations before presign", async () => {
  for (const [nested, top, reason, stage] of [
    [undefined, undefined, "requirements_unknown", 17],
    [null, undefined, "requirements_unknown", 18],
    ["other", undefined, "requirements_unknown", 19],
    [undefined, 1, "face_required"],
    [1, 0, "face_required"],
    [0, 1, "face_required"],
    [null, 0, "requirements_unknown"],
    [undefined, 0, undefined],
  ]) {
    const h = harness({
      challenge: { openCheckFaceFlag: nested },
      activityInfo: top === undefined ? {} : { openCheckFaceFlag: top },
      latestChallenge: { openCheckFaceFlag: 0 },
    });
    const result = await attendanceCheckin(h.ctx);
    if (reason) {
      assert.equal(result.reason, reason);
      assert.ok(!h.calls.some(([url]) => url.includes("/preSign") || url.includes("/stuSignajax")));
      if (stage) assert.ok(probeRecords(h).some((line) => line.includes(`stage=${stage} event=unknown`)));
    } else assert.equal(result.status, "succeeded");
  }
});
test("supported QR sends exactly once and confirms through independent status", async () => {
  const h = harness();
  const result = await attendanceCheckin(h.ctx);
  validate("page.action", result);
  assert.equal(result.status, "succeeded");
  const posts = h.calls.filter(([, i]) => i.method === "POST");
  assert.equal(posts.length, 1);
  assert.ok(!posts[0][1].body.includes("locationResult"));
  assert.equal(posts[0][1].headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal(posts[0][1].headers.Referer, h.calls.find(([u]) => u.includes("/preSign"))[0]);
});
test("check-in client marker stays on its service origin, including redirects", async () => {
  const h = harness();
  const fetch = h.ctx.fetch;
  const redirected = [];
  h.ctx.fetch = async (url, init) => {
    redirected.push([url, init]);
    if (new URL(url).pathname === "/pptSign/analysis")
      return {
        status: 302,
        headers: { getSetCookie: () => [], get: () => "https://learn.chaoxing.com/analysis-result" },
      };
    if (url === "https://learn.chaoxing.com/analysis-result")
      return {
        ok: true,
        status: 200,
        headers: { getSetCookie: () => [] },
        text: async () => "0123456789abcdef0123456789abcdef",
      };
    return fetch(url, init);
  };
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  for (const [url, init] of redirected) {
    const ua = init.headers["User-Agent"];
    if (new URL(url).origin === "https://mobilelearn.chaoxing.com") {
      assert.match(ua, /com\.chaoxing\.mobile\.xuezaixidian\/ChaoXingStudy_/);
      assert.doesNotMatch(ua, /schild|Kalimdor|device:/);
    } else assert.equal(ua, undefined);
  }
  const other = harness();
  await messagesSession(other.ctx);
  assert.ok(other.calls.every(([, init]) => init.headers["User-Agent"] === undefined));
});
test("lost POST response may be confirmed, never resubmitted", async () => {
  const h = harness({ postFailure: true });
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  assert.equal(h.calls.filter(([, i]) => i.method === "POST").length, 1);
});
test("uncertain delivery remains unknown", async () => {
  const h = harness({ postFailure: true, finalStatus: 0 });
  assert.equal((await attendanceCheckin(h.ctx)).status, "unknown");
  assert.equal(h.calls.filter(([, i]) => i.method === "POST").length, 1);
});
const probeRecords = (h) =>
  h.logs.map(([, message]) => message).filter((message) => message.startsWith("probe/1 "));
test("probe identifies preparation failure and only emits bounded anonymous fields", async () => {
  const h = harness({ preflightFailure: true });
  assert.equal((await attendanceCheckin(h.ctx)).reason, "request_failed");
  assert.ok(probeRecords(h).some((line) => line.includes("stage=7 event=failed")));
  assert.ok(!probeRecords(h).some((line) => line.includes("stage=13 ")));
  for (const line of probeRecords(h))
    assert.match(
      line,
      /^probe\/1 stage=([1-9]|[12][0-9]|3[0-2]) event=(begin|ok|failed|unknown|skipped) http=(0|[1-5][0-9]{2}) ms=([0-9]{1,5}|1[01][0-9]{4}|120000) flags=[01?]{8}$/,
    );
  const logs = JSON.stringify(h.logs);
  for (const secret of [
    QR,
    "12345678901234567890",
    "0123456789ABCDEF",
    "SYNTHETIC",
    "SYNTHETIC_PREPARATION_FAILURE",
    "123456",
    "456789",
    "789012",
    "567890",
    "987654",
  ])
    assert.ok(!logs.includes(secret), secret);
});
test("probe captures authentication HTTP failure before scanning without raw error details", async () => {
  const h = harness();
  h.ctx.fetch = async () => ({
    ok: false,
    status: 401,
    headers: { getSetCookie: () => [] },
    text: async () => "SYNTHETIC_SECRET_TOKEN",
  });
  h.ctx.ui.scanQRCode = async () => assert.fail("must not scan without a verified account");
  await assert.rejects(attendanceCheckin(h.ctx), { code: "source_response_invalid" });
  assert.ok(probeRecords(h).some((line) => line.includes("stage=2 event=failed http=401")));
  assert.ok(!JSON.stringify(h.logs).includes("SYNTHETIC_SECRET_TOKEN"));
});
test("probe reports QR validation and scan cancellation without recording QR", async () => {
  const invalid = harness({ scan: QR + "&secret=SYNTHETIC_SECRET_TOKEN" });
  assert.deepEqual(await attendanceCheckin(invalid.ctx), { status: "rejected", reason: "invalid_qr" });
  assert.ok(probeRecords(invalid).some((line) => line.includes("stage=4 event=failed")));
  assert.ok(!JSON.stringify(invalid.logs).includes("SYNTHETIC_SECRET_TOKEN"));
  const cancelled = harness({ cancel: true });
  await attendanceCheckin(cancelled.ctx);
  assert.ok(probeRecords(cancelled).some((line) => line.includes("stage=3 event=skipped")));
});
test("probe preserves uncertain delivery and classifies bodies without exposing secrets", async () => {
  const h = harness({ finalStatus: 0, responseText: "SYNTHETIC_SECRET_TOKEN" });
  assert.equal((await attendanceCheckin(h.ctx)).status, "unknown");
  assert.ok(probeRecords(h).some((line) => line.includes("stage=13 event=unknown")));
  assert.ok(probeRecords(h).at(-1).includes("stage=14 event=unknown"));
  assert.ok(!JSON.stringify(h.logs).includes("SYNTHETIC_SECRET_TOKEN"));
  assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 1);
  assert.ok(h.logs.length < 100);
});
test("timeout probes preserve submission uncertainty and final verification stage", async () => {
  for (const options of [
    { postFailure: true, finalStatus: 0 },
    { finalReadFailure: true },
    { postFailure: true, finalReadFailure: true },
  ]) {
    const h = harness(options);
    assert.equal((await attendanceCheckin(h.ctx)).status, "unknown");
    const records = probeRecords(h);
    assert.ok(records.some((line) => line.includes("stage=13 event=begin")));
    assert.ok(records.some((line) => line.includes("stage=14 event=begin")));
    assert.match(records.at(-1), /stage=14 event=unknown .* flags=[01?]{5}1[0?][01?]$/);
    assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 1);
  }
});
test("submission diagnostics distinguish response shapes without changing unknown delivery", async () => {
  for (const [responseText, shape] of [
    ["error", "error_token"],
    ["fail", "failure_token"],
    ["您已签到过了", "already_message"],
    ["同一设备不允许重复签到 SYNTHETIC_SECRET_TOKEN", "device_message"],
    ["<!doctype html><html>SYNTHETIC_SECRET_TOKEN</html>", "html_document"],
    ['{"message":"SYNTHETIC_SECRET_TOKEN"}', "json_object"],
    ['["SYNTHETIC_SECRET_TOKEN"]', "json_array"],
    ['"SYNTHETIC_SECRET_TOKEN"', "json_string"],
    ["false", "json_scalar"],
    ["SYNTHETIC_SECRET_TOKEN", "text"],
  ]) {
    const h = harness({ responseText, finalStatus: 0 });
    h.ctx.browser = { interact: async () => assert.fail("ambiguous response cannot open CAPTCHA") };
    assert.equal((await attendanceCheckin(h.ctx)).status, "unknown");
    const logs = JSON.stringify(h.logs);
    const event = h.logs
      .map(([, message]) => message)
      .find(
        (message) =>
          message.startsWith("checkin_probe ") &&
          message.includes('"stage":"submission"') &&
          message.includes('"event":"response"'),
      );
    assert.equal(JSON.parse(event.slice("checkin_probe ".length)).shape, shape);
    assert.ok(!logs.includes("SYNTHETIC_SECRET_TOKEN"));
    assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 1);
  }
});
test("redirect-heavy preflight leaves room for verification within host log budget", async () => {
  const h = harness();
  const fetch = h.ctx.fetch;
  const counts = new Map();
  const redirectPaths = ["getUserImToken", "getPPTActiveInfo", "getClassDetail", "/analysis"];
  let requests = 0;
  h.ctx.fetch = async (url, init) => {
    requests++;
    const path = new URL(url).pathname;
    const count = counts.get(path) ?? 0;
    counts.set(path, count + 1);
    if (redirectPaths.some((p) => path.endsWith(p)) && count < 7)
      return { status: 302, headers: { get: () => url, getSetCookie: () => [] } };
    return fetch(url, init);
  };
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  assert.ok(requests <= 40);
  assert.ok(h.logs.length < 100);
  assert.match(probeRecords(h).at(-1), /stage=14 event=ok/);
});
test("broken diagnostic sink cannot affect delivery or independent confirmation", async () => {
  const h = harness({ postFailure: true });
  h.ctx.log = () => {
    throw new Error("log budget exhausted");
  };
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 1);
});
const location = {
  latitude: 12.3456,
  longitude: 45.6789,
  address: "Synthetic classroom",
  coordinateSystem: "service",
};
const selection = { pageInput: JSON.stringify({ kind: "auto", placeLabel: location.address }) };
test("QR checkout uses the scanned child ticket and the QR H5 fields", async () => {
  const childId = "778899";
  const parentId = "112233";
  const h = harness({
    activityInfo: { id: childId, activeType: 74, isdelete: undefined },
    challenge: { signInId: parentId, ifopenAddress: 0 },
    scan: QR.replace("12345678901234567890", childId),
  });
  assert.deepEqual(await attendanceCheckin(h.ctx, selection), {
    referenceId: childId,
    status: "succeeded",
  });
  const posts = signPosts(h);
  assert.equal(posts.length, 1);
  const body = new URLSearchParams(posts[0][1].body);
  assert.equal(body.get("activeId"), childId);
  assert.equal(body.get("enc"), new URL(QR).searchParams.get("enc"));
  assert.equal(body.get("courseId"), "987654");
  assert.equal(body.get("latitude"), "-1");
  assert.equal(body.get("longitude"), "-1");
  assert.equal(body.has("ifTiJiao"), false);
  assert.equal(body.has("locationResult"), false);
  assert.equal(body.has("location"), false);
  assert.ok(
    h.calls
      .filter(([url]) => url.includes("getAttendInfo"))
      .every(([url]) => new URL(url).searchParams.get("activeId") === childId),
  );
  assert.ok(!JSON.stringify(h.calls).includes(parentId));
});
test("teacher-marked and late attendance are existing records", async () => {
  for (const status of [2, "9"]) {
    const h = harness();
    const fetch = h.ctx.fetch;
    h.ctx.fetch = async (url, init) => {
      const response = await fetch(url, init);
      if (url.includes("getAttendInfo")) {
        return { ...response, text: async () => JSON.stringify({ data: { status } }) };
      }
      return response;
    };
    assert.equal((await attendanceCheckin(h.ctx)).status, "already");
    assert.equal(signPosts(h).length, 0);
  }
});
test("ended, mismatched and non-QR activities never submit", async () => {
  for (const [activityInfo, expected] of [
    [{ activeType: 74, status: 2 }, "ended"],
    [{ activeType: 74, otherId: 4 }, "unsupported"],
    [{ activeType: 74, id: "999" }, "rejected"],
    [{ activeType: 74 }, "rejected"],
    [{ activeType: 42 }, "unsupported"],
  ]) {
    const h = harness({ activityInfo });
    assert.equal((await attendanceCheckin(h.ctx)).status, expected);
    assert.equal(signPosts(h).length, 0);
  }
});
test("service requiring device location cannot use a typed or saved room label", async () => {
  for (const options of [{ challenge: { ifopenAddress: 1 } }, { latestChallenge: { ifopenAddress: 1 } }]) {
    const h = harness(options);
    const result = await attendanceCheckin(h.ctx, selection);
    assert.equal(result.reason, "location_required");
    assert.equal(signPosts(h).length, 0);
  }
});
test("ordinary QR can attach the explicit room name without reporting coordinates", async () => {
  const h = harness();
  await attendanceCheckin(h.ctx, selection);
  const body = new URLSearchParams(signPosts(h)[0][1].body);
  assert.equal(body.get("address"), location.address);
  assert.equal(body.get("latitude"), "-1");
  assert.equal(body.get("longitude"), "-1");
  assert.equal(body.has("location"), false);
  assert.equal(body.has("locationResult"), false);
  assert.equal(body.get("ifTiJiao"), "0");
  assert.ok(!JSON.stringify(h.logs).includes(location.address));
});
test("manual kind overrides are rejected; script auto-detects activity type from QR", async () => {
  const h = harness();
  await assert.rejects(attendanceCheckin(h.ctx, { pageInput: '{"kind":"checkout"}' }), {
    code: "input_invalid_request",
  });
  assert.equal(signPosts(h).length, 0);
});
test("fixed place with coordinates satisfies ifopenAddress without requesting device location", async () => {
  const h = harness({ challenge: { ifopenAddress: 1 }, latestChallenge: { ifopenAddress: 1 } });
  h.ctx.ui.getCurrentPosition = async () => assert.fail("fixed place must not trigger location permission");
  const fixedPlace = {
    place: {
      label: "B楼 302",
      address: "合成南校区B楼 302",
      latitude: 34.123456,
      longitude: 108.834567,
      coordSystem: "gcj02",
      source: "manual",
    },
  };
  const result = await attendanceCheckin(h.ctx, { pageInput: JSON.stringify(fixedPlace) });
  assert.equal(result.status, "succeeded");
  const body = new URLSearchParams(signPosts(h)[0][1].body);
  assert.equal(body.get("latitude"), "-1");
  assert.equal(body.get("longitude"), "-1");
  assert.equal(body.has("ifTiJiao"), false);
  const loc = JSON.parse(body.get("locationResult"));
  assert.equal(loc.result, 1);
  assert.equal(loc.address, "合成南校区B楼 302");
  assert.ok(loc.longitude > 108.834567 && loc.latitude > 34.123456, "gcj02 converted to bd09");
  assert.equal(body.get("location"), body.get("locationResult"));
});
test("location-required QR falls back to on-demand getCurrentPosition only when no fixed coordinates are set", async () => {
  let gpsCalls = 0;
  const h = harness({
    challenge: { ifopenAddress: 1 },
    latestChallenge: { ifopenAddress: 1 },
    activityInfo: { locationText: "合成教学楼" },
  });
  h.ctx.ui.getCurrentPosition = async () => {
    gpsCalls++;
    return {
      latitude: 34.123456,
      longitude: 108.834567,
      accuracyMeters: 15,
      capturedAt: "2026-12-22T00:00:00Z",
      coordinateSystem: "wgs84",
    };
  };
  const ok = await attendanceCheckin(h.ctx);
  assert.equal(ok.status, "succeeded");
  assert.equal(gpsCalls, 1);
  const loc = JSON.parse(new URLSearchParams(signPosts(h)[0][1].body).get("locationResult"));
  assert.equal(loc.address, "合成教学楼");
  assert.ok(Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude));

  const denied = harness({ challenge: { ifopenAddress: 1 } });
  denied.ctx.ui.getCurrentPosition = async () => {
    const err = new Error("denied");
    err.code = "device_input_permission_denied";
    throw err;
  };
  assert.equal((await attendanceCheckin(denied.ctx)).reason, "location_required");
  assert.equal(signPosts(denied).length, 0);

  const cancelled = harness({ challenge: { ifopenAddress: 1 } });
  cancelled.ctx.ui.getCurrentPosition = async () => null;
  assert.equal((await attendanceCheckin(cancelled.ctx)).status, "cancelled");
  assert.equal(signPosts(cancelled).length, 0);
});
test("saved checkinDeviceCode overrides derived deviceCode without leaking into logs", async () => {
  const h = harness();
  const customCode = "SYNTHETIC_CUSTOM_DEVICE_CODE_001";
  h.ctx.storage = {
    open: (dataset) => {
      assert.equal(dataset, "checkin-preferences");
      return {
        get: async (key) => (key === "checkinDeviceCode" ? customCode : null),
      };
    },
  };
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  const body = new URLSearchParams(signPosts(h)[0][1].body);
  assert.equal(body.get("deviceCode"), customCode);
  assert.equal(JSON.stringify(h.logs).includes(customCode), false);
});
test("service ifNeedVCode spelling supports explicitly disabled verification in both checks", async () => {
  const challenge = { ifopenAddress: 0, ifNeedVcode: undefined, ifNeedVCode: 0 };
  const h = harness({ challenge });
  assert.equal((await attendanceCheckin(h.ctx, selection)).status, "succeeded");
  assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 1);
  assert.match(probeRecords(h).at(-1), /flags=00000111$/);
});
test("service ifNeedVCode requirement blocks preparation or submission at the observed check", async () => {
  const challenge = { ifopenAddress: 0, ifNeedVcode: undefined, ifNeedVCode: 1 };
  for (const options of [{ challenge }, { latestChallenge: challenge }]) {
    const h = harness(options);
    assert.deepEqual(await attendanceCheckin(h.ctx, selection), {
      status: "unsupported",
      referenceId: "12345678901234567890",
      reason: "verification_required",
    });
    assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 0);
    if (options.challenge) assert.ok(!h.calls.some(([url]) => url.includes("/preSign")));
    assert.match(probeRecords(h).at(-1), /flags=001000[?][?01]$/);
  }
});
test("verification aliases cannot hide an enabled or unrecognized requirement", async () => {
  for (const [values, reason] of [
    [{ ifNeedVcode: 0, ifNeedVCode: 1 }, "verification_required"],
    [{ ifNeedVcode: 1, ifNeedVCode: 0 }, "verification_required"],
    [{ ifNeedVcode: 0, ifNeedVCode: "unexpected" }, "requirements_unknown"],
    [{ ifNeedVcode: "unexpected", ifNeedVCode: 0 }, "requirements_unknown"],
    [{ ifNeedVcode: undefined, ifNeedVCode: undefined }, "requirements_unknown"],
  ]) {
    const h = harness({ challenge: values });
    assert.equal((await attendanceCheckin(h.ctx, selection)).reason, reason);
    assert.equal(h.calls.filter(([, init]) => init.method === "POST").length, 0);
  }
});
test("selected place cannot override facial, photo, validation or unknown requirements", async () => {
  for (const [challenge, reason] of [
    [{ openCheckFaceFlag: 1 }, "face_required"],
    [{ ifNeedVcode: 1 }, "verification_required"],
    [{ ifphoto: 1 }, "photo_required"],
    [{ ifNeedVcode: undefined }, "requirements_unknown"],
  ]) {
    const h = harness({ latestChallenge: challenge });
    assert.equal((await attendanceCheckin(h.ctx, selection)).reason, reason);
    assert.equal(h.calls.filter(([, i]) => i.method === "POST").length, 0);
  }
});
test("bad coordinates and unrecognized input fail before authentication or scanning", async () => {
  for (const invalid of [
    null,
    {},
    { ...location, latitude: NaN },
    { ...location, longitude: Infinity },
    { ...location, latitude: 91 },
    { ...location, longitude: -181 },
    { ...location, address: "  " },
    { ...location, coordinateSystem: "guessed" },
    { ...location, mockData: 0 },
  ]) {
    const h = harness();
    await assert.rejects(attendanceCheckin(h.ctx, { location: invalid }), { code: "input_invalid_request" });
    await assert.rejects(attendanceCheckin(h.ctx, { pageInput: JSON.stringify({ location: invalid }) }), {
      code: "input_invalid_request",
    });
    assert.equal(h.calls.length, 0);
  }
});
test("expired QR and preparation failure cannot send a check-in", async () => {
  for (const [options, reason] of [
    [{ elapsedBeforeSubmit: 31000 }, "qr_expired"],
    [{ preflightFailure: true }, "request_failed"],
  ]) {
    const h = harness(options);
    assert.equal((await attendanceCheckin(h.ctx)).reason, reason);
    assert.equal(h.calls.filter(([, i]) => i.method === "POST").length, 0);
  }
});
test("known remote rejection is explained but no final submission is retried", async () => {
  for (const [responseText, reason] of [
    ["checkFace_0123456789abcdef", "face_required"],
    ["[face]validation failed", "face_required"],
    ["validate_TOKEN", "verification_required"],
    ["不在定位范围", "location_rejected"],
    ["二维码已过期", "qr_expired"],
    ["签到失败", "submission_rejected"],
  ]) {
    const h = harness({ finalStatus: 0, responseText });
    assert.equal((await attendanceCheckin(h.ctx)).reason, reason);
    assert.equal(h.calls.filter(([, i]) => i.method === "POST").length, 1);
  }
  const h = harness({ finalReadFailure: true });
  assert.equal((await attendanceCheckin(h.ctx)).status, "unknown");
  assert.equal(h.calls.filter(([, i]) => i.method === "POST").length, 1);
});
test("page action input schema validates bounded action input", () => {
  const current = ajv.compile(
    JSON.parse(
      readFileSync(resolveContractPath("schema", "params.page.action.schema.json"), "utf8"),
    ),
  );
  assert.equal(current({}), false);
  assert.equal(current({ action: "checkin" }), true);
  assert.equal(current({ action: "checkin", input: '{"activity":"1"}' }), true);
  assert.equal(current({ action: "checkin", qr: QR }), false);
});
for (const key of ["ifopenAddress", "openCheckFaceFlag", "ifNeedVcode", "ifphoto"])
  test(`challenge ${key} prevents presign and submit`, async () => {
    const h = harness({ challenge: { [key]: 1 } });
    assert.equal((await attendanceCheckin(h.ctx)).status, "unsupported");
    assert.ok(!h.calls.some(([u, i]) => u.includes("preSign") || i.method === "POST"));
  });
test("scan cancel sends no attendance requests and parameters cannot inject QR", async () => {
  const h = harness({ cancel: true });
  assert.deepEqual(await attendanceCheckin(h.ctx), { status: "cancelled" });
  assert.equal(h.calls.length, 1);
  await assert.rejects(attendanceCheckin(h.ctx, { qr: QR }));
});
test("logout removes only the platform account", async () => {
  const h = harness();
  assert.equal((await messagesSession(h.ctx)).status, "authenticated");
  validate("messages.session", await messagesSession(h.ctx, { operation: "logout" }));
  assert.equal(h.records.get("other"), "OTHER");
  await assert.rejects(messagesList(h.ctx), { code: "authentication_required" });
});
test("login survives an asynchronous redirect and verifies the service account", async () => {
  const h = harness();
  let navigating = true;
  const finished = setTimeout(() => {
    navigating = false;
  }, 50);
  h.ctx.browser = {
    setCookies: async (_, cookies) => assert.deepEqual(cookies, []),
    open: async () => {},
    evaluate: async () => {
      if (navigating) throw new Error("browser_not_loaded");
      return true;
    },
    cookies: async () => [{ name: "SESSION", value: "SYNTHETIC", path: "/", isSecure: true }],
  };
  try {
    assert.equal((await messagesSession(h.ctx, { operation: "login" })).status, "authenticated");
    assert.ok(h.calls.some(([url]) => url === ACCOUNT_URL));
    assert.equal(h.records.get("other"), "OTHER");
  } finally {
    clearTimeout(finished);
  }
});
test("cancelled login preserves the previous platform and unrelated account", async () => {
  const h = harness();
  const before = [...h.records];
  h.ctx.browser = {
    setCookies: async () => {},
    open: async () => {},
    evaluate: async () => {
      throw new Error("browser_closed");
    },
  };
  await assert.rejects(messagesSession(h.ctx, { operation: "login" }), /browser_closed/);
  assert.deepEqual([...h.records], before);
  assert.equal(h.calls.length, 0);
});
test("protobuf codec keeps uint64 exact, processes all metadata, skips private ACK", () => {
  const result = incoming(batch());
  assert.deepEqual(
    result.items.map((i) => i.id),
    ["9007199254740993", "9007199254740995"],
  );
  assert.equal(result.replies.length, 2);
  assert.equal(one(sub(decode(result.replies[0]), 9), 2), 9007199254740993n);
  assert.equal(incoming(batch({ privateMessage: true })).replies.length, 0);
  assert.throws(() => incoming(provision(401)), { code: "authentication_required" });
  assert.throws(() => decode(Uint8Array.from([10, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255])));
});
test("messages use finite authenticated window, no private data cached, socket closes", async () => {
  const h = harness();
  const events = [provision(), batch(), null];
  const sent = [];
  let closed = 0;
  h.ctx.websocket = {
    open: async () => {},
    send: async (b) => sent.push(b),
    receive: async () => events.shift(),
    close: async () => closed++,
  };
  const result = await messagesList(h.ctx);
  validate("messages.list", result);
  assert.equal(result.items.length, 2);
  assert.equal(result.coverage, "window");
  assert.equal(closed, 1);
  assert.equal(sent.length, 3);
  assert.equal(str(decode(sent[0]), 3), "$t$SYNTHETIC_TOKEN");
  assert.ok(!h.records.get("chaoxing").includes("SYNTHETIC_TOKEN"));
  assert.ok(!h.records.get("chaoxing").includes("Synthetic message"));
});
test("failed login or messages before provision are errors, never a fake empty inbox", async () => {
  for (const bytes of [provision(403), batch()]) {
    const h = harness();
    let closed = false;
    h.ctx.websocket = {
      open: async () => {},
      send: async () => {},
      receive: async () => bytes,
      close: async () => {
        closed = true;
      },
    };
    await assert.rejects(messagesList(h.ctx));
    assert.equal(closed, true);
  }
});
test("login packet binds token and platform tid, not school credentials", () => {
  const packet = decode(loginPacket({ tid: "123456", token: "SYNTHETIC" }, 42));
  assert.equal(str(sub(packet, 2), 2), "123456");
  assert.equal(str(packet, 3), "$t$SYNTHETIC");
});

test("protocol client identifier matches independent AES-ECB/PKCS7 vector", () => {
  const id = "123456";
  const digest = createHash("md5").update(id).digest("hex");
  const cipher = createCipheriv("aes-128-ecb", Buffer.from("QrCbNY@MuK1X8HGw"), null);
  const expected = Buffer.concat([cipher.update(digest), cipher.final()]).toString("base64");
  assert.deepEqual(clientIdentity(id), { clientId: digest, deviceCode: expected });
});

test("SDK23 login captures through the generic interaction and verifies the target account", async () => {
  const h = harness();
  let interactions = 0;
  h.ctx.browser = {
    setCookies: async () => {},
    interact: async (options) => {
      interactions++;
      assert.ok(options.url.startsWith("https://passport2.chaoxing.com/login?"));
      assert.deepEqual(options.origins, ["https://learn.chaoxing.com"]);
      return {
        status: "completed",
        value: null,
        cookies: options.cookieUrls.map((url) => ({ url, cookies: [] })),
      };
    },
  };
  assert.equal((await messagesSession(h.ctx, { operation: "login" })).status, "authenticated");
  assert.equal(interactions, 1);
  assert.equal(h.calls.filter(([url]) => url === ACCOUNT_URL).length, 1);
});

test("SDK23 closing the login page does not claim authentication or submit again", async () => {
  const h = harness();
  h.ctx.browser = {
    setCookies: async () => {},
    interact: async () => ({ status: "closed", value: null, cookies: [] }),
  };
  await assert.rejects(messagesSession(h.ctx, { operation: "login" }), { code: "input_cancelled" });
  assert.equal(h.calls.length, 0);
});

test("SDK23 page completion with failed native proof preserves previous credentials", async () => {
  const h = harness();
  const before = [...h.records];
  h.ctx.browser = {
    setCookies: async () => {},
    interact: async (options) => ({
      status: "completed",
      value: null,
      cookies: options.cookieUrls.map((url) => ({ url, cookies: [] })),
    }),
  };
  h.ctx.fetch = async () => {
    throw new Error("SYNTHETIC_PROOF_FAILURE");
  };
  await assert.rejects(messagesSession(h.ctx, { operation: "login" }));
  assert.deepEqual([...h.records], before);
});

const challengeReply = "validate_" + "a".repeat(32);
function captchaHarness(options = {}) {
  const h = harness({ challenge: { ifNeedVCode: 1 }, responses: [challengeReply, "success"], ...options });
  h.interactions = [];
  h.ctx.browser = {
    interact: async (options) => {
      h.interactions.push(options);
      return { status: "completed", value: "SYNTHETIC_VALIDATION", cookies: [] };
    },
  };
  return h;
}
const signPosts = (h) => h.calls.filter(([url]) => url.includes("/stuSignajax"));
test("manual challenge has one continuation and only independent attendance confirms", async () => {
  const h = captchaHarness();
  assert.equal((await attendanceCheckin(h.ctx)).status, "succeeded");
  assert.equal(h.interactions.length, 1);
  const posts = signPosts(h);
  assert.equal(posts.length, 2);
  assert.equal(new URLSearchParams(posts[0][1].body).has("validate"), false);
  const body = new URLSearchParams(posts[1][1].body);
  assert.equal(body.get("enc2"), "a".repeat(32));
  assert.equal(body.get("validate"), "SYNTHETIC_VALIDATION");
  const logs = JSON.stringify(h.logs);
  for (const secret of ["SYNTHETIC_VALIDATION", "a".repeat(32), QR]) assert.ok(!logs.includes(secret));
  assert.equal(h.calls.filter(([url]) => url === ACCOUNT_URL).length, 2);
});
test("challenge close, timeout and malformed token cannot continue", async () => {
  for (const reply of [
    { status: "closed" },
    { status: "timedOut" },
    { status: "completed", value: "" },
    { status: "completed", value: { validate: "token" } },
    { status: "completed", value: "TOKEN\nSECRET" },
  ]) {
    const h = captchaHarness();
    h.ctx.browser.interact = async () => reply;
    const result = await attendanceCheckin(h.ctx);
    assert.equal(result.status, reply.status === "closed" ? "cancelled" : "unsupported");
    assert.equal(signPosts(h).length, 1);
  }
});
test("ambiguous or lost initial response cannot open a challenge", async () => {
  for (const options of [
    { postFailure: true },
    { finalReadFailure: true },
    ...["validate_TOKEN", challengeReply + "suffix", "prefix" + challengeReply, "", "success"].map((r) => ({
      responses: [r],
    })),
  ]) {
    const h = captchaHarness({ finalStatus: 0, ...options });
    await attendanceCheckin(h.ctx);
    assert.equal(h.interactions.length, 0);
    assert.equal(signPosts(h).length, 1);
  }
});
test("a second challenge never loops; lost continuation never retries", async () => {
  for (const response of [challengeReply, "unrecognized", "success"]) {
    const h = captchaHarness({ responses: [challengeReply, response], finalStatus: 0 });
    const result = await attendanceCheckin(h.ctx);
    assert.equal(result.status, response === challengeReply ? "unsupported" : "unknown");
    assert.equal(h.interactions.length, 1);
    assert.equal(signPosts(h).length, 2);
  }
  const h = captchaHarness({ finalStatus: 0 });
  const fetch = h.ctx.fetch;
  let posts = 0;
  h.ctx.fetch = async (url, init) => {
    if (url.includes("stuSignajax") && ++posts === 2) throw new Error("LOST");
    return fetch(url, init);
  };
  assert.equal((await attendanceCheckin(h.ctx)).status, "unknown");
  assert.equal(posts, 2);
});
test("long manual verification requires a fresh QR for the same activity", async () => {
  for (const scan of [null, QR.replace("id=12345678901234567890", "id=999"), QR]) {
    const h = captchaHarness();
    h.ctx.browser.interact = async () => {
      h.advance(40000);
      h.ctx.ui.scanQRCode = async () => (scan ? { text: scan } : null);
      return { status: "completed", value: "SYNTHETIC_VALIDATION" };
    };
    const result = await attendanceCheckin(h.ctx);
    assert.equal(result.status, scan === QR ? "succeeded" : scan === null ? "cancelled" : "rejected");
    assert.equal(signPosts(h).length, scan === QR ? 2 : 1);
  }
});
test("account change, new requirements or ended activity stop continuation", async () => {
  for (const change of ["account", "face", "location", "ended", "cancel"]) {
    const h = captchaHarness();
    const fetch = h.ctx.fetch;
    h.ctx.browser.interact = async () => {
      if (change === "cancel") throw Object.assign(new Error("cancel"), { code: "invocation_cancelled" });
      h.ctx.fetch = async (url, init) => {
        const response = await fetch(url, init);
        if (url === ACCOUNT_URL && change === "account")
          return {
            ...response,
            text: async () =>
              JSON.stringify({ msg: { puid: 999, uid: 456, fid: 789, hxToken: "SYNTHETIC" } }),
          };
        if (url.includes("getPPTActiveInfo") || url.includes("getActive")) {
          const data = JSON.parse(await response.text());
          const info = data.data ?? data;
          if (change === "ended") info.status = 0;
          else
            info.content = {
              ...flags,
              ...(change === "face" ? { openCheckFaceFlag: 1 } : { ifopenAddress: 1 }),
            };
          return { ...response, text: async () => JSON.stringify(data) };
        }
        return response;
      };
      return { status: "completed", value: "SYNTHETIC_VALIDATION" };
    };
    if (["account", "cancel"].includes(change))
      await assert.rejects(attendanceCheckin(h.ctx), {
        code: change === "account" ? "authentication_required" : "invocation_cancelled",
      });
    else assert.ok(["unsupported", "ended"].includes((await attendanceCheckin(h.ctx)).status));
    assert.equal(signPosts(h).length, 1);
  }
});
