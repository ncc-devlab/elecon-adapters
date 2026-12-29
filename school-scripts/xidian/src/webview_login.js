// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// ADR-034 §3/§5, ADR-035 §2/§3: the official page owns primary authentication.
// Harvest verified SSO independently; business requests never render app HTML.
import { errors } from "@elecon/sdk";
import { IDS_ACCOUNT_URLS, inspectLoginPage, restore } from "./browser_login.js";
import { failure } from "./errors.js";
import {
  normalizeIdsFingerprint,
  normalizeIdsUserAgent,
  publishIdsSession,
  readHttpDevice,
  saveHttpDevice,
  verifyIdsWithClient,
} from "./ids_verification.js";
import { IDS_ACCOUNT_DISABLED, IDS_PASSWORD_REJECTED } from "./login_fields.js";
import {
  createClient,
  isPrimaryLoginPage,
  parseUrl,
  readSession,
  replaceBrowserCookiesForUrl,
  saveSession,
} from "./session.js";

const IDS_LOGIN = "https://ids.xidian.edu.cn/authserver/login";
const TARGETS = {
  ehall: {
    origin: "https://ehall.xidian.edu.cn",
    service: "https://ehall.xidian.edu.cn/appShow?appId=4770397878132218",
    probe: "/jwapp/sys/wdkb/modules/jshkcb/dqxnxq.do",
  },
  yjspt: {
    origin: "https://yjspt.xidian.edu.cn",
    service: "https://yjspt.xidian.edu.cn/",
    probe: "/gsapp/sys/yjsemaphome/modules/pubWork/getUserInfo.do",
  },
};

// SDK17 carries host errors in code; older bridges used the exact message.
// Never classify arbitrary diagnostic text containing a retryable word.
function browserErrorCode(error) {
  return error?.code ?? error?.message;
}

// A lost reply after dispatch leaves the form outcome unknown. Continue in the
// same document; the host still enforces navigation, cancellation and closure.
export function canHandoffPasswordPage(error) {
  return ["browser_navigation_changed", "browser_not_loaded", "browser_failed"].includes(
    browserErrorCode(error),
  );
}

async function loginStage(ctx, stage, operation) {
  ctx.log?.("info", `xidian_login_stage:${stage}`);
  try {
    return await operation();
  } catch (error) {
    if (error && typeof error === "object" && !error.authStage) error.authStage = stage;
    throw error;
  }
}

export async function webviewLogin(ctx, params, role) {
  const system = params.system;
  const target = TARGETS[system];
  if (!target) throw new Error("xidian_login_system_invalid");
  const { metadata, deadline } = await loginIds(ctx, params, role);
  await establishAcademicSession(ctx, system, metadata, deadline);
  return {
    sectionId: "xidian.login",
    title: "西电登录会话",
    fields: [
      { label: "系统", role: "label", value: system },
      { label: "状态", role: "status", value: "已验证并保存会话" },
    ],
  };
}

