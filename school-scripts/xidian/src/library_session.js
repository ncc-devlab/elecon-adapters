/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Official OPAC/Chaoxing CAS flow; protocol reference: traintime_pda
// lib/repository/ids_session/library_session.dart (MPL-2.0). No remote JS runs.
import { serviceError } from "./service_session.js";
import {
  cookieHeader,
  isPrimaryLoginPage,
  mergeCookies,
  normalizeBrowserCookies,
  parseSetCookie,
  parseUrl,
  readSession,
  resolveUrl,
  saveSession,
} from "./session.js";

const IDS = "https://ids.xidian.edu.cn",
  CAS = "https://tyrzfw.chaoxing.com";
export const LIBRARY = "https://mfindxidian.libsp.cn";
const CALLBACK = `${LIBRARY}/find/sso/login/xidian/1`;
const ENTRY = `${CAS}/auth/xidian/cas/init?isLogout=0&refer=${encodeURIComponent(CALLBACK)}`;
const ORIGINS = new Set([IDS, CAS, LIBRARY]);
const empty = () => ({ version: 1, service: "library", cookies: [], data: {} });

// A clean child jar and an independent IDS jar; redirects are followed only
// during exchange. Business API calls never forward the JWT through redirects.
async function clientFor(ctx, session = empty()) {
  const ids = await readSession(ctx, "ids");
  return {
    session,
    ids,
    async request(url, init = {}) {
      const target = parseUrl(url);
      if (!ORIGINS.has(target.origin)) throw serviceError("network_denied");
      const jar = target.origin === IDS ? ids : session;
      const cookie = jar ? cookieHeader(jar, url, ctx.now()) : "";
      const response = await ctx.fetch(url, {
        ...init,
        headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}) },
        redirect: "manual",
      });
      const received = response.headers
        .getSetCookie()
        .map((line) => parseSetCookie(line, url, ctx.now()))
        .filter(Boolean);
      if (jar && received.length) {
        jar.cookies = mergeCookies(jar.cookies, received).filter(
          (c) => c.expiresDate == null || c.expiresDate > ctx.now(),
        );
        if (jar === ids) await saveSession(ctx, "ids", ids);
      }
      return response;
    },
  };
}

function headers(session) {
  return {
    "Content-Type": "application/json;charset=utf-8",
    Referer: `${LIBRARY}/`,
    jwtOpacAuth: session.data.token,
    mappingPath: "",
    ...(session.data.groupCode ? { groupCode: session.data.groupCode } : {}),
  };
}

export async function libraryJSON(client, path, data) {
  const response = await client.request(`${LIBRARY}${path}`, {
    method: "POST",
    headers: headers(client.session),
    body: JSON.stringify(data),
  });
  if (response.status === 401) throw serviceError("authentication_required");
  if (!response.ok || (response.status >= 300 && response.status < 400)) throw serviceError();
  const payload = await response.json();
  if (String(payload?.code ?? payload?.errorCode ?? payload?.errCode) === "401")
    throw serviceError("authentication_required");
  if (payload?.success === false || (payload?.code != null && String(payload.code) !== "0"))
    throw serviceError();
  return payload;
}

const probeParams = {
  page: 1,
  rows: 1,
  searchType: 1,
  searchContent: "",
  sortType: 0,
  startDate: null,
  endDate: null,
};
async function prove(client) {
  const payload = await libraryJSON(client, "/find/loanInfo/loanList", probeParams);
  if (!Array.isArray(payload?.data?.searchResult)) throw serviceError();
}
function receipt(ctx, subject) {
  return { status: "authenticated", accountId: subject, checkedAt: new Date(ctx.now()).toISOString() };
}

export async function verifyLibrary(ctx) {
  const saved = await readSession(ctx, "library");
  if (!saved?.data?.token) return { status: "signedOut" };
  const client = await clientFor(ctx, saved);
  const subject = client.ids?.data?.verifiedSubject;
  if (!subject || saved.data.idsSubject !== subject) return { status: "expired" };
  try {
    await prove(client);
  } catch (error) {
    if (error?.code === "authentication_required") return { status: "expired" };
    throw error;
  }
  await saveSession(ctx, "library", saved);
  return receipt(ctx, subject);
}

