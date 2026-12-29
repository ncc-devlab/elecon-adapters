// Example 2 Authentication: CAS Root Session (AES-128-CBC + Captcha/MFA + Web Fallback)
// and JWXT Child Session (Silent ST- Ticket Exchange via Session DAG).
import { defineAccount, defineCredential, defineSession, errors } from "@elecon/sdk";
import { aesCbcEncrypt, base64Encode, concatBytes, randomBytes, utf8ToBytes } from "elecon:crypto";
import { loadHtml } from "elecon:html";
import { createCookieJar, encodeForm } from "elecon:net";

export const ORIGIN = "https://example2.sandbox.elecon.app";
const CAS_LOGIN_URL = `${ORIGIN}/cas/login`;
const CAS_MFA_URL = `${ORIGIN}/cas/mfa`;
const CAS_PROFILE_URL = `${ORIGIN}/cas/profile`;
const JWXT_SSO_URL = `${ORIGIN}/jwxt/sso`;
const JWXT_PROFILE_URL = `${ORIGIN}/jwxt/api/profile`;

export const casCred = defineCredential("sandbox.academic", "cas_session");
export const jwxtCred = defineCredential("sandbox.academic", "jwxt_session");

/**
 * Classic Chinese university CAS/IDS AES-128-CBC password encryption:
 * Base64(AES-128-CBC(64 random bytes + UTF-8(password), key=16-byte salt, iv=16 random bytes))
 */
export function encryptCasPassword(password, salt) {
  const prefix = randomBytes(64);
  const iv = randomBytes(16);
  const plain = concatBytes(prefix, utf8ToBytes(password));
  const cipher = aesCbcEncrypt(plain, utf8ToBytes(salt), iv);
  return base64Encode(cipher);
}

function extractSetCookies(res) {
  if (typeof res.headers?.getSetCookie === "function") {
    return res.headers.getSetCookie();
  }
  const single = res.headers?.get?.("set-cookie");
  return single ? [single] : [];
}

function cookieHeaderFromRecord(record, url) {
  if (!record?.cookies?.length) return "";
  return createCookieJar(record.cookies).headerFor(url);
}

export async function verifyCas(ctx) {
  const saved = await casCred.getJSON(ctx);
  if (!saved?.cookies?.length) {
    return { status: "signedOut" };
  }
  const res = await ctx.fetch(CAS_PROFILE_URL, {
    redirect: "manual",
    headers: { cookie: cookieHeaderFromRecord(saved, CAS_PROFILE_URL) },
  });
  if (res.status === 200) {
    const data = await res.json();
    if (data?.ok) {
      return { status: "authenticated", accountId: "school", principal: data.uid };
    }
  }
  if (res.status === 401) {
    return { status: "expired" };
  }
  throw errors.unavailable({ reason: `cas_profile_http_${res.status}` });
}

async function interactiveWebFallback(ctx) {
  if (!ctx.browser?.interact) {
    throw errors.authRequired({ account: "school", reason: "browser_unavailable" });
  }
  const result = await ctx.browser.interact({
    url: CAS_LOGIN_URL,
    title: "示例理工大学统一身份认证",
    origins: [ORIGIN],
    cookieUrls: [CAS_LOGIN_URL],
    doneLabel: "我已登录",
    async onCheck(snapshot) {
      const jar = createCookieJar();
      for (const bucket of snapshot.cookies ?? []) {
        jar.ingestBrowserCookies(bucket.url || CAS_LOGIN_URL, bucket.cookies ?? []);
      }
      const header = jar.headerFor(CAS_PROFILE_URL);
      if (!header) return { done: false, hint: "尚未检测到 CASTGC 会话 Cookie" };
      const probe = await ctx.fetch(CAS_PROFILE_URL, { redirect: "manual", headers: { cookie: header } });
      if (probe.status !== 200) return { done: false, hint: "会话未生效，请完成登录后重试" };
      const info = await probe.json();
      if (!info?.ok) return { done: false };
      return { done: true, value: { cookies: jar.toJSON(), principal: info.uid } };
    },
  });
  if (result.status === "closed") {
    throw errors.cancelled({ reason: "cas_browser_closed" });
  }
  if (result.status === "timedOut") {
    throw errors.authTimeout("cas_browser_timeout");
  }
  const payload = result.value;
  if (!payload?.cookies?.length) {
    throw errors.authRequired({ account: "school", reason: "cas_browser_no_session" });
  }
  return payload;
}