// This function runs in the school's document. No form submission fallback:
// the site's own click handler must apply its slider/encryption/MFA rules.
export async function submitSavedPassword(username, password, inspectOnly = false) {
  const url = new URL(location.href);
  if (url.origin !== "https://ids.xidian.edu.cn" || url.pathname !== "/authserver/login") return "pending";
  // The mobile IDS theme duplicates #loginFromId/#username/#login_submit in
  // its SMS and password sections. Scope the mobile lookup to its password
  // section; a global ID lookup can select the hidden SMS form instead.
  const desktopForm = document.querySelector("#pwdFromId");
  const form = desktopForm ?? document.querySelector("#pwdLoginDiv form#loginFromId");
  const user = form?.querySelector("#username");
  const secret = form?.querySelector("#password");
  const submit =
    form?.querySelector("#login_submit, button[type=submit], input[type=submit]") ??
    (desktopForm ? document.querySelector("#login_submit") : null);
  const visible = (node) => node && node.getClientRects().length > 0;
  if (![form, user, secret, submit].every(visible) || submit.disabled || document.readyState !== "complete")
    return "pending";
  // An unexpected external action is not an IDS password form.
  const action = new URL(form.getAttribute("action") || location.href, location.href);
  if (action.origin !== url.origin || action.pathname !== "/authserver/login") return "invalid";
  if (inspectOnly) return "ready";
  user.value = username;
  secret.value = password;
  for (const input of [user, secret]) {
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  // IDS updates needCaptcha asynchronously on username focusout. Input/change
  // alone leaves its initial false value in place, so an immediate click can
  // submit the password before the school has required its slider. Invoke the
  // official checker and observe its completed request instead of replacing
  // the school's CAPTCHA implementation or guessing a fixed settle delay.
  const page = window;
  if (typeof page.checkNeedCaptcha !== "function" || typeof page.jQuery !== "function")
    return "interactionRequired";
  const checked = await new Promise((resolve) => {
    const events = page.jQuery(document);
    if (typeof events.on !== "function" || typeof events.off !== "function") return resolve(null);
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      events.off("ajaxComplete.eleconPasswordChallenge", completed);
      resolve(value);
    };
    const completed = (_event, request, settings) => {
      try {
        const endpoint = new URL(settings.url, url.href);
        const params = new URLSearchParams(settings.data ?? endpoint.search);
        if (
          endpoint.origin !== url.origin ||
          endpoint.pathname !== "/authserver/checkNeedCaptcha.htl" ||
          params.get("username") !== username.trim()
        )
          return;
        const data = request.responseJSON;
        finish(
          request.status >= 200 &&
            request.status < 300 &&
            typeof data?.isNeed === "boolean" &&
            data.isNeedActive !== true &&
            page.needCaptcha === data.isNeed
            ? data
            : null,
        );
      } catch (_) {
        finish(null);
      }
    };
    const timer = setTimeout(() => finish(null), 8000);
    events.on("ajaxComplete.eleconPasswordChallenge", completed);
    try {
      page.checkNeedCaptcha();
    } catch (_) {
      finish(null);
    }
  });
  // Unknown or changed state remains on the populated official page for user
  // interaction. A successful image-CAPTCHA check still requires typed input;
  // the slider theme's own click handler opens its challenge and submits only
  // after the user solves it. Never click again after an ambiguous return.
  if (
    !checked ||
    location.href !== url.href ||
    user.value !== username ||
    secret.value !== password ||
    secret.disabled ||
    submit.disabled ||
    ![form, user, secret, submit].every(visible) ||
    (checked.isNeed && page.captchaSwitch !== "2")
  )
    return "interactionRequired";
  submit.click();
  return "submitted";
}

// Only known IDS error containers count as evidence; never scan arbitrary body
// text or turn an unexpected response into a claim that the account is disabled.
export function inspectPasswordOutcome(passwordPattern, disabledPattern) {
  const url = new URL(location.href);
  if (url.origin !== "https://ids.xidian.edu.cn") return null;
  if (url.pathname.startsWith("/authserver/reAuthCheck/")) return "interactionRequired";
  if (url.pathname !== "/authserver/login") return null;
  const visible = (node) => node && node.getClientRects().length > 0;
  const message = [...document.querySelectorAll("#msg, #errorMsg, #showErrorTip")]
    .filter(visible)
    .map((node) => node.textContent || "")
    .join(" ")
    .trim();
  if (new RegExp(disabledPattern, "i").test(message)) return "accountDisabled";
  if (new RegExp(passwordPattern, "i").test(message)) return "credentialsRejected";
  if (/(图形验证码错误|验证码错误|请输入验证码)/.test(message)) return "interactionRequired";
  if (
    [
      ...document.querySelectorAll(
        "#sliderCaptcha, #sliderCaptchaDiv #captcha-id, #sliderCaptchaDiv #sliderDiv, #captcha, .captcha_verify_container, #reAuthForm",
      ),
    ].some(visible)
  )
    return "interactionRequired";
  return null;
}

