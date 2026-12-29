/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { errors } from "@elecon/sdk";
import { HTTP_LOGIN_FALLBACK, httpPasswordLogin, saveHttpDevice } from "./http_login.js";
import { sliderSolveCall } from "./slider_captcha.js";
import { canHandoffPasswordPage, establishAcademicSession, loginIds } from "./webview_login.js";

// A single attempt owns dispatch, page continuation and the final proof.
async function loginWithSavedPassword(ctx, params, role, attempt, protocol, afterSubmit) {
  let handoff;
  try {
    return await protocol(ctx, { attempt, role, deadline: ctx.now() + 100000 });
  } catch (error) {
    if (error?.code !== HTTP_LOGIN_FALLBACK) throw error;
    handoff = error;
  }
  ctx.log?.("info", `xidian_login_http:fallback:${handoff.reason}`);
  // The editable page can restart login or accept a changed password, even
  // on an MFA handoff for the same principal. It only proves the session.
  const session = await loginIds(ctx, params, role, {
    // The installed flow hands control to the same manual page as the web button.
    // Native fields must not be submitted again when switching transports.
    attempt: afterSubmit ? attempt : undefined,
    resume: handoff.resume,
    cookies: handoff.cookies,
    url: handoff.url,
    httpDevice: handoff.httpDevice,
    afterSubmit,
  });
  const device = handoff.httpDevice;
  const subject = session.verified?.accountId;
  // The editable page can complete a different login. Only associate the HTTP
  // identifier with the same independently verified account.
  if (!session.webDeviceSaved && device && subject === (device.subject ?? device.username)) {
    await saveHttpDevice(
      ctx,
      session.webDevice?.userAgent ? { ...device, userAgent: session.webDevice.userAgent } : device,
      subject,
    );
  }
  return session;
}

export async function acquireSchoolLogin(
  ctx,
  params,
  role,
  verify,
  protocol = httpPasswordLogin,
  afterSubmit = solvePasswordSlider,
) {
  let attempt;
  try {
    attempt = await ctx.accounts.password("school", { mode: "manual" });
  } catch (error) {
    if (error?.code !== "account_interactive_fallback") throw error;
    return verify(await loginIds(ctx, { ...params, forceLogin: true }, role));
  }
  if (!attempt) throw errors.cancelled();
  let outcome;
  try {
    const session = await loginWithSavedPassword(ctx, params, role, attempt, protocol, afterSubmit);
    const result = await verify(session);
    outcome = session.passwordProven === true ? "authenticated" : "unknown";
    return result;
  } catch (error) {
    outcome = error?.authOutcome ?? "unknown";
    throw error;
  } finally {
    attempt.password = "";
    attempt.username = "";
    await ctx.accounts.completePassword("school", { attemptId: attempt.attemptId, outcome });
  }
}

export function passwordLogin(ctx, params, role) {
  return loginAcademicAccount(ctx, params, role, httpPasswordLogin, solvePasswordSlider);
}

export async function loginAcademicAccount(ctx, params, role, protocol, afterSubmit) {
  await acquireSchoolLogin(
    ctx,
    params,
    role,
    ({ metadata, deadline }) => establishAcademicSession(ctx, params.system, metadata, deadline),
    protocol,
    afterSubmit,
  );
  return {
    sectionId: "xidian.login",
    title: "西电登录会话",
    fields: [{ label: "状态", role: "status", value: "已验证并保存会话" }],
  };
}

// The official page keeps its own signing and submission. This only drags the
// visible school handle to the locally matched gap, so a saved-password login
// does not require the user to solve the slider. Anything unexpected falls
// back to the existing visible challenge instead of a second password submit.
async function solvePasswordSlider(ctx, deadline) {
  if (ctx.now() >= deadline) return;
  let result;
  try {
    result = await ctx.browser.evaluate(sliderSolveCall({ waitMs: 3000 }));
  } catch (error) {
    // The clicked form may already be navigating to MFA or the personal
    // centre. The interaction stage, not this helper, observes that outcome.
    if (canHandoffPasswordPage(error)) return;
    throw error;
  }
  const reported = ["solved", "rejected", "absent", "failed", "dragged"].includes(result?.status)
    ? result.status
    : "unknown";
  ctx.log?.("info", `xidian_login_captcha_auto:${reported}`);
}
