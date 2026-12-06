/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

// Public service integration parameters, not a secret or a bundled solver.
export const CAPTCHA_ORIGIN = "https://captcha.chaoxing.com";
export const CAPTCHA_ID = "Qt9FIw9o4pwRjOyqM6yizZBh682qN2TU";

// Self-contained: serialized into the official-origin main document by SDK23.
export async function mountCheckinCaptcha(captchaId) {
  if (location.origin !== "https://captcha.chaoxing.com" || location.pathname !== "/captcha/get/conf") return;
  const state = { token: null, failed: false };
  window.__eleconCheckinCaptcha = state;
  const english = !navigator.language.toLowerCase().startsWith("zh");
  document.head.replaceChildren();
  document.body.replaceChildren();
  const viewport = document.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width,initial-scale=1";
  document.head.append(viewport);
  document.body.style.cssText =
    "margin:24px 12px;background:white;color:#222;font:16px sans-serif;text-align:center";
  const heading = document.createElement("h2");
  heading.textContent = english ? "Check-in verification" : "签到验证";
  const hint = document.createElement("p");
  hint.textContent = english
    ? "Complete the challenge below. You can close this page to cancel."
    : "请完成下方验证码，关闭此页可取消。";
  const container = document.createElement("div");
  container.id = "elecon-captcha";
  container.style.cssText = "width:320px;max-width:100%;margin:24px auto";
  document.body.append(heading, hint, container);
  const failed = () => {
    state.failed = true;
    hint.textContent = english
      ? "Unable to load verification. Close this page and try again later."
      : "验证码加载失败，请关闭页面后稍后重试。";
  };
  const load = (src) =>
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  try {
    await load("https://mobilelearn-static.chaoxing.com/mobilelearn/js/jquery.min.js");
    await load("https://captcha.chaoxing.com/load.min.js");
    window.initCXCaptcha(
      {
        captchaId,
        element: "#elecon-captcha",
        type: "rotate",
        mode: "embed",
        language: english ? "en" : "zh",
        onVerify: (error, data) => {
          if (!error && typeof data?.validate === "string") state.token = data.validate;
        },
      },
      () => {},
      failed,
    );
  } catch {
    failed();
  }
}

export function inspectCheckinCaptcha() {
  if (location.origin !== "https://captcha.chaoxing.com" || location.pathname !== "/captcha/get/conf")
    return null;
  const state = window.__eleconCheckinCaptcha;
  return typeof state?.token === "string" ? { done: true, value: state.token } : null;
}

export async function checkinCaptcha(ctx) {
  const response = await ctx.browser.interact({
    // Read-only public configuration; no activity, account or business script.
    url: `${CAPTCHA_ORIGIN}/captcha/get/conf?captchaId=${CAPTCHA_ID}`,
    origins: [CAPTCHA_ORIGIN],
    inject: mountCheckinCaptcha,
    until: inspectCheckinCaptcha,
    args: [CAPTCHA_ID],
    timeoutMs: 180000,
  });
  if (response.status === "closed") return { status: "cancelled" };
  if (
    response.status !== "completed" ||
    typeof response.value !== "string" ||
    !/^[A-Za-z0-9._~+/=-]{1,4096}$/.test(response.value)
  )
    return { status: "failed" };
  return { status: "completed", token: response.value };
}