async function preparePasswordLogin(ctx, attempt, deadline, afterSubmit) {
  for (let poll = 0; poll < 20 && ctx.now() < deadline; poll++) {
    let result;
    try {
      result = await ctx.browser.evaluate(submitSavedPassword, null, null, true);
    } catch (error) {
      if (!["browser_navigation_changed", "browser_not_loaded"].includes(browserErrorCode(error)))
        throw error;
    }
    if (result === "ready") {
      // Readiness may retry; the side-effecting click is issued exactly once.
      // A navigation race can lose its return value after submission, so it
      // must never lead to another password submission.
      let submitted;
      try {
        submitted = await ctx.browser.evaluate(submitSavedPassword, attempt.username, attempt.password);
        if (!["submitted", "interactionRequired"].includes(submitted))
          throw failure("academic_response_invalid");
      } catch (error) {
        if (!canHandoffPasswordPage(error)) throw error;
        return;
      }
      // Only the click path opens the slider; a pre-submit handoff is already
      // waiting for the user and must not be dragged by automation.
      if (submitted === "submitted" && afterSubmit) await afterSubmit(ctx, deadline);
      return;
    }
    if (result === "invalid") throw failure("academic_response_invalid");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw failure("xidian_login_timeout");
}

// ADR-040 §2: water/electricity reuse verified IDS without requiring E-Hall.
export async function loginIds(ctx, params, role, handoff) {
  if (!ctx.browser) throw new Error("xidian_login_browser_required");
  let deadline = ctx.now() + 100000;
  const ids = handoff || params.forceLogin ? null : await readSession(ctx, "ids");
  const progress = { passwordAttempt: !!handoff?.attempt, system: params.system };
  await restore(ctx, ids, IDS_ACCOUNT_URLS);
  // Resume the HTTP session (for example an MFA challenge) in the official
  // document. The accepted password is never submitted a second time.
  const url = handoff?.url ?? IDS_LOGIN;
  if (handoff?.cookies?.length)
    await restore(ctx, { cookies: handoff.cookies }, [...new Set([url, ...IDS_ACCOUNT_URLS])]);
  ctx.log?.("info", "xidian_login_open:ids");
  // No service parameter, password extraction, replacement form or protocol
  // login. The user completes the school's own slider and MFA in this page.
  await loginStage(ctx, "open", () => ctx.browser.open(url));
  if (handoff?.attempt && !handoff.resume)
    await loginStage(ctx, "passwordSubmission", () =>
      preparePasswordLogin(ctx, handoff.attempt, deadline, handoff.afterSubmit),
    );
  const { cookies, verified, webDevice } = await loginStage(ctx, "primaryVerification", () =>
    ctx.browser.interact
      ? interactForIdsSession(ctx, ids, progress)
      : waitForIdsSession(ctx, deadline, ids, progress),
  );
  // SDK23 charges user interaction separately; subsequent network work remains bounded.
  if (ctx.browser.interact) deadline = ctx.now() + 100000;
  const supplied = params.studentId ?? params.account;
  const subject = verified?.accountId;
  const legacyStudentId = (typeof supplied === "string" ? supplied.trim() : "") || progress.studentId;
  const studentId = subject ? (/^\d{6,20}$/.test(subject) ? subject : undefined) : legacyStudentId;
  const metadata = {
    role,
    authFlow: "webview",
    ...(studentId ? { studentId } : {}),
    ...(subject ? { verifiedSubject: subject } : {}),
  };
  let webDeviceSaved = false;
  const webFingerprint =
    webDevice?.pageFingerprint ?? (!handoff?.httpDevice ? webDevice?.cookieFingerprint : null);
  if (subject && webFingerprint && webDevice?.userAgent) {
    const existing = await readHttpDevice(ctx);
    const candidateUser = handoff?.httpDevice?.username ?? handoff?.attempt?.username;
    const username =
      candidateUser && subject === (handoff?.httpDevice?.subject ?? candidateUser)
        ? candidateUser
        : existing?.subject === subject && typeof existing.username === "string" && existing.username
          ? existing.username
          : subject;
    await saveHttpDevice(
      ctx,
      { username, subject, fingerprint: webFingerprint, userAgent: webDevice.userAgent },
      subject,
    );
    webDeviceSaved = true;
  }
  // Every primary-login entry can replace IDS, not just acquireIds. Revoke
  // legacy children before publishing a fresh root (also the old SDK path).
  await publishIdsSession(ctx, {
    version: 1,
    service: "ids",
    cookies,
    data: metadata,
  });
  ctx.log?.("info", "xidian_login_saved:ids");
  return {
    metadata,
    deadline,
    verified,
    ...(webDevice ? { webDevice } : {}),
    ...(webDeviceSaved ? { webDeviceSaved: true } : {}),
  };
}

// SDK23 runs this initializer once per document, so subsequent polls preserve user edits.
export function selectRememberMe() {
  const url = new URL(location.href);
  if (url.origin !== "https://ids.xidian.edu.cn" || url.pathname !== "/authserver/login") return;
  const box = document.querySelector('form#pwdFromId input#rememberMe[type="checkbox"][name="rememberMe"]');
  if (box && !box.disabled && !box.checked) box.click();
}

export function inspectIdsBrowserDevice() {
  let fingerprint = null;
  try {
    const raw =
      typeof localStorage === "object" && localStorage !== null
        ? localStorage.getItem("browser_fingerprint")
        : null;
    if (typeof raw === "string" && /^[A-Fa-f0-9]{32}$/.test(raw.trim())) {
      fingerprint = raw.trim().toUpperCase();
    }
  } catch (_) {}
  let userAgent = null;
  try {
    const raw = typeof navigator === "object" && navigator !== null ? navigator.userAgent : null;
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (trimmed.length > 0 && trimmed.length <= 512 && !/[\r\n\0]/.test(trimmed)) {
        userAgent = trimmed;
      }
    }
  } catch (_) {}
  return fingerprint || userAgent
    ? { ...(fingerprint ? { fingerprint } : {}), ...(userAgent ? { userAgent } : {}) }
    : null;
}

