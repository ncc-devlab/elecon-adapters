// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// ADR-034 §3/§5, ADR-035 §2/§3, ADR-046: saved-password login first tries the
// school's own HTTP protocol. The official page remains the fallback for MFA,
// rejected puzzles and unexpected form changes. No password is replayed after
// an accepted submission. Publish the IDS session only after verification.
import { aesCbcEncrypt, base64Encode, md5Hex as md5, utf8ToBytes as utf8 } from "elecon:crypto";
import { base64Decode, decodeJpegGray, decodePngAlpha } from "./captcha_codec.js";
import { failure } from "./errors.js";
import {
  normalizeIdsFingerprint,
  normalizeIdsUserAgent,
  publishIdsSession,
  readHttpDevice,
  saveHttpDevice,
  verifyIdsWithClient,
} from "./ids_verification.js";
import { IDS_ACCOUNT_DISABLED, IDS_PASSWORD_REJECTED, passwordFields } from "./login_fields.js";
import { PDA_UA } from "./pda_constants.js";
import { createClient, encodeForm, readSession } from "./session.js";
import { solveSliderPixels } from "./slider_captcha.js";

export { saveHttpDevice };

const IDS = "https://ids.xidian.edu.cn";
const LOGIN = `${IDS}/authserver/login`;
const NEED_CAPTCHA = `${IDS}/authserver/checkNeedCaptcha.htl`;
const CAPTCHA = `${IDS}/authserver/common/openSliderCaptcha.htl`;
const VERIFY = `${IDS}/authserver/common/verifySliderCaptcha.htl`;
const BFP = `${IDS}/authserver/bfp/info`;
const CANVAS_WIDTH = 280;
const RANDOM_CHARS = "ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678";
export const HTTP_LOGIN_FALLBACK = "xidian_http_login_fallback";

function fallback(reason, client, resume = false, url) {
  const error = new Error(reason);
  error.code = HTTP_LOGIN_FALLBACK;
  error.reason = reason;
  // `resume` means the password may already have been accepted; the page must
  // continue the session instead of sending it again.
  error.resume = resume;
  if (url) error.url = url;
  if (client) error.cookies = idsCookies(client.session);
  return error;
}

function authRejection(message, authOutcome) {
  const error = failure(message);
  error.authOutcome = authOutcome;
  return error;
}

function idsCookies(session) {
  return (session?.cookies || []).filter((cookie) => cookie.domain === "ids.xidian.edu.cn");
}

function randomString(length) {
  let text = "";
  for (let index = 0; index < length; index++)
    text += RANDOM_CHARS[Math.floor(Math.random() * RANDOM_CHARS.length)];
  return text;
}

/** CryptoJS-compatible AES-128-CBC: random 64-char prefix, random 16-char IV. */
function encryptText(text, key) {
  if (key.length !== 16) throw failure("xidian_ids_salt_invalid");
  const prefix = randomString(80);
  return base64Encode(aesCbcEncrypt(prefix.slice(0, 64) + text, key, prefix.slice(64, 80)));
}

function makeTracks(distance) {
  const steps = 38 + Math.floor(Math.random() * 13);
  const tracks = [{ a: 0, b: 0, c: 0 }];
  let previous = 0;
  for (let index = 1; index <= steps; index++) {
    const value = Math.max(previous, Math.min(distance, Math.round((distance * index) / steps)));
    previous = value;
    tracks.push({
      a: value,
      b: Math.round(Math.sin(index * 1.7) * 1.5),
      c: 55 + Math.floor(Math.random() * 24),
    });
  }
  tracks[tracks.length - 1].a = distance;
  const total = tracks.reduce((sum, track) => sum + track.c, 0);
  // The school rejects an instant drag; the browser path takes about 2.4s too.
  if (total < 2200) tracks[tracks.length - 1].c += 2200 - total;
  return tracks;
}

function navigationHeaders() {
  return {
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  };
}

function xhrHeaders() {
  return {
    Accept: "application/json, text/javascript, */*; q=0.01",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Referer: LOGIN,
    "X-Requested-With": "XMLHttpRequest",
  };
}

