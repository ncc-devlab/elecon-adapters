/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { encodeForm, parseUrl } from "elecon:net";
import { chaoxingClient, MOBILE, probe as probeAccount } from "./account.js";
import { attended } from "./attendance_status.js";
import { checkinCaptcha } from "./checkin_captcha.js";
import { clientIdentity } from "./client_identity.js";
import { checkinDeviceCodeSetting, checkinPreferencesDataset } from "./datasets.js";
import { normalizePlace, placeHasCoordinates, toBd09 } from "./places.js";
import { remoteId, requireParams, serviceError } from "./service_session.js";

export { checkinDeviceCodeSetting, checkinPreferencesDataset };

// Compatibility profile validated with the school service, not a handset
// fingerprint or the package release version. Keep it local to check-in HTTP.
const CHECKIN_USER_AGENT =
  "Elecon/0.14.0 com.chaoxing.mobile.xuezaixidian/ChaoXingStudy_1000149_6.3.7_android_phone_6005_249";
function checkinContext(ctx) {
  return {
    ...ctx,
    fetch: (url, init) =>
      ctx.fetch(
        url,
        url.startsWith(`${MOBILE}/`)
          ? { ...init, headers: { ...init?.headers, "User-Agent": CHECKIN_USER_AGENT } }
          : init,
      ),
  };
}