export async function interactForIdsSession(ctx, previous, progress) {
  const result = await ctx.browser.interact({
    origins: ["https://ids.xidian.edu.cn"],
    timeoutMs: 300000,
    cookieUrls: IDS_ACCOUNT_URLS,
    inject: selectRememberMe.toString(),
    args: [IDS_PASSWORD_REJECTED.source, IDS_ACCOUNT_DISABLED.source],
    until: `async function(passwordPattern, disabledPattern) {
      const outcome = (${inspectPasswordOutcome.toString()})(passwordPattern, disabledPattern);
      if (outcome && outcome !== "interactionRequired") return {done:true,value:{outcome}};
      if (outcome === "interactionRequired") return null;
      // Completing the page is not authentication. Do not hold an already
      // loaded personal center open on a failed in-page HTTP probe; the staged
      // Cookie snapshot is independently verified below before any save.
      const page = (${inspectIdsLocation.toString()})();
      if (!page) return null;
      const device = (${inspectIdsBrowserDevice.toString()})();
      return {done:true,value:device ? {ready:true,device} : {ready:true}};
    }`,
  });
  if (result.status === "closed") throw errors.cancelled();
  if (result.status !== "completed") throw failure("xidian_login_timeout");
  if (["credentialsRejected", "accountDisabled"].includes(result.value?.outcome)) {
    throw failure(`xidian_login_required_${progress.system ?? "ehall"}`);
  }
  if (result.value?.ready !== true) throw failure("academic_response_invalid");
  let cookies = previous?.cookies ?? [];
  for (const url of IDS_ACCOUNT_URLS) {
    const snapshot = result.cookies.find((entry) => entry.url === url);
    if (!snapshot) throw failure("academic_response_invalid");
    cookies = replaceBrowserCookiesForUrl(cookies, url, snapshot.cookies);
  }
  if (!cookies.length) throw failure("academic_response_invalid");
  const candidate = { version: 1, service: "ids", cookies, data: {} };
  const client = await createClient(ctx, "ids", { initialSession: candidate, persistSession: false });
  const state = await loginStage(ctx, "sessionVerification", () => verifyIdsWithClient(ctx, client));
  if (state.status !== "authenticated") throw failure("authentication_required");
  const pageFingerprint = normalizeIdsFingerprint(result.value?.device?.fingerprint);
  const cookieFingerprint = normalizeIdsFingerprint(
    client.session.cookies.find((cookie) => cookie.name === "MULTIFACTOR_BROWSER_FINGERPRINT")?.value,
  );
  const userAgent = normalizeIdsUserAgent(result.value?.device?.userAgent);
  const webDevice =
    pageFingerprint || cookieFingerprint || userAgent
      ? {
          ...(pageFingerprint ? { pageFingerprint } : {}),
          ...(cookieFingerprint ? { cookieFingerprint } : {}),
          ...(userAgent ? { userAgent } : {}),
        }
      : null;
  return { cookies: client.session.cookies, verified: state, ...(webDevice ? { webDevice } : {}) };
}

