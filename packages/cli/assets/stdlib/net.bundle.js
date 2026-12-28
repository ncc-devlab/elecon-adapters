var __typeError = (msg) => {
  throw TypeError(msg);
};
var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
var __privateSet = (obj, member, value, setter) => (__accessCheck(obj, member, "write to private field"), setter ? setter.call(obj, value) : member.set(obj, value), value);

// src/net.ts
var MULTI_LABEL_PUBLIC_SUFFIXES = /* @__PURE__ */ new Set([
  "edu.cn",
  "ac.cn",
  "gov.cn",
  "com.cn",
  "org.cn",
  "net.cn",
  "mil.cn",
  "co.uk",
  "ac.uk",
  "gov.uk",
  "org.uk",
  "edu.au",
  "com.au",
  "gov.au",
  "org.au",
  "co.jp",
  "ac.jp",
  "go.jp",
  "or.jp",
  "ne.jp",
  "edu.tw",
  "com.tw",
  "gov.tw",
  "org.tw",
  "edu.hk",
  "com.hk",
  "gov.hk",
  "org.hk",
  "edu.sg",
  "com.sg",
  "gov.sg",
  "ac.kr",
  "co.kr",
  "go.kr",
  "or.kr",
  "com.br",
  "edu.br",
  "gov.br",
  "co.in",
  "ac.in",
  "edu.in",
  "gov.in"
]);
function isPublicSuffix(domain) {
  const normalized = domain.toLowerCase().replace(/^\./, "");
  if (!normalized.includes(".")) return true;
  return MULTI_LABEL_PUBLIC_SUFFIXES.has(normalized);
}
function parseUrl(value) {
  if (typeof value !== "string" || /[\s\\]/.test(value)) {
    throw new Error("invalid_url");
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("invalid_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:" || url.username || url.password || !/^[a-z0-9.-]+$/.test(url.hostname) || url.port === "0") {
    throw new Error("invalid_url");
  }
  return {
    scheme: url.protocol === "https:" ? "https" : "http",
    host: url.hostname,
    origin: url.origin,
    path: url.pathname,
    query: url.search,
    hash: url.hash
  };
}
function resolveUrl(value, base) {
  if (typeof value !== "string" || !value || /[\s\\]/.test(value)) {
    throw new Error("invalid_redirect");
  }
  parseUrl(base);
  let resolved;
  try {
    resolved = new URL(value, base).href;
  } catch {
    throw new Error("invalid_redirect");
  }
  parseUrl(resolved);
  return resolved;
}
function encodeForm(fields = {}) {
  return Object.entries(fields).filter(([, value]) => value !== void 0 && value !== null).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");
}
function domainMatches(host, domain, options) {
  const normHost = host.toLowerCase();
  const normDomain = domain.toLowerCase().replace(/^\./, "");
  if (!normHost || !normDomain) return false;
  if (normHost !== normDomain && !normHost.endsWith(`.${normDomain}`)) return false;
  if (options?.allowedSites?.length) {
    const site = options.allowedSites.find((root) => normHost === root || normHost.endsWith(`.${root}`));
    return site ? normDomain === site || normDomain.endsWith(`.${site}`) : normHost === normDomain;
  }
  if (normHost === normDomain) return true;
  return !isPublicSuffix(normDomain);
}
function pathMatches(path, prefix) {
  return path === prefix || path.startsWith(prefix) && (prefix.endsWith("/") || path[prefix.length] === "/");
}
function validPair(cookie) {
  return Boolean(
    cookie && typeof cookie.name === "string" && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(cookie.name) && typeof cookie.value === "string" && !Array.from(cookie.value).some(
      (char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127 || char === ";" || char === ","
    )
  );
}
function cookieId(cookie) {
  return `${cookie.domain}
${cookie.path}
${cookie.name}`;
}
function normalizeBrowserCookies(url, records, options) {
  const target = parseUrl(url);
  if (!Array.isArray(records)) throw new Error("invalid_cookies");
  return records.filter(validPair).map((raw) => {
    const domain = (raw.domain || target.host).toLowerCase().replace(/^\./, "");
    if (!domainMatches(target.host, domain, options)) {
      throw new Error("cookie_domain_mismatch");
    }
    const pathKnown = typeof raw.path === "string" && raw.path.startsWith("/");
    const cookie = {
      name: raw.name,
      value: raw.value,
      domain,
      hostOnly: !raw.domain,
      path: pathKnown ? raw.path : target.path,
      isSecure: raw.isSecure ?? target.scheme === "https",
      isHttpOnly: raw.isHttpOnly ?? false,
      ...pathKnown ? {} : { pathKnown: false, capturedUrl: `${target.origin}${target.path}` }
    };
    if (typeof raw.expiresDate === "number" && Number.isFinite(raw.expiresDate) && raw.expiresDate >= 0) {
      cookie.expiresDate = raw.expiresDate;
    }
    if (raw.sameSite === "Lax" || raw.sameSite === "Strict" || raw.sameSite === "None") {
      cookie.sameSite = raw.sameSite;
    }
    return cookie;
  });
}
function mergeCookies(existing, incoming, options) {
  const seen = /* @__PURE__ */ new Set();
  const dedupedIncoming = incoming.slice().reverse().filter((cookie) => {
    if (cookie.pathKnown === false) return true;
    const key = cookieId(cookie);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).reverse();
  const unknownGroups = new Set(
    dedupedIncoming.filter((c) => c.pathKnown === false).map((c) => `${cookieId(c)}
${c.capturedUrl ?? ""}`)
  );
  const known = new Set(dedupedIncoming.filter((c) => c.pathKnown !== false).map(cookieId));
  const kept = existing.filter((c) => {
    if (c.pathKnown !== false) return !known.has(cookieId(c));
    if (unknownGroups.has(`${cookieId(c)}
${c.capturedUrl ?? ""}`)) return false;
    const capturedHost = c.capturedUrl ? parseUrl(c.capturedUrl).host : c.domain;
    return !dedupedIncoming.some(
      (next) => next.pathKnown !== false && next.name === c.name && (next.hostOnly ? capturedHost === next.domain : domainMatches(capturedHost, next.domain, options)) && pathMatches(c.path, next.path)
    );
  });
  return [...kept, ...dedupedIncoming];
}
function cookieMatches(cookie, target, now, options) {
  return validPair(cookie) && typeof cookie.domain === "string" && typeof cookie.path === "string" && (cookie.hostOnly ? target.host === cookie.domain : domainMatches(target.host, cookie.domain, options)) && pathMatches(target.path, cookie.path) && (!cookie.isSecure || target.scheme === "https") && (cookie.expiresDate == null || cookie.expiresDate > now) && (cookie.pathKnown !== false || cookie.capturedUrl === `${target.origin}${target.path}`);
}
function replaceBrowserCookiesForUrl(existing, url, records, options) {
  const target = parseUrl(url);
  const remaining = existing.filter(
    (cookie) => !cookieMatches(cookie, target, Number.NEGATIVE_INFINITY, options)
  );
  return mergeCookies(remaining, normalizeBrowserCookies(url, records, options), options);
}
function unpackCookies(source) {
  if (!source) return [];
  if (Array.isArray(source)) return source;
  return Array.isArray(source.cookies) ? source.cookies : [];
}
function cookieHeader(source, url, now = Date.now(), options) {
  const target = parseUrl(url);
  return unpackCookies(source).filter((cookie) => cookieMatches(cookie, target, now, options)).map((cookie, index) => ({ cookie, index })).sort((a, b) => b.cookie.path.length - a.cookie.path.length || a.index - b.index).map(({ cookie }) => `${cookie.name}=${cookie.value}`).join("; ");
}
function browserCookiesForUrl(source, url, now = Date.now(), options) {
  const target = parseUrl(url);
  return unpackCookies(source).filter((cookie) => cookieMatches(cookie, target, now, options)).map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    path: cookie.path,
    isSecure: cookie.isSecure,
    isHttpOnly: cookie.isHttpOnly,
    ...cookie.hostOnly ? {} : { domain: cookie.domain },
    ...cookie.expiresDate == null ? {} : { expiresDate: cookie.expiresDate },
    ...cookie.sameSite == null ? {} : { sameSite: cookie.sameSite }
  }));
}
function parseSetCookie(line, url, now = Date.now(), options) {
  const target = parseUrl(url);
  const fields = line.split(";");
  const equal = fields[0].indexOf("=");
  if (equal <= 0) return null;
  const cookie = {
    name: fields[0].slice(0, equal).trim(),
    value: fields[0].slice(equal + 1).trim(),
    domain: target.host,
    hostOnly: true,
    path: target.path.slice(0, target.path.lastIndexOf("/")) || "/",
    isSecure: false,
    isHttpOnly: false
  };
  let maxAge;
  for (const field of fields.slice(1)) {
    const [rawName, ...rest] = field.trim().split("=");
    const name = rawName.toLowerCase();
    const value = rest.join("=").trim();
    if (name === "domain") {
      const domain = value.toLowerCase().replace(/^\./, "");
      if (!domain || !domainMatches(target.host, domain, options)) return null;
      cookie.domain = domain;
      cookie.hostOnly = false;
    } else if (name === "path" && value.startsWith("/")) {
      cookie.path = value;
    } else if (name === "secure") {
      cookie.isSecure = true;
    } else if (name === "httponly") {
      cookie.isHttpOnly = true;
    } else if (name === "max-age" && /^-?\d+$/.test(value)) {
      maxAge = Number(value);
    } else if (name === "expires" && Number.isFinite(Date.parse(value))) {
      cookie.expiresDate = Date.parse(value);
    } else if (name === "samesite") {
      const normalized = value.slice(0, 1).toUpperCase() + value.slice(1).toLowerCase();
      if (normalized === "Lax" || normalized === "Strict" || normalized === "None") {
        cookie.sameSite = normalized;
      }
    }
  }
  if (maxAge !== void 0 && Number.isFinite(maxAge)) {
    cookie.expiresDate = maxAge <= 0 ? 0 : now + maxAge * 1e3;
  }
  return validPair(cookie) ? cookie : null;
}
var _cookies, _options;
var CookieJar = class {
  constructor(initial = [], options) {
    __privateAdd(this, _cookies);
    __privateAdd(this, _options);
    __privateSet(this, _cookies, initial.map((c) => ({ ...c })));
    __privateSet(this, _options, options);
  }
  get cookies() {
    return __privateGet(this, _cookies);
  }
  set cookies(next) {
    __privateSet(this, _cookies, Array.isArray(next) ? next.map((c) => ({ ...c })) : []);
  }
  headerFor(url, now = Date.now()) {
    return cookieHeader(__privateGet(this, _cookies), url, now, __privateGet(this, _options));
  }
  browserCookiesFor(url, now = Date.now()) {
    return browserCookiesForUrl(__privateGet(this, _cookies), url, now, __privateGet(this, _options));
  }
  ingestSetCookies(setCookieLines, url, now = Date.now()) {
    const received = setCookieLines.map((line) => parseSetCookie(line, url, now, __privateGet(this, _options))).filter((c) => c !== null);
    if (received.length) {
      __privateSet(this, _cookies, mergeCookies(__privateGet(this, _cookies), received, __privateGet(this, _options)).filter(
        (c) => c.expiresDate == null || c.expiresDate > now
      ));
    }
    return received;
  }
  ingestBrowserCookies(url, records, now = Date.now()) {
    const normalized = normalizeBrowserCookies(url, records, __privateGet(this, _options));
    __privateSet(this, _cookies, mergeCookies(__privateGet(this, _cookies), normalized, __privateGet(this, _options)).filter(
      (c) => c.expiresDate == null || c.expiresDate > now
    ));
    return normalized;
  }
  replaceBrowserCookies(url, records, now = Date.now()) {
    __privateSet(this, _cookies, replaceBrowserCookiesForUrl(__privateGet(this, _cookies), url, records, __privateGet(this, _options)).filter(
      (c) => c.expiresDate == null || c.expiresDate > now
    ));
  }
  prune(now = Date.now()) {
    __privateSet(this, _cookies, __privateGet(this, _cookies).filter((c) => c.expiresDate == null || c.expiresDate > now));
  }
  toJSON() {
    return __privateGet(this, _cookies).map((c) => ({ ...c }));
  }
};
_cookies = new WeakMap();
_options = new WeakMap();
function createCookieJar(initial = [], options) {
  return new CookieJar(initial, options);
}
function createNetError(message, code, extra) {
  const err = new Error(message);
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}
function isFetchContext(value) {
  return typeof value === "object" && value !== null && typeof value.fetch === "function";
}
function createHttpClient(ctxOrOptions, maybeOptions = {}) {
  const hasCtx = isFetchContext(ctxOrOptions);
  const options = hasCtx ? maybeOptions : ctxOrOptions ?? {};
  const fetchFn = hasCtx ? ctxOrOptions.fetch.bind(ctxOrOptions) : globalThis.fetch ?? (() => {
    throw new TypeError("Missing fetch implementation");
  });
  const nowFn = hasCtx && typeof ctxOrOptions.now === "function" ? () => ctxOrOptions.now() : () => {
    const eleconNow = globalThis.elecon?.now;
    return typeof eleconNow === "function" ? eleconNow() : Date.now();
  };
  const defaultMaxRedirects = options.maxRedirects ?? 8;
  if (!Number.isInteger(defaultMaxRedirects) || defaultMaxRedirects < 0 || defaultMaxRedirects > 30) {
    throw createNetError("redirect_limit_invalid", "input_invalid_request");
  }
  const scopeOptions = options.allowedSites ? { allowedSites: options.allowedSites } : void 0;
  const jar = options.jar ?? new CookieJar([], scopeOptions);
  const allowedOriginSet = options.allowedOrigins ? options.allowedOrigins instanceof Set ? options.allowedOrigins : new Set(options.allowedOrigins) : null;
  const now = nowFn;
  const baseHeaders = {
    ...options.userAgent ? { "User-Agent": options.userAgent } : {},
    ...options.defaultHeaders || {}
  };
  async function request(initialUrl, init = {}) {
    const maxRedirects = init.maxRedirects ?? defaultMaxRedirects;
    if (!Number.isInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 30) {
      throw createNetError("redirect_limit_invalid", "input_invalid_request");
    }
    let url = initialUrl;
    let method = (init.method || "GET").toUpperCase();
    let body = init.body;
    let headers = { ...init.headers || {} };
    const redirectMode = init.redirect ?? "follow";
    const tunnel = init.tunnel ?? options.tunnel;
    const timeoutMs = init.timeoutMs ?? options.timeoutMs;
    const signal = init.signal;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      let target = parseUrl(url);
      if (options.rewriteUrl) {
        url = options.rewriteUrl(url, hop, target);
        target = parseUrl(url);
      }
      if (allowedOriginSet && !allowedOriginSet.has(target.origin)) {
        if (options.onOriginDenied) options.onOriginDenied(target);
        throw createNetError("redirect_origin_denied", "network_denied");
      }
      const currentNow = now();
      const activeCookies = options.getCookies ? options.getCookies(url, target) : jar.cookies;
      const cookie = cookieHeader(activeCookies, url, currentNow, scopeOptions);
      const requestHeaders = {
        ...baseHeaders,
        ...headers
      };
      for (const key of Object.keys(requestHeaders)) {
        if (key.toLowerCase() === "cookie") delete requestHeaders[key];
      }
      if (cookie) requestHeaders.Cookie = cookie;
      const response = await fetchFn(url, {
        method,
        headers: requestHeaders,
        ...body === void 0 ? {} : { body },
        redirect: "manual",
        ...tunnel !== void 0 ? { tunnel } : {},
        ...timeoutMs !== void 0 ? { timeoutMs } : {},
        ...signal !== void 0 ? { signal } : {}
      });
      const setCookieLines = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
      const received = setCookieLines.map((line) => parseSetCookie(line, url, now(), scopeOptions)).filter((c) => c !== null);
      if (received.length) {
        if (options.onCookies) {
          await options.onCookies(received, url, target);
        } else {
          jar.cookies = mergeCookies(jar.cookies, received, scopeOptions).filter(
            (c) => c.expiresDate == null || c.expiresDate > now()
          );
        }
      }
      const isRedirectStatus = response.status === 301 || response.status === 302 || response.status === 303 || response.status === 307 || response.status === 308;
      const location = isRedirectStatus ? response.headers.get?.("location") ?? null : null;
      if (!isRedirectStatus || !location) return response;
      if (redirectMode === "manual") return response;
      if (redirectMode === "error") throw createNetError("redirect_disallowed", "network_denied");
      if (init.followBodyRedirects === false && body !== void 0 && (response.status === 307 || response.status === 308)) {
        return response;
      }
      if (hop === maxRedirects) throw createNetError("redirect_limit", "redirect_limit");
      const resolved = resolveUrl(location, url);
      const next = options.rewriteRedirect ? options.rewriteRedirect(resolved, hop) : resolved;
      if (response.status === 303 || (response.status === 301 || response.status === 302) && method === "POST") {
        if (method !== "HEAD") method = "GET";
        body = void 0;
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase().startsWith("content-")) delete headers[key];
        }
      }
      const cross = parseUrl(next).origin !== target.origin;
      if (cross) {
        if (body !== void 0 && method !== "GET" && method !== "HEAD") {
          throw createNetError("cross_origin_replay_denied", "network_denied");
        }
        headers = {};
      }
      url = next;
    }
    throw createNetError("redirect_limit", "redirect_limit");
  }
  return {
    jar,
    request,
    async getText(url, init) {
      const response = await request(url, init);
      if (!response.ok) {
        const code = response.status >= 500 || response.status === 429 ? "source_unavailable" : "source_response_invalid";
        throw createNetError(`http_${response.status}`, code, { status: response.status });
      }
      return await response.text();
    },
    async getJSON(url, init) {
      const text = await this.getText(url, init);
      return JSON.parse(text);
    },
    async postForm(url, fields = {}, init = {}) {
      return request(url, {
        ...init,
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          ...init.headers || {}
        },
        body: encodeForm(fields)
      });
    },
    async postJSON(url, value, init = {}) {
      return request(url, {
        ...init,
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          ...init.headers || {}
        },
        body: JSON.stringify(value)
      });
    }
  };
}
export {
  CookieJar,
  browserCookiesForUrl,
  cookieHeader,
  createCookieJar,
  createHttpClient,
  domainMatches,
  encodeForm,
  mergeCookies,
  normalizeBrowserCookies,
  parseSetCookie,
  parseUrl,
  replaceBrowserCookiesForUrl,
  resolveUrl
};
/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
 * Built-in virtual module `elecon:net` for QuickJS script sandbox.
 * RFC 6265 cookie jar (with Android WebView unknown-scope handling),
 * safe manual-redirect HTTP client, URL validation, and form encoding.
 */