export function parseCheckinQr(text) {
  if (typeof text !== "string" || text.length > 4096) throw serviceError("input_invalid_request");
  let url;
  try {
    url = parseUrl(text);
  } catch {
    throw serviceError("input_invalid_request");
  }
  if (
    !["https://mobilelearn.chaoxing.com", "http://mobilelearn.chaoxing.com"].includes(url.origin) ||
    url.path !== "/widget/sign/e" ||
    url.hash
  )
    throw serviceError("input_invalid_request");
  const values = {};
  try {
    for (const pair of url.query.slice(1).split("&")) {
      const index = pair.indexOf("=");
      if (index < 0) throw new Error();
      const key = decodeURIComponent(pair.slice(0, index));
      const value = decodeURIComponent(pair.slice(index + 1));
      // Current service QR links also carry STRATEGY_PARA=id alongside
      // DB_STRATEGY=PRIMARY_KEY. These are page-routing hints only: the request
      // flow below uses the validated id/enc and fixed endpoints, never a
      // caller-selected strategy or query forwarded from the QR.
      if (
        !["id", "enc", "c", "qrCode", "DB_STRATEGY", "STRATEGY_PARA"].includes(key) ||
        Object.keys(values).includes(key)
      )
        throw new Error();
      values[key] = value;
    }
  } catch {
    throw serviceError("input_invalid_request");
  }
  if (!/^[1-9][0-9]{0,39}$/.test(values.id ?? "") || !/^[0-9a-fA-F]{32}$/.test(values.enc ?? ""))
    throw serviceError("input_invalid_request");
  return { id: values.id, enc: values.enc };
}
function contentObject(value) {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
const flag = (value) => ([0, "0", false].includes(value) ? 0 : [1, "1", true].includes(value) ? 1 : null);
// getPPTActiveInfo exposes this switch at the top level on some activities.
function activityRequirements(info) {
  const content = contentObject(info.content);
  if (!content || !Object.hasOwn(info, "openCheckFaceFlag")) return content;
  const outer = flag(info.openCheckFaceFlag);
  const inner = flag(content.openCheckFaceFlag);
  if (outer === 1 || inner === 1) return { ...content, openCheckFaceFlag: 1 };
  if (!Object.hasOwn(content, "openCheckFaceFlag"))
    return { ...content, openCheckFaceFlag: info.openCheckFaceFlag };
  if (outer === 0) return content;
  return { ...content, openCheckFaceFlag: info.openCheckFaceFlag };
}
function verificationFlag(content) {
  // The service uses ifNeedVCode; older payloads use ifNeedVcode. An enabled
  // alias always requires verification, and malformed/missing flags stay unknown.
  const values = ["ifNeedVCode", "ifNeedVcode"]
    .filter((key) => content?.[key] !== undefined)
    .map((key) => flag(content[key]));
  if (values.includes(1)) return 1;
  return values.length && values.every((value) => value === 0) ? 0 : null;
}
function requirement(content, canVerify = false, { allowLocation = false } = {}) {
  if (!content) return "requirements_unknown";
  if (flag(content.openCheckFaceFlag) === 1) return "face_required";
  const verification = verificationFlag(content);
  if (verification === 1 && !canVerify) return "verification_required";
  if (
    ["ifphoto", "photo", "ifNeedPhoto", "isPhoto"].some((k) => content[k] != null && flag(content[k]) !== 0)
  )
    return "photo_required";
  if (verification === null || ["ifopenAddress", "openCheckFaceFlag"].some((k) => flag(content[k]) === null))
    return "requirements_unknown";
  if (flag(content.ifopenAddress) === 1 && !allowLocation) return "location_required";
  return null;
}
const urlFor = (path, params) => `${MOBILE}${path}?${encodeForm(params)}`;
// Older QR check-in responses omitted activeType. A checkout always uses
// the scanned child id; signInId identifies its parent, never a submit target.
function qrActivity(info, id) {
  if (info.id != null && remoteId(info.id) !== id) throw serviceError();
  if (![2, "2"].includes(info.otherId)) return null;
  if (info.activeType === undefined || [2, "2"].includes(info.activeType)) return "checkin";
  if ([74, "74"].includes(info.activeType)) {
    const parent = remoteId(contentObject(info.content)?.signInId);
    if (parent !== id) return "checkout";
  }
  return null;
}
function activityEnded(info) {
  if (!info || ![0, 1, 2, "0", "1", "2"].includes(info.status)) throw serviceError();
  if (info.isdelete !== undefined && flag(info.isdelete) === null) throw serviceError();
  // Documented type 74 responses can omit isdelete. Legacy check-ins
  // require the explicit deletion flag used by their preflight.
  if (info.isdelete === undefined && ![74, "74"].includes(info.activeType)) throw serviceError();
  return String(info.status) !== "1" || flag(info.isdelete) === 1;
}
// The probe accepts only script-owned stage/event names and normalized values.
// It never emits response text, URLs, IDs, credentials, QR data or coordinates.
function checkinProbe(ctx) {
  const stages = [
    "input",
    "authentication",
    "scan",
    "qr_validation",
    "attendance_before",
    "activity",
    "class_detail",
    "analysis",
    "analysis_confirm",
    "presign",
    "attendance_after_presign",
    "activity_recheck",
    "submission",
    "verification",
    "captcha",
    "challenge_recheck",
  ];
  let stage = "input";
  const bits = ["?", "?", "?", "?", "0", "0", "?", "?"];
  const started = ctx.now();
  const record = (event, fields = {}) => {
    try {
      const elapsedMs = Math.min(120000, Math.max(0, Math.trunc(ctx.now() - started)));
      if (event === "requirements") {
        for (const [i, key] of ["location", "face", "verification", "photo"].entries())
          bits[i] = fields[key] == null ? "?" : fields[key] ? "1" : "0";
      }
      if (event === "selection") bits[4] = fields.location ? "1" : "0";
      if (event === "start" && stage === "submission") bits[5] = "1";
      if (event === "attendance") bits[6] = fields.confirmed ? "1" : "0";
      if (event === "result" && ["confirmed", "already"].includes(fields.status)) bits[6] = "1";
      if (event === "response") bits[7] = fields.kind === "unrecognized" ? "0" : "1";
      const outcome =
        event === "start"
          ? "begin"
          : event === "failure"
            ? "failed"
            : event === "http"
              ? fields.status >= 200 && fields.status < 300
                ? "ok"
                : "failed"
              : event === "result"
                ? ["confirmed", "already"].includes(fields.status)
                  ? "ok"
                  : fields.status === "cancelled"
                    ? "skipped"
                    : fields.status === "unknown"
                      ? "unknown"
                      : "failed"
                : (event === "response" && fields.kind === "unrecognized") ||
                    (event === "attendance" && !fields.confirmed)
                  ? "unknown"
                  : "ok";
      // Production logs accept this bounded, host-validated numeric grammar.
      // The descriptive line stays in the existing debug-only script channel.
      ctx.log?.(
        "info",
        `probe/1 stage=${stages.indexOf(stage) + 1} event=${outcome} http=${event === "http" ? (fields.status ?? 0) : 0} ms=${elapsedMs} flags=${bits.join("")}`,
      );
      // Keep normal start/HTTP events to one line so the final verification
      // survives the host's 100-line budget even with allowed redirects.
      if (["failure", "requirements", "response", "result"].includes(event))
        ctx.log?.("info", "checkin_probe " + JSON.stringify({ v: 1, stage, event, elapsedMs, ...fields }));
    } catch {
      // Logging must never affect whether a submitted command is delivered,
      // retried, or independently confirmed, including a full host log budget.
    }
  };
  const failure = (error) => {
    const allowed = [
      "authentication_required",
      "input_invalid_request",
      "input_unavailable",
      "source_response_invalid",
      "network_denied",
      "invocation_cancelled",
      "request_timeout",
    ];
    record("failure", { code: allowed.includes(error?.code) ? error.code : "request_failed" });
  };
  return {
    record,
    failure,
    enter(name) {
      stage = name;
      record("start");
    },
    requirements(content) {
      if (flag(content?.openCheckFaceFlag) === null) {
        // Stages 17-19 distinguish absent, null and unsupported without logging the value.
        const category =
          !content || !Object.hasOwn(content, "openCheckFaceFlag")
            ? 17
            : content.openCheckFaceFlag === null
              ? 18
              : 19;
        try {
          ctx.log?.("info", `probe/1 stage=${category} event=unknown http=0 ms=0 flags=${bits.join("")}`);
        } catch {
          /* Diagnostics do not change the outcome. */
        }
      }
      record("requirements", {
        location: flag(content?.ifopenAddress),
        face: flag(content?.openCheckFaceFlag),
        verification: verificationFlag(content),
        photo: ["ifphoto", "photo", "ifNeedPhoto", "isPhoto"].some(
          (k) => content?.[k] != null && flag(content[k]) !== 0,
        ),
      });
    },
    context: {
      ...ctx,
      fetch: async (...args) => {
        try {
          const response = await ctx.fetch(...args);
          record("http", {
            status:
              Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
                ? response.status
                : null,
          });
          return response;
        } catch (error) {
          failure(error);
          throw error;
        }
      },
    },
  };
}
// The page accepts either a plain room label or a structured fixed place (with
// optional coordinates). The script auto-detects check-in vs check-out from QR.
function pageSelection(params) {
  requireParams(params, ["action", "input"]);
  if (params.action !== "checkin") throw serviceError("input_invalid_request");
  let draft = {};
  if (params.input !== undefined && params.input !== "") {
    if (typeof params.input !== "string" || params.input.length > 8192)
      throw serviceError("input_invalid_request");
    try {
      draft = JSON.parse(params.input);
    } catch {
      throw serviceError("input_invalid_request");
    }
  }
  requireParams(draft, ["kind", "placeLabel", "place"]);
  const { kind = "auto", placeLabel = "", place: rawPlace } = draft;
  if (
    kind !== "auto" ||
    typeof placeLabel !== "string" ||
    placeLabel.length > 100 ||
    /\p{Cc}/u.test(placeLabel)
  )
    throw serviceError("input_invalid_request");
  let place = null;
  if (rawPlace !== undefined && rawPlace !== null) {
    place = normalizePlace(rawPlace);
    if (!place) throw serviceError("input_invalid_request");
  }
  return {
    placeLabel: (place?.address || place?.label || placeLabel).trim(),
    place,
  };
}

async function resolveDeviceCode(ctx, accountId) {
  try {
    if (ctx.storage?.open) {
      const saved = await checkinPreferencesDataset.open(ctx).get("checkinDeviceCode");
      if (
        typeof saved === "string" &&
        saved.trim().length > 0 &&
        new TextEncoder().encode(saved).length <= 1024 &&
        !/\p{Cc}/u.test(saved)
      ) {
        return saved.trim();
      }
    }
  } catch {
    /* Optional saved device code falls back to the deterministic derived code. */
  }
  return clientIdentity(accountId).deviceCode;
}

// Fixed user-selected/saved place takes priority (zero location permission).
// Only falls back to on-demand system location when the activity requires it
// and no fixed coordinates were supplied.
async function resolveActivityLocation(ctx, page, fallbackAddress) {
  if (placeHasCoordinates(page.place)) {
    const bd = toBd09(page.place.latitude, page.place.longitude, page.place.coordSystem ?? "bd09");
    if (!bd) return { status: "missing" };
    return {
      status: "ok",
      location: {
        latitude: bd.latitude,
        longitude: bd.longitude,
        address: (page.place.address || page.place.label || fallbackAddress || "").trim(),
      },
    };
  }
  if (typeof ctx.ui?.getCurrentPosition !== "function") return { status: "missing" };
  try {
    const pos = await ctx.ui.getCurrentPosition();
    if (!pos) return { status: "cancelled" };
    const bd = toBd09(pos.latitude, pos.longitude, "wgs84");
    if (!bd) return { status: "missing" };
    return {
      status: "ok",
      location: {
        latitude: bd.latitude,
        longitude: bd.longitude,
        address: (page.placeLabel || fallbackAddress || "").trim(),
      },
    };
  } catch (error) {
    if (error?.code === "invocation_cancelled") throw error;
    return { status: "missing" };
  }
}

export async function runCheckinPageAction(ctx, params = {}) {
  const probe = checkinProbe(checkinContext(ctx));
  // Authentication is explicit; no surprise account switching or login retry
  // after scanning a short-lived ticket. Probe the pre-scan failure path too.
  let page, client, account, activity;
  try {
    probe.enter("input");
    page = pageSelection(params);
    probe.record("selection", { location: placeHasCoordinates(page.place) });
    probe.enter("authentication");
    ({ client, account } = await chaoxingClient(probe.context));
    probe.enter("scan");
    if (!ctx.ui?.scanQRCode) throw serviceError("input_unavailable");
    const scan = await ctx.ui.scanQRCode();
    if (!scan) {
      probe.record("result", { status: "cancelled" });
      return { status: "cancelled" };
    }
    probe.enter("qr_validation");
    try {
      activity = parseCheckinQr(scan.text);
    } catch (error) {
      probe.failure(error);
      probe.record("result", { status: "rejected", reason: "invalid_qr" });
      return { status: "rejected", reason: "invalid_qr" };
    }
  } catch (error) {
    probe.failure(error);
    throw error;
  }
  const result = (status, reason) => {
    probe.record("result", { status, ...(reason ? { reason } : {}) });
    return {
      status: status === "confirmed" ? "succeeded" : status,
      referenceId: activity.id,
      ...(reason ? { reason } : {}),
    };
  };
  try {
    return await submitScanned(ctx, client, account, activity, page, result, probe);
  } catch (error) {
    probe.failure(error);
    if (["authentication_required", "invocation_cancelled"].includes(error?.code)) throw error;
    return result("rejected", "request_failed");
  }
}

export const checkinPageAction = runCheckinPageAction;
async function submitScanned(ctx, client, account, activity, page, result, probe) {
  let scanTime = ctx.now();
  const canVerify = typeof ctx.browser?.interact === "function";
  probe.enter("attendance_before");
  if (await attended(client, activity.id)) return result("already");
  probe.enter("activity");
  const info = (await client.json(urlFor("/v2/apis/active/getPPTActiveInfo", { activeId: activity.id })))
    ?.data;
  if (activityEnded(info)) return result("ended");
  const kind = qrActivity(info, activity.id);
  if (!kind) return result("unsupported", "activity_unsupported");
  const content = activityRequirements(info);
  probe.requirements(content);
  const reason = requirement(content, canVerify, { allowLocation: true });
  if (reason) return result("unsupported", reason);
  let resolvedLocation = null;
  if (flag(content.ifopenAddress) === 1) {
    const fallbackAddress = typeof info.locationText === "string" ? info.locationText : "";
    const resolved = await resolveActivityLocation(ctx, page, fallbackAddress);
    if (resolved.status === "cancelled") return result("cancelled");
    if (resolved.status !== "ok") return result("unsupported", "location_required");
    resolvedLocation = resolved.location;
    probe.record("selection", { location: true });
  }
  probe.enter("class_detail");
  const classId = remoteId(info.clazzid);
  const detail = (await client.json(urlFor("/v2/apis/class/getClassDetail", { classId, courseId: "" })))
    ?.data;
  const courseId = remoteId(detail?.courseid);
  probe.enter("analysis");
  const analysis = await client.text(
    urlFor("/pptSign/analysis", { vs: 1, DB_STRATEGY: "RANDOM", aid: activity.id }),
  );
  const code = /\b([0-9a-f]{32})\b/i.exec(analysis)?.[1];
  probe.record("response", { kind: code ? "analysis_code" : "unrecognized" });
  if (!code) throw serviceError();
  probe.enter("analysis_confirm");
  const analysisResult = (
    await client.text(urlFor("/pptSign/analysis2", { code, DB_STRATEGY: "RANDOM" }))
  ).trim();
  probe.record("response", { kind: analysisResult === "success" ? "success" : "unrecognized" });
  if (analysisResult !== "success") throw serviceError();
  const preSign = urlFor("/newsign/preSign", {
    general: 1,
    sys: 1,
    ls: 1,
    appType: 15,
    ut: "s",
    classId,
    courseId,
    uid: account.id,
    tid: account.tid,
    activePrimaryId: activity.id,
  });
  probe.enter("presign");
  const preSignPage = await client.text(preSign);
  probe.record("response", { kind: /zsign_success/.test(preSignPage) ? "already_hint" : "unrecognized" });
  probe.enter("attendance_after_presign");
  if (await attended(client, activity.id)) return result("already");
  probe.enter("activity_recheck");
  const latest = await client.json(urlFor("/ppt/renwuAPI/getActive", { aid: activity.id }));
  // Unlike getPPTActiveInfo.otherId, this endpoint names the activity type courseId.
  if (remoteId(latest.classId) !== classId || Number(latest.courseId) !== 2)
    return result("unsupported", "activity_unsupported");
  const latestContent = contentObject(latest.content);
  probe.requirements(latestContent);
  const latestReason = requirement(latestContent, canVerify, { allowLocation: true });
  if (latestReason) return result("unsupported", latestReason);
  const needsLocation = flag(latestContent.ifopenAddress) === 1;
  if (needsLocation && !resolvedLocation) {
    const fallbackAddress =
      typeof latestContent.locationText === "string"
        ? latestContent.locationText
        : typeof info.locationText === "string"
          ? info.locationText
          : "";
    const resolved = await resolveActivityLocation(ctx, page, fallbackAddress);
    if (resolved.status === "cancelled") return result("cancelled");
    if (resolved.status !== "ok") return result("unsupported", "location_required");
    resolvedLocation = resolved.location;
    probe.record("selection", { location: true });
  }
  if (ctx.now() - scanTime > 30000) return result("rejected", "qr_expired");
  const deviceCode = await resolveDeviceCode(ctx, account.id);
  const locationJson =
    needsLocation && resolvedLocation
      ? JSON.stringify({
          result: 1,
          address: resolvedLocation.address,
          longitude: resolvedLocation.longitude,
          latitude: resolvedLocation.latitude,
          mockData: { probability: 0, strategy: "" },
        })
      : null;
  const fields = {
    name: account.label,
    uid: account.id,
    fid: account.fid,
    appType: 15,
    ifCFP: 0,
    currentFaceId: "",
    clientip: "",
    courseId,
    ...(kind === "checkout"
      ? {
          latitude: "-1",
          longitude: "-1",
          ...(locationJson ? { location: locationJson, locationResult: locationJson } : {}),
        }
      : {
          latitude: "-1",
          longitude: "-1",
          address: locationJson ? resolvedLocation.address : page.placeLabel,
          ...(locationJson ? { location: locationJson, locationResult: locationJson } : { ifTiJiao: 0 }),
        }),
    vpProbability: locationJson ? "0" : "",
    vpStrategy: "",
    activeId: activity.id,
    enc: activity.enc,
    deviceCode,
  };
  // A transport failure is never a challenge. Only a complete, exact protocol
  // response plus an independent negative attendance permits one continuation.
  const submit = async () => {
    probe.enter("submission");
    try {
      const response = (
        await client.text(`${MOBILE}/pptSign/stuSignajax`, {
          method: "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Requested-With": "XMLHttpRequest",
            Referer: preSign,
          },
          body: encodeForm(fields),
        })
      ).trim();
      const kind = submissionResponse(response);
      probe.record("response", { kind, shape: submissionShape(response) });
      return { kind, challenge: /^validate_([0-9a-fA-F]{32})$/.exec(response)?.[1] };
    } catch (error) {
      probe.failure(error);
      if (error?.code === "invocation_cancelled") throw error;
      return { kind: "empty" };
    }
  };
  const verify = async () => {
    probe.enter("verification");
    try {
      const confirmed = await attended(client, activity.id);
      probe.record("attendance", { confirmed });
      return confirmed;
    } catch (error) {
      probe.failure(error);
      if (error?.code === "invocation_cancelled") throw error;
      return null;
    }
  };
  let response = await submit();
  let confirmed = await verify();
  if (confirmed) return result("confirmed");
  if (confirmed === null) return result("unknown");
  if (response.challenge && canVerify) {
    probe.enter("captcha");
    const challenge = await checkinCaptcha(ctx);
    if (challenge.status === "cancelled") return result("cancelled");
    if (challenge.status !== "completed") return result("unsupported", "verification_required");
    // No account cookies, location or QR entered the CAPTCHA document. Validate
    // the original native session again before using its ephemeral result.
    probe.enter("challenge_recheck");
    const currentAccount = await probeAccount(client);
    if (!currentAccount || currentAccount.id !== account.id) throw serviceError("authentication_required");
    if (await attended(client, activity.id)) return result("already");
    const current = (await client.json(urlFor("/v2/apis/active/getPPTActiveInfo", { activeId: activity.id })))
      ?.data;
    if (activityEnded(current)) return result("ended");
    if (remoteId(current.clazzid) !== classId || qrActivity(current, activity.id) !== kind)
      return result("unsupported", "activity_unsupported");
    const currentReason = requirement(activityRequirements(current), true, {
      allowLocation: Boolean(resolvedLocation),
    });
    if (currentReason) return result("unsupported", currentReason);
    if (ctx.now() - scanTime > 30000) {
      const scan = await ctx.ui.scanQRCode();
      if (!scan) return result("cancelled");
      let fresh;
      try {
        fresh = parseCheckinQr(scan.text);
      } catch {
        return result("rejected", "invalid_qr");
      }
      if (fresh.id !== activity.id) return result("rejected", "qr_expired");
      fields.enc = fresh.enc;
      scanTime = ctx.now();
    }
    const recheck = await client.json(urlFor("/ppt/renwuAPI/getActive", { aid: activity.id }));
    if (remoteId(recheck.classId) !== classId || Number(recheck.courseId) !== 2)
      return result("unsupported", "activity_unsupported");
    const recheckContent = contentObject(recheck.content);
    const recheckReason = requirement(recheckContent, true, {
      allowLocation: Boolean(resolvedLocation),
    });
    if (recheckReason) return result("unsupported", recheckReason);
    // Location semantics changing mid-challenge require a fresh user operation.
    if (flag(recheckContent.ifopenAddress) !== flag(latestContent.ifopenAddress))
      return result("unsupported", "requirements_unknown");
    if (ctx.now() - scanTime > 30000) return result("rejected", "qr_expired");
    fields.enc2 = response.challenge;
    fields.validate = challenge.token;
    response = await submit(); // Exactly one continuation; never loop.
    confirmed = await verify();
    if (confirmed) return result("confirmed");
    if (confirmed === null) return result("unknown");
  }
  const responseKind = response.kind;
  if (["verification_required", "face_required"].includes(responseKind))
    return result("unsupported", responseKind);
  if (["location_rejected", "qr_expired", "submission_rejected"].includes(responseKind))
    return result("rejected", responseKind);
  if (responseKind === "ended") return result("ended");
  return result("unknown");
}