// ADR-039 §2: two authenticated, matching snapshots replace the legacy
// multi-stage 1200ms settle window. Never log snapshot contents or page URLs.
export async function waitForIdsSession(ctx, deadline, previous, progress) {
  let fingerprint;
  let sampleAt = 0;
  let captures = 0;
  let busy = false;
  let transientFailures = 0;
  let browserFailures = 0;
  for (let poll = 0; poll < 150 && ctx.now() < deadline; poll++) {
    let state;
    try {
      if (progress.passwordAttempt) {
        const outcome = await ctx.browser.evaluate(
          inspectPasswordOutcome,
          IDS_PASSWORD_REJECTED.source,
          IDS_ACCOUNT_DISABLED.source,
        );
        // The visible official page remains available for the user to solve
        // its challenge. A challenge is neither a bad password nor permission
        // to click submit again. Reset partial cookie evidence on every one.
        progress.interactionRequired = outcome === "interactionRequired";
        if (outcome && outcome !== "interactionRequired") {
          throw failure(`xidian_login_required_${progress.system ?? "ehall"}`);
        }
      }
      state = await ctx.browser.evaluate(inspectLoginPage, "ids", poll ? (busy ? 250 : 750) : 0);
      transientFailures = 0;
      browserFailures = 0;
      if (progress.interactionRequired) state = { ready: false };
    } catch (error) {
      const code = browserErrorCode(error);
      if (!["browser_navigation_changed", "browser_not_loaded", "browser_failed"].includes(code)) throw error;
      // Retry only reads during navigation. Repeated failure is surfaced at
      // its original stage instead of becoming a misleading login timeout.
      if (++transientFailures >= 20 || (code === "browser_failed" && ++browserFailures >= 3)) throw error;
      fingerprint = undefined;
      if (busy) {
        await ctx.browser.setBusy(false);
        busy = false;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      continue;
    }
    if (typeof state?.studentId === "string" && /^\d{6,20}$/.test(state.studentId))
      progress.studentId = state.studentId;
    if (!state?.ready) {
      fingerprint = undefined;
      if (busy) {
        await ctx.browser.setBusy(false);
        busy = false;
      }
      continue;
    }
    if (!busy) {
      await ctx.browser.setBusy(true);
      busy = true;
    }
    if (++captures > 6) throw new Error("xidian_login_unstable");
    const snapshots = await Promise.all(IDS_ACCOUNT_URLS.map((url) => ctx.browser.cookies(url)));
    let cookies = previous?.cookies ?? [];
    for (let i = 0; i < IDS_ACCOUNT_URLS.length; i++)
      cookies = replaceBrowserCookiesForUrl(cookies, IDS_ACCOUNT_URLS[i], snapshots[i]);
    const sorted = cookies.map((cookie) => JSON.stringify(cookie)).sort();
    const next = JSON.stringify([state.page, sorted]);
    if (!cookies.length || next !== fingerprint) {
      fingerprint = cookies.length ? next : undefined;
      sampleAt = ctx.now();
      continue;
    }
    if (ctx.now() - sampleAt < 250) continue;
    // Native Cookie reads may span navigation into login/MFA. The final
    // location check performs no extra accountSetting request.
    if ((await ctx.browser.evaluate(inspectIdsLocation)) !== state.page) {
      fingerprint = undefined;
      await ctx.browser.setBusy(false);
      busy = false;
      continue;
    }
    if (ctx.now() >= deadline) throw failure("xidian_login_timeout");
    return { cookies };
  }
  const error = failure("xidian_login_timeout");
  if (progress.interactionRequired) error.authOutcome = "interactionRequired";
  throw error;
}

export function inspectIdsLocation() {
  const url = new URL(location.href);
  return url.origin === "https://ids.xidian.edu.cn" &&
    ["/personalInfo/personCenter/index.html", "/personalInfo/personalMobile/index.html"].includes(
      url.pathname,
    ) &&
    document.readyState === "complete" &&
    !Array.from(document.querySelectorAll("#pwdFromId, #pwdLoginDiv form#loginFromId, #reAuthForm")).some(
      (form) => form.getClientRects().length > 0,
    )
    ? `${url.origin}${url.pathname}`
    : null;
}

// Read-only CAS service exchange after harvesting. Does not accept passwords
// or perform primary login; the separate PDA experiment is not imported here.
export async function establishAcademicSession(ctx, system, metadata, deadline) {
  const target = TARGETS[system];
  if (!target) throw new Error("xidian_login_system_invalid");
  const pending = { version: 1, service: system, cookies: [], data: { ...metadata } };
  const client = await createClient(ctx, system, { initialSession: pending, persistSession: false });
  ctx.log?.("info", `xidian_login_exchange:${system}`);
  const landing = await loginStage(ctx, "serviceExchange", () =>
    client.request(`${IDS_LOGIN}?service=${encodeURIComponent(target.service)}`),
  );
  const actual = parseUrl(landing.url);
  if (!landing.ok) throw failure("academic_response_invalid");
  if (actual.host === "ids.xidian.edu.cn") {
    const body = await landing.text();
    if (!isPrimaryLoginPage(landing.url, body)) throw failure("academic_response_invalid");
    const error = failure(`xidian_login_required_${system}`);
    // Script-local evidence: an actual primary login form can offer fallback;
    // the initial IDS URL alone (e.g. maintenance/429) proves nothing.
    error.authStage = "primary";
    throw error;
  }
  if (actual.host !== parseUrl(target.origin).host) throw failure("academic_response_invalid");
  // Never execute the mobile/desktop app's HTML bootstrap. A successful CAS
  // callback and its Cookie alone are insufficient: verify the actual API.
  pending.data.origin = actual.origin;
  ctx.log?.("info", `xidian_login_probe:${system}`);
  let result;
  try {
    result = await loginStage(ctx, "businessProbe", () => client.postForm(`${actual.origin}${target.probe}`));
  } catch (error) {
    if (["xidian_non_json_response", "xidian_http_failed"].includes(error?.message))
      throw failure("academic_response_invalid");
    throw error;
  }
  const term = system === "ehall" ? result?.datas?.dqxnxq?.rows?.[0]?.DM : result?.data?.xnxqdm;
  const match = typeof term === "string" && /^(\d{4})-(\d{4})-[12]$/.exec(term);
  if (
    String(result?.code) !== "0" ||
    !match ||
    Number(match[2]) !== Number(match[1]) + 1 ||
    (system === "ehall" &&
      result.datas.dqxnxq.extParams?.code != null &&
      Number(result.datas.dqxnxq.extParams.code) !== 1) ||
    !pending.cookies.length
  )
    throw failure("academic_response_invalid");
  if (ctx.now() >= deadline) throw failure("xidian_login_timeout");
  pending.data.currentTerm = term;
  await saveSession(ctx, system, pending);
  ctx.log?.("info", `xidian_login_saved:${system}`);
}