function formHeaders() {
  return {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Origin: IDS,
    Referer: LOGIN,
  };
}

function json(response) {
  return response.json().catch(() => {
    throw failure("xidian_http_non_json_response");
  });
}

function errorMessage(html) {
  const containers =
    /<(span|div|p)\b[^>]*?\sid\s*=\s*(["'])(?:showErrorTip|errorMsg|msg|formErrorTip2?)\2[^>]*>([\s\S]*?)<\/\1\s*>/gi;
  return [...html.matchAll(containers)].map((match) => match[3].replace(/<[^>]+>/g, "")).join(" ");
}

function isAuthenticatedUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.origin === IDS &&
      (parsed.pathname === "/authserver/index.do" || parsed.pathname.startsWith("/personalInfo/"))
    );
  } catch {
    return false;
  }
}

function isMfaUrl(url) {
  try {
    const target = new URL(url);
    return (
      target.origin === IDS &&
      !target.username &&
      !target.password &&
      target.pathname.startsWith("/authserver/reAuthCheck/")
    );
  } catch {
    return false;
  }
}

function hasCastgc(session) {
  return idsCookies(session).some(
    (cookie) => cookie.name === "CASTGC" && typeof cookie.value === "string" && cookie.value.length > 0,
  );
}

/** Fetch one puzzle strip and match the gap entirely inside the script runtime. */
async function solvePuzzle(ctx, client) {
  const opened = ctx.now();
  const response = await client.request(`${CAPTCHA}?_=${opened}`, { headers: xhrHeaders() });
  if (!response.ok) throw failure("xidian_captcha_unavailable");
  const payload = await json(response);
  if (
    ![payload?.bigImage, payload?.smallImage].every(
      (value) =>
        typeof value === "string" &&
        value.length >= 24 &&
        value.length < 120000 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(value),
    )
  )
    throw failure("xidian_captcha_image_invalid");
  const backgroundBytes = base64Decode(payload.bigImage);
  const pieceBytes = base64Decode(payload.smallImage);
  if (pieceBytes.length < 16) throw failure("xidian_captcha_image_invalid");
  const jpeg = decodeJpegGray(backgroundBytes);
  const png = decodePngAlpha(pieceBytes);
  const background = new Uint8ClampedArray(jpeg.width * jpeg.height * 4);
  for (let index = 0; index < jpeg.gray.length; index++) {
    const value = jpeg.gray[index];
    background[index * 4] = value;
    background[index * 4 + 1] = value;
    background[index * 4 + 2] = value;
    background[index * 4 + 3] = 255;
  }
  const piece = new Uint8ClampedArray(png.width * png.height * 4);
  for (let index = 0; index < png.alpha.length; index++) piece[index * 4 + 3] = png.alpha[index];
  const solution = solveSliderPixels(
    background,
    jpeg.width,
    jpeg.height,
    piece,
    png.width,
    png.height,
    CANVAS_WIDTH,
  );
  const tracks = makeTracks(solution.distance);
  const sign = encryptText(
    JSON.stringify({ canvasLength: CANVAS_WIDTH, moveLength: solution.distance, tracks }),
    pieceBytes.slice(-16),
  );
  ctx.log?.("debug", `xidian_login_captcha:local distance=${solution.distance}`);
  // The verifier rejects immediate submissions; the browser drag takes ~2.5s.
  const elapsed = Math.max(0, ctx.now() - opened);
  if (elapsed < 2700) await new Promise((resolve) => setTimeout(resolve, 2700 - elapsed));
  const verified = await client.request(VERIFY, {
    method: "POST",
    headers: {
      ...xhrHeaders(),
      Origin: IDS,
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: encodeForm({ sign }),
  });
  if (!verified.ok) throw failure("xidian_captcha_rejected");
  const result = await json(verified);
  if (Number(result?.errorCode) !== 1) throw failure("xidian_captcha_rejected");
  return true;
}

async function solveCaptcha(ctx, client) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await solvePuzzle(ctx, client);
      return;
    } catch (error) {
      if (!String(error?.message || "").startsWith("xidian_captcha_")) throw error;
      ctx.log?.("info", `xidian_login_captcha_http:rejected:${attempt + 1}`);
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  throw fallback("captcha", client);
}

