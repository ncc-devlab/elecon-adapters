import { defineAccount, defineCredential, errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";
import { createCookieJar, createHttpClient, parseUrl, resolveUrl } from "elecon:net";

function resolveTarget(value, base) {
  try {
    return resolveUrl(value, base);
  } catch {
    throw errors.networkDenied("academic_url_invalid");
  }
}

// Login origins are for the visible browser only. A service request must never
// send its headers or replay its form on a redirect, even to a university IdP.
function createReader(ctx, jar, origin, loginOrigins, authRequired) {
  const http = createHttpClient(ctx, {
    jar, allowedOrigins: [origin], allowedSites: [parseUrl(origin).host],
    onOriginDenied() { throw errors.networkDenied("academic_origin_denied"); },
  });

  async function request(url, init = {}) {
    const target = resolveTarget(url, origin + "/");
    const method = (init.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "POST") throw errors.invalidInput("academic_method_invalid");
    const response = await http.request(target, { ...init, method, redirect: "manual" });
    const { status, headers } = response;
    if (status >= 200 && status < 300) return response;
    if (status === 401) throw authRequired();
    if (status >= 300 && status < 400) {
      const location = headers.get("location");
      if (!location) throw errors.invalidResponse("academic_redirect_missing");
      const next = parseUrl(resolveTarget(location, target));
      if (loginOrigins.includes(next.origin)) throw authRequired();
      if (next.origin !== origin) throw errors.networkDenied("academic_redirect_denied");
      if (/(^|\/)(login|signin|cas)([./]|$)/i.test(next.path)) throw authRequired();
      throw errors.invalidResponse("academic_unexpected_redirect");
    }
    if (status === 403) throw errors.business("academic_forbidden", "当前账号无权访问此教务服务");
    if (status === 408 || status === 429 || status >= 500) {
      const seconds = Number(headers.get("retry-after"));
      const retryAfter = Number.isInteger(seconds) && seconds > 0 && seconds <= 86400 ? seconds : undefined;
      throw errors.unavailable({ reason: "academic_http_" + status, retryAfter });
    }
    throw errors.invalidResponse("academic_http_" + status);
  }

  async function text(url, init) {
    const body = await (await request(url, init)).text();
    if (body.trimStart().startsWith("<") && /password|维护|maintenance/i.test(body)) {
      const doc = loadHtml(body);
      if (/维护|under maintenance/i.test(doc.one("title")?.text() ?? "")) {
        throw errors.unavailable({ reason: "academic_maintenance" });
      }
      if (doc.one('form input[type="password"]')) throw authRequired();
    }
    return body;
  }

  return {
    authRequired, text,
    async json(url, init) {
      const body = await text(url, init);
      try {
        return JSON.parse(body);
      } catch {
        throw errors.invalidResponse("academic_json_invalid");
      }
    },
  };
}

export function createAcademicPortal({
  id, namespace, name, entry, loginOrigins = [], cookieUrls = [entry], instructions, verify, read,
}) {
  const { origin, host, scheme } = parseUrl(entry);
  const origins = [...new Set([origin, ...loginOrigins])];
  if (scheme !== "https" || origins.length > 16 ||
      origins.some(url => parseUrl(url).origin !== url || !url.startsWith("https://")) ||
      !cookieUrls.length || cookieUrls.length > 16 || new Set(cookieUrls).size !== cookieUrls.length ||
      cookieUrls.some(url => parseUrl(url).origin !== origin)) {
    throw new TypeError("Invalid academic portal origins");
  }
  const credential = defineCredential(namespace, id);
  const cookieScope = { allowedSites: [host] };
  const authRequired = () => errors.authRequired({ account: id });
  const isExpired = err => err?.code === "authentication_required" && err.accountId === id &&
    !errors.isHostError(err) && !errors.isCancelled(err);
  const reader = (ctx, jar) => createReader(ctx, jar, origin, loginOrigins, authRequired);

  async function save(ctx, jar, previous) {
    jar.prune(ctx.now());
    const cookies = jar.toJSON();
    if (!cookies.length) throw authRequired();
    if (JSON.stringify(cookies) !== JSON.stringify(previous)) {
      await credential.setJSON(ctx, { cookies }, { type: "cookie", scope: [origin + "/"] });
    }
  }

  async function verified(ctx, jar) {
    const subject = await verify(reader(ctx, jar), ctx);
    if (subject !== true && !(typeof subject === "string" && subject.trim())) {
      throw errors.invalidResponse("academic_unverified");
    }
    return {
      status: "authenticated", checkedAt: new Date(ctx.now()).toISOString(),
      ...(subject === true ? {} : { accountId: subject }),
    };
  }

  async function login(ctx) {
    if (!ctx.browser?.interact) throw errors.inputUnavailable("academic_browser_required");
    let verifiedLogin;
    const result = await ctx.browser.interact({
      url: entry, origins, cookieUrls, title: name, doneLabel: "已完成登录",
      async onCheck(snapshot) {
        // Wait for confirmation, including on portals requiring several web pages.
        if (snapshot.trigger !== "manual") return { done: false };
        const retry = { done: false, hint: "请完成学校登录并进入教务服务后重试" };
        if (snapshot.url && parseUrl(snapshot.url).origin !== origin) return retry;
        const jar = createCookieJar([], cookieScope);
        for (const bucket of snapshot.cookies ?? []) {
          if (!cookieUrls.includes(bucket.url)) continue;
          const records = (bucket.cookies ?? []).filter(c =>
            c && (!c.domain || String(c.domain).toLowerCase().replace(/^\./, "") === host));
          jar.ingestBrowserCookies(bucket.url, records, ctx.now());
        }
        if (!jar.cookies.length) return retry;
        try {
          const state = await verified(ctx, jar);
          verifiedLogin = { state, jar };
          return { done: true };
        } catch (err) {
          if (isExpired(err)) return retry;
          throw err;
        }
      },
    });
    if (result.status === "closed") throw errors.cancelled({ reason: "academic_login_closed" });
    if (result.status === "timedOut") throw errors.authTimeout("academic_login_timeout");
    if (result.status !== "completed" || !verifiedLogin) throw authRequired();
    await save(ctx, verifiedLogin.jar);
    return verifiedLogin.state;
  }

  async function withSession(ctx, run, checking = false) {
    const saved = await credential.getJSON(ctx);
    if (!saved && checking) return { status: "signedOut" };
    const cookies = Array.isArray(saved?.cookies) ? saved.cookies : [];
    const jar = createCookieJar(cookies.filter(c => c?.domain === host), cookieScope);
    jar.prune(ctx.now());
    if (!jar.cookies.length) throw authRequired();
    const result = await run(jar);
    await save(ctx, jar, cookies);
    return result;
  }

  const account = defineAccount({
    id, name, credentials: [credential], login,
    instructions: instructions ?? "在校方网页完成登录，进入教务服务后点击“已完成登录”。",
    async status(ctx) {
      try {
        return await withSession(ctx, jar => verified(ctx, jar), true);
      } catch (err) {
        if (isExpired(err)) return { status: "expired" };
        throw err;
      }
    },
    async logout(ctx) {
      await credential.delete(ctx);
      return { status: "signedOut" };
    },
  });
  const capabilities = Object.fromEntries(Object.entries(read).map(([key, handler]) => [key, {
    account, credentials: [credential],
    run: (ctx, params = {}) => withSession(ctx, jar => handler(reader(ctx, jar), params, ctx)),
  }]));
  return { account, origins, capabilities };
}