// Bounded classifications are useful even when the remote body contains tokens,
// account names or location strings; none of that text enters the diagnostic.
function submissionResponse(response) {
  if (response === "success") return "success";
  if (!response) return "empty";
  if (/validate|验证码/.test(response)) return "verification_required";
  if (/^checkFace_[A-Za-z0-9_-]+$/.test(response) || /^\[face\]/.test(response) || /人脸/.test(response))
    return "face_required";
  if (/定位|位置|范围|errorLocation/i.test(response)) return "location_rejected";
  if (/二维码.*(过期|失效)|重新扫描|enc.*(invalid|expired)/i.test(response)) return "qr_expired";
  if (["签到已结束", "活动已结束"].includes(response)) return "ended";
  if (response === "签到失败") return "submission_rejected";
  return "unrecognized";
}

// Diagnostics only: distinguish protocol tokens from a gateway/login document
// without logging response text, sizes, IDs or tokens. This must not authorize
// a challenge, retry, rejection or success; those still use the original body
// and the independent attendance query above.
function submissionShape(response) {
  if (!response) return "empty";
  if (/^validate_[0-9a-fA-F]{32}$/.test(response)) return "challenge";
  if (response === "success") return "success";
  if (response === "error") return "error_token";
  if (response === "fail" || response === "failed") return "failure_token";
  if (response === "您已签到过了") return "already_message";
  if (response.includes("同一设备不允许重复签到")) return "device_message";
  if (/^(?:<!doctype\s+html\b|<html\b)/i.test(response)) return "html_document";
  try {
    const value = JSON.parse(response);
    if (typeof value === "string") return "json_string";
    if (value && typeof value === "object") return Array.isArray(value) ? "json_array" : "json_object";
    return "json_scalar";
  } catch {
    return "text";
  }
}