// Saved-password acquisition always solves a required slider locally first;
// the visible official page remains the fallback.
/**
 * Try the complete IDS password protocol over ctx.fetch. Returns the saved IDS
 * metadata on success; throws HTTP_LOGIN_FALLBACK when the official page must
 * take over. A rejected password is a definite failure, not a fallback.
 */
export function httpPasswordLogin(ctx, options) {
  return runPasswordProtocol(ctx, options, async (client) => {
    await client.request(`${CAPTCHA}?_=${ctx.now()}`, { headers: xhrHeaders() });
    await solveCaptcha(ctx, client);
  });
}

async function httpDevice(ctx, username) {
  const saved = await readHttpDevice(ctx);
  const previous = (await readSession(ctx, "ids"))?.data;
  const savedFingerprint = normalizeIdsFingerprint(saved?.fingerprint);
  const savedUserAgent = normalizeIdsUserAgent(saved?.userAgent);
  const directMatch = saved?.username === username || saved?.subject === username;
  const webAliasMatch =
    Boolean(savedUserAgent) && previous?.verifiedSubject === saved?.subject && !/^\d{6,20}$/.test(username);
  if (
    savedFingerprint &&
    typeof saved?.subject === "string" &&
    saved.subject &&
    (!previous?.verifiedSubject || previous.verifiedSubject === saved.subject) &&
    (directMatch || webAliasMatch)
  ) {
    return {
      username,
      ...(directMatch ? { subject: saved.subject } : {}),
      fingerprint: savedFingerprint,
      ...(savedUserAgent ? { userAgent: savedUserAgent } : {}),
    };
  }
  const legacyFingerprint = normalizeIdsFingerprint(previous?.browserFingerprint);
  if (previous?.authFlow === "http" && previous.verifiedSubject === username && legacyFingerprint)
    return { username, subject: username, fingerprint: legacyFingerprint };
  return { username, fingerprint: md5(`${ctx.now()}:${Math.random()}:${Math.random()}`).toUpperCase() };
}

async function runPasswordProtocol(ctx, { attempt, role, deadline }, challenge) {
  if (typeof ctx.fetch !== "function") throw fallback("unavailable");
  const device = await httpDevice(ctx, attempt.username);
  const session = { version: 1, service: "ids", cookies: [], data: {} };
  const client = await createClient(ctx, "ids", {
    initialSession: session,
    persistSession: false,
    userAgent: device.userAgent || PDA_UA,
  });
  let dispatched = false;
  try {
    ctx.log?.("info", "xidian_login_http:start");
    const page = await client.request(LOGIN, { headers: navigationHeaders() });
    if (isAuthenticatedUrl(page.url) || isMfaUrl(page.url)) throw failure("xidian_ids_unbound_session");
    if (page.status === 429) throw failure("xidian_ids_rate_limited");
    if (!page.ok || new URL(page.url).origin !== IDS || new URL(page.url).pathname !== "/authserver/login")
      throw fallback("form", client);
    const html = await page.text();
    const fields = passwordFields(html);
    if (ctx.now() >= deadline) throw failure("xidian_login_timeout");

    const bfp = await client.request(`${BFP}?bfp=${device.fingerprint}&_=${ctx.now()}`, {
      headers: xhrHeaders(),
    });
    if (!bfp.ok) throw fallback("fingerprint", client);

    let needCaptcha = true;
    const check = await client.request(
      `${NEED_CAPTCHA}?username=${encodeURIComponent(attempt.username)}&_=${ctx.now()}`,
      { headers: xhrHeaders() },
    );
    if (check.ok) {
      const value = await check.json().catch(() => null);
      if (value?.isNeedActive === true) throw fallback("challenge", client);
      needCaptcha = !(value?.isNeed === false || value?.isNeed === 0 || value?.isNeed === "false");
    }
    if (needCaptcha) {
      if (!challenge) throw fallback("challenge", client);
      await challenge(client);
    }

    const password = encryptText(attempt.password, utf8(fields.pwdEncryptSalt));
    dispatched = true;
    const login = await client.request(LOGIN, {
      method: "POST",
      followBodyRedirects: false,
      headers: { ...formHeaders(), "Content-Type": "application/x-www-form-urlencoded" },
      body: encodeForm({
        username: attempt.username,
        password,
        captcha: "",
        rememberMe: "true",
        cllt: "userNameLogin",
        dllt: "generalLogin",
        lt: fields.lt,
        execution: fields.execution,
        _eventId: "submit",
      }),
    });

    if (isMfaUrl(login.url)) {
      const error = fallback("mfa", client, true, login.url);
      error.httpDevice = device;
      throw error;
    }
    if (!login.ok || !isAuthenticatedUrl(login.url)) {
      const target = new URL(login.url);
      const message =
        target.origin === IDS && target.pathname === "/authserver/login"
          ? errorMessage(await login.text())
          : "";
      if (IDS_ACCOUNT_DISABLED.test(message))
        throw authRejection("xidian_ids_login_rejected", "accountDisabled");
      if (IDS_PASSWORD_REJECTED.test(message))
        throw authRejection("xidian_ids_password_rejected", "credentialsRejected");
      if (login.status === 429) throw failure("xidian_ids_rate_limited");
      throw fallback("login", client, true);
    }
    if (!hasCastgc(client.session)) throw fallback("session", client, true);
    return await finish(ctx, client, attempt, role, device);
  } catch (error) {
    if (error?.code === HTTP_LOGIN_FALLBACK) throw error;
    if (isFallbackWorthy(error)) {
      ctx.log?.("info", "xidian_login_http:retry_page");
      throw fallback("network", client, dispatched);
    }
    throw error;
  }
}