function casFields(html) {
  const fields = {};
  for (const key of ["data", "enc", "displayName"]) {
    const match = new RegExp(`\\b${key}\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")\\s*[,}]`).exec(html);
    if (!match) throw serviceError();
    fields[key] = JSON.parse(match[1]);
    if (typeof fields[key] !== "string" || fields[key].length > 32000) throw serviceError();
  }
  for (const key of ["time", "userRole"]) {
    const match = new RegExp(`\\b${key}\\s*:\\s*(\\d+)\\s*[,}]`).exec(html);
    if (!match) throw serviceError();
    fields[key] = match[1];
  }
  return fields;
}

export async function exchangeLibrary(ctx) {
  const client = await clientFor(ctx);
  const subject = client.ids?.data?.verifiedSubject;
  if (!subject || !client.ids?.cookies?.length) throw serviceError("authentication_required");
  let url = ENTRY,
    exchanged = false;
  for (let hop = 0; hop < 16; hop++) {
    const target = parseUrl(url);
    if (!ORIGINS.has(target.origin)) throw serviceError("network_denied");
    if (target.origin === LIBRARY) {
      const u = new URL(url),
        hash = u.hash.indexOf("?");
      const token =
        u.searchParams.get("jwt") || new URLSearchParams(hash < 0 ? "" : u.hash.slice(hash + 1)).get("jwt");
      if (token) {
        if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 16000)
          throw serviceError();
        client.session.data = { token, idsSubject: subject };
        client.session.cookies = mergeCookies(
          client.session.cookies,
          normalizeBrowserCookies(`${LIBRARY}/`, [
            { name: "jwt", value: token, path: "/", isSecure: true },
            { name: "jwtHeader", value: "jwtOpacAuth", path: "/", isSecure: true },
          ]),
        );
        break;
      }
    }
    const response = await client.request(url);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw serviceError();
      url = resolveUrl(location, url);
      continue;
    }
    if (!response.ok) throw serviceError();
    const body = await response.text();
    if (target.origin === CAS && target.path === "/auth/xidian/cas/init") {
      // Official init is an HTML redirect and also sets firstReferer. Follow
      // only its fixed IDS callback, without evaluating the page's scripts.
      const redirect = /window\.location(?:\.href)?\s*=\s*("(?:[^"\\]|\\.)*")/.exec(body);
      const expected = `${IDS}/authserver/login?service=${encodeURIComponent(`${CAS}/auth/xidian/cas/index`)}`;
      if (!redirect || JSON.parse(redirect[1]) !== expected) throw serviceError();
      url = expected;
      continue;
    }
    if (target.origin === IDS && isPrimaryLoginPage(url, body)) throw serviceError("authentication_required");
    if (target.origin !== CAS || target.path !== "/auth/xidian/cas/index" || exchanged) throw serviceError();
    const fields = casFields(body);
    const login = await client.request(`${CAS}/auth/xidian/cas/login?${new URLSearchParams(fields)}`);
    if (!login.ok || (await login.json())?.status !== true) throw serviceError();
    exchanged = true;
    url = `${CALLBACK}?${new URLSearchParams({ data: fields.data, time: fields.time, enc: fields.enc })}`;
  }
  if (!client.session.data.token) throw serviceError();
  const group = await libraryJSON(client, "/find/homePage/getGroupCode", { mappingPath: "" });
  const code = group?.data?.groupCode;
  if (!["string", "number"].includes(typeof code) || !String(code).trim() || String(code).length > 100)
    throw serviceError();
  client.session.data.groupCode = String(code);
  // Neither a redirect, JWT claims nor a public group code proves login.
  await prove(client);
  await saveSession(ctx, "library", client.session);
  return receipt(ctx, subject);
}

export async function libraryClient(ctx) {
  const saved = await readSession(ctx, "library");
  if (!saved?.data?.token) throw serviceError("authentication_required");
  saved.cookies = mergeCookies(
    saved.cookies,
    normalizeBrowserCookies(`${LIBRARY}/`, [
      { name: "jwt", value: saved.data.token, path: "/", isSecure: true },
      { name: "jwtHeader", value: "jwtOpacAuth", path: "/", isSecure: true },
    ]),
  );
  const client = await clientFor(ctx, saved);
  if (!saved.data.groupCode) {
    const result = await libraryJSON(client, "/find/homePage/getGroupCode", { mappingPath: "" });
    const group = result?.data?.groupCode;
    if (!["string", "number"].includes(typeof group) || !String(group).trim()) throw serviceError();
    saved.data.groupCode = String(group);
    await saveSession(ctx, "library", saved);
  }
  return client;
}