export async function acquireCas(ctx) {
  let sessionPayload = null;
  let attemptId = null;

  try {
    const creds = await ctx.accounts?.password?.("school", { mode: "manual" });
    if (!creds) {
      throw errors.cancelled({ reason: "password_prompt_cancelled" });
    }
    attemptId = creds.attemptId;

    // 1. Fetch CAS login page to parse execution token & 16-byte AES salt
    const pageRes = await ctx.fetch(CAS_LOGIN_URL, { redirect: "manual" });
    if (!pageRes.ok) throw errors.unavailable({ reason: `cas_page_http_${pageRes.status}` });
    const pageHtml = await pageRes.text();
    const doc = loadHtml(pageHtml, { baseUrl: CAS_LOGIN_URL });
    const form = doc.form("#casLoginForm");
    const execution = form?.field("execution");
    const salt = form?.field("pwdEncryptSalt") || doc.one("#pwdEncryptSalt")?.attr("value");
    if (!execution || !salt || salt.length !== 16) {
      throw errors.invalidResponse("cas_missing_execution_or_salt");
    }

    const submitLogin = async (captchaValue) => {
      const fields = {
        username: creds.username,
        password: encryptCasPassword(creds.password, salt),
        execution,
      };
      if (captchaValue) fields.captcha = captchaValue;
      return ctx.fetch(CAS_LOGIN_URL, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: encodeForm(fields),
      });
    };

    let postRes = await submitLogin();
    let postHtml = await postRes.text();

    // 2. Handle graphic captcha challenge (account 20260002 -> 4289)
    if (postRes.status === 200 && postHtml.includes('id="captchaRequired"')) {
      const captchaInput = await ctx.ui?.requestInput?.({
        title: "请输入图形验证码",
        message: "当前账号触发安全验证（沙箱示例验证码：4289）。",
        fields: [{ id: "captcha", label: "图形验证码", type: "text", required: true }],
      });
      if (!captchaInput?.captcha) {
        throw errors.cancelled({ reason: "captcha_cancelled" });
      }
      postRes = await submitLogin(captchaInput.captcha.trim());
      postHtml = await postRes.text();
    }

    // 3. Handle MFA TOTP challenge (account 20260003 -> 123456)
    if (postRes.status === 200 && postHtml.includes('id="mfaRequired"')) {
      const mfaDoc = loadHtml(postHtml, { baseUrl: CAS_LOGIN_URL });
      const mfaToken = mfaDoc.form("#mfaForm")?.field("mfaToken");
      if (!mfaToken) throw errors.invalidResponse("cas_missing_mfa_token");
      const mfaInput = await ctx.ui?.requestInput?.({
        title: "请输入二次验证动态口令",
        message: "请输入 6 位动态验证码（沙箱示例码：123456）。",
        fields: [{ id: "code", label: "动态口令", type: "text", required: true }],
      });
      if (!mfaInput?.code) {
        throw errors.cancelled({ reason: "mfa_cancelled" });
      }
      postRes = await ctx.fetch(CAS_MFA_URL, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: encodeForm({ mfaToken, code: mfaInput.code.trim() }),
      });
      postHtml = await postRes.text();
    }

    if (postRes.status === 401) {
      if (attemptId) {
        await ctx.accounts?.completePassword?.("school", { attemptId, outcome: "invalidCredentials" });
      }
      throw errors.authRequired({ account: "school", reason: "invalid_credentials" });
    }

    const jar = createCookieJar();
    jar.ingestSetCookies(extractSetCookies(postRes), CAS_LOGIN_URL);
    if (!jar.headerFor(CAS_PROFILE_URL)) {
      throw errors.invalidResponse("cas_missing_castgc_cookie");
    }

    // Real probe before declaring login success
    const probe = await ctx.fetch(CAS_PROFILE_URL, {
      redirect: "manual",
      headers: { cookie: jar.headerFor(CAS_PROFILE_URL) },
    });
    if (probe.status !== 200) {
      throw errors.authRequired({ account: "school", reason: "cas_probe_failed" });
    }
    const info = await probe.json();
    sessionPayload = { cookies: jar.toJSON(), principal: info.uid };

    if (attemptId) {
      await ctx.accounts?.completePassword?.("school", { attemptId, outcome: "authenticated" });
    }
  } catch (err) {
    if (err?.code === "account_interactive_fallback") {
      sessionPayload = await interactiveWebFallback(ctx);
    } else if (errors.isHostError(err)) {
      throw err;
    } else {
      throw err;
    }
  }

  // Principal-switch isolation: if another student signed in, drop stale JWXT child session!
  const previous = await casCred.getJSON(ctx);
  if (previous?.principal && previous.principal !== sessionPayload.principal) {
    await jwxtCred.delete(ctx);
  }
  await casCred.setJSON(ctx, sessionPayload, { type: "cookie" });
  ctx.log("info", "cas_session_authenticated");
  return { status: "authenticated", accountId: "school", principal: sessionPayload.principal };
}