async function finish(ctx, client, attempt, role, device) {
  let state;
  try {
    state = await verifyIdsWithClient(ctx, client);
  } catch (error) {
    if (!isFallbackWorthy(error) && error?.code !== "source_response_invalid") throw error;
    // The accepted session may still be usable only inside the official page
    // (for example a JS-established personal-centre cookie). Resume there
    // without sending the password again.
    throw fallback("verify", client, true);
  }
  if (state.status !== "authenticated") throw fallback("verify", client, true);
  if (/^\d{6,20}$/.test(attempt.username) && state.accountId !== attempt.username)
    throw failure("xidian_ids_subject_mismatch");
  const metadata = {
    role,
    authFlow: "http",
    ...(typeof state.accountId === "string" ? { verifiedSubject: state.accountId } : {}),
    ...(/^\d{6,20}$/.test(state.accountId) ? { studentId: state.accountId } : {}),
  };
  await saveHttpDevice(ctx, device, state.accountId);
  await publishIdsSession(ctx, {
    version: 1,
    service: "ids",
    cookies: idsCookies(client.session),
    data: metadata,
  });
  ctx.log?.("info", "xidian_login_http:ids_saved");
  return { metadata, deadline: ctx.now() + 100000, verified: state, passwordProven: true };
}

/** Local protocol gaps return to the official page; auth outcomes do not. */
function isFallbackWorthy(error) {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "");
  if (
    ["invocation_cancelled", "script_cancelled", "network_denied", "transport_closed"].includes(code) ||
    code.endsWith("_limit")
  )
    return false;
  return [
    "xidian_login_timeout",
    "xidian_invalid_redirect",
    "xidian_http_failed",
    "http_failed",
    "request_timeout",
    "fetch_failed",
    "invalid_encoding",
    "xidian_captcha_image_invalid",
    "xidian_captcha_image_truncated",
    "xidian_captcha_image_unsupported",
    "xidian_captcha_piece_unsupported",
    "xidian_captcha_jpeg_unsupported",
    "xidian_captcha_edges_missing",
    "xidian_captcha_background_invalid",
    "xidian_captcha_piece_invalid",
    "xidian_captcha_piece_range_invalid",
    "xidian_captcha_unavailable",
    "xidian_captcha_piece_empty",
    "xidian_http_non_json_response",
    "xidian_ids_form_invalid",
    "xidian_ids_continue_invalid",
    "xidian_ids_salt_invalid",
  ].some((value) => value === code || value === message);
}