export async function verifyJwxt(ctx) {
  const saved = await jwxtCred.getJSON(ctx);
  if (!saved?.cookies?.length) {
    return { status: "signedOut" };
  }
  const res = await ctx.fetch(JWXT_PROFILE_URL, {
    redirect: "manual",
    headers: { cookie: cookieHeaderFromRecord(saved, JWXT_PROFILE_URL) },
  });
  if (res.status === 200) {
    const data = await res.json();
    return { status: "authenticated", accountId: "school", principal: data?.uid };
  }
  if (res.status === 302 || res.status === 401) {
    return { status: "expired" };
  }
  throw errors.unavailable({ reason: `jwxt_verify_http_${res.status}` });
}

export async function exchangeJwxt(ctx) {
  const casSaved = await casCred.getJSON(ctx);
  if (!casSaved?.cookies?.length) {
    throw casSession.authRequired({ reason: "cas_missing_for_exchange" });
  }
  const authorizeUrl = `${CAS_LOGIN_URL}?service=${encodeURIComponent(JWXT_SSO_URL)}`;
  const ticketRes = await ctx.fetch(authorizeUrl, {
    redirect: "manual",
    headers: { cookie: cookieHeaderFromRecord(casSaved, authorizeUrl) },
  });
  if (ticketRes.status !== 302) {
    throw casSession.authRequired({ reason: "cas_root_expired_during_exchange" });
  }
  const location = ticketRes.headers?.get?.("location") ?? "";
  if (!location.startsWith(`${JWXT_SSO_URL}?ticket=ST-`)) {
    throw casSession.authRequired({ reason: "cas_no_service_ticket" });
  }

  const ssoRes = await ctx.fetch(location, { redirect: "manual" });
  if (ssoRes.status !== 200) {
    throw errors.unavailable({ reason: `jwxt_sso_http_${ssoRes.status}` });
  }
  const jar = createCookieJar();
  jar.ingestSetCookies(extractSetCookies(ssoRes), JWXT_SSO_URL);
  if (!jar.headerFor(JWXT_PROFILE_URL)) {
    throw errors.invalidResponse("jwxt_missing_session_cookie");
  }
  const ssoData = await ssoRes.json();
  await jwxtCred.setJSON(ctx, { cookies: jar.toJSON(), principal: ssoData?.uid }, { type: "cookie" });
  ctx.log("info", "jwxt_session_exchanged");
  return { status: "authenticated", accountId: "school", principal: ssoData?.uid };
}

export async function logoutAll(ctx) {
  await jwxtCred.delete(ctx);
  await casCred.delete(ctx);
  return { status: "signedOut" };
}

export const casSession = defineSession({
  id: "cas",
  accountId: "school",
  methodId: "cas-aes",
  credentials: [casCred, jwxtCred],
  verify: verifyCas,
  acquire: acquireCas,
  logout: logoutAll,
});

export const jwxtSession = defineSession({
  id: "jwxt",
  accountId: "school",
  methodId: "cas-ticket-exchange",
  credentials: [casCred, jwxtCred],
  requires: [casSession],
  acquisition: "exchange",
  verify: verifyJwxt,
  acquire: exchangeJwxt,
  logout: logoutAll,
});

export const schoolAccount = defineAccount({
  id: "school",
  name: "示例理工大学统一身份认证",
  instructions: "演示账号：20260001(普通) / 20260002(验证码4289) / 20260003(MFA 123456) / 20260004(切换身份)，密码 elecon123。",
  authentication: {
    namespace: "sandbox.academic",
    interactiveWeb: true,
  },
  sessions: [casSession, jwxtSession],
  status: verifyCas,
  login: acquireCas,
  logout: logoutAll,
});
