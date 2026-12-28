import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultBrowserDeviceExtract,
  defaultBrowserDeviceInject,
  getDeviceId,
  getDeviceIdentity,
  offlineVpn,
  probeDirectReachable,
  queryTrustedDevices,
  resetDeviceId,
  setDeviceId,
  trustCurrentDevice,
  untrustDevices,
  vpnAccount,
  vpnDeviceDataset,
  vpnSession,
  vpnStateCred,
  XIDIAN_ATRUST_ENDPOINTS,
  XIDIAN_ATRUST_NODE_SHA256,
  XIDIAN_ATRUST_ORIGIN,
  XIDIAN_IDS_ORIGIN,
  xidianAtrust,
  xidianAtrustTunnel,
} from "../src/index.js";

function createMockContext({ gatewayHandlers, interact }) {
  const creds = new Map();
  const storageData = new Map();
  const fetchCalls = [];
  const encoder = new TextEncoder();

  const ctx = {
    now: () => 1_760_000_000_000,
    log: () => {},
    credentials: {
      async get(key, address = {}) {
        const ns = address.namespace ?? "default";
        const val = creds.get(`${ns}/${key}`);
        return val === undefined ? null : { namespace: ns, key, value: val };
      },
      async set(key, value, options = {}) {
        const ns = options.namespace ?? "default";
        creds.set(`${ns}/${key}`, String(value));
      },
      async delete(key, address = {}) {
        const ns = address.namespace ?? "default";
        creds.delete(`${ns}/${key}`);
      },
      open(namespace) {
        return {
          get: (k) => ctx.credentials.get(k, { namespace }).then((r) => r?.value ?? null),
          set: (k, v, o = {}) => ctx.credentials.set(k, v, { ...o, namespace }),
          delete: (k) => ctx.credentials.delete(k, { namespace }),
        };
      },
    },
    storage: {
      open(datasetId) {
        return {
          async get(key) {
            return storageData.get(`${datasetId}:${key}`) ?? null;
          },
          async set(key, value) {
            storageData.set(`${datasetId}:${key}`, value);
          },
          async save(key, value) {
            storageData.set(`${datasetId}:${key}`, value);
          },
          async delete(key) {
            storageData.delete(`${datasetId}:${key}`);
          },
        };
      },
    },
    async fetch(url, init = {}) {
      fetchCalls.push({ url, init });
      const parsed = new URL(url);
      const reply = await gatewayHandlers(parsed, init);
      const bodyStr = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? {});
      const bodyBytes = encoder.encode(bodyStr);
      const rawHeaders = reply.headers ?? { "content-type": ["application/json"] };
      return {
        status: reply.status ?? 200,
        ok: (reply.status ?? 200) >= 200 && (reply.status ?? 200) < 300,
        url,
        headers: {
          get(name) {
            const key = Object.keys(rawHeaders).find((k) => k.toLowerCase() === name.toLowerCase());
            return key ? rawHeaders[key].join(", ") : null;
          },
          getSetCookie() {
            const key = Object.keys(rawHeaders).find((k) => k.toLowerCase() === "set-cookie");
            return key ? [...rawHeaders[key]] : [];
          },
          raw() {
            return JSON.parse(JSON.stringify(rawHeaders));
          },
        },
        async text() {
          return bodyStr;
        },
        async json() {
          return JSON.parse(bodyStr);
        },
        async bytes() {
          return bodyBytes;
        },
      };
    },
    browser: interact ? { interact } : undefined,
    errors: {
      cancelled: () => Object.assign(new Error("input_cancelled"), { code: "input_cancelled" }),
    },
  };
  return { ctx, creds, storageData, fetchCalls };
}

test("xidian-vpn kit exports declarative account, session, tunnel, internal dataset, and pinned TLS metadata", () => {
  assert.equal(XIDIAN_ATRUST_ORIGIN, "https://atrust.xidian.edu.cn");
  assert.equal(XIDIAN_IDS_ORIGIN, "https://ids.xidian.edu.cn");
  assert.equal(XIDIAN_ATRUST_NODE_SHA256.length, 64);
  assert.equal(vpnAccount.id, "vpn");
  assert.equal(vpnSession.id, "main");
  assert.equal(xidianAtrustTunnel.id, "atrust");
  assert.deepEqual(xidianAtrustTunnel.endpoints, [...XIDIAN_ATRUST_ENDPOINTS]);
  assert.deepEqual(xidianAtrustTunnel.tls?.pinnedSha256, [XIDIAN_ATRUST_NODE_SHA256]);
  assert.equal(vpnStateCred.address, "xidian.vpn/atrust_state");
  assert.equal(vpnDeviceDataset.id, "vpn-device");
  assert.equal(typeof xidianAtrust.deviceTrustPageRoutes.queries.devices, "function");
  assert.equal(typeof xidianAtrust.deviceTrustPageRoutes.actions.trust, "function");
});

test("xidian-vpn session syncs WebView reportEnv inject/extract, manages deviceId internally, and supports trusted-device bind/unbind + auto passportToken", async () => {
  const webviewUa =
    "Mozilla/5.0 (Linux; Android 15; SyntheticDevice) AppleWebKit/537.36 Mobile Safari/537.36";

  let currentTrusted = false;
  let issued = null;

  const { ctx, creds, fetchCalls } = createMockContext({
    gatewayHandlers: async (parsed, init) => {
      if (parsed.pathname === "/passport/v1/public/authConfig") {
        const cookie = String(init.headers?.cookie ?? "");
        const loggedIn = cookie.includes("sid=synthetic-sid");
        return {
          body: {
            code: 0,
            data: {
              isLogin: loggedIn ? 1 : 0,
              csrfToken: "csrf-synth-1",
              // aTrust v2.5.x hardcodes 0 before per-user ACL evaluation
              passportTokenEnable: 0,
              authServerInfoList: [],
            },
          },
        };
      }
      if (parsed.pathname === "/passport/v1/user/onlineInfo") {
        return {
          body: {
            code: 0,
            data: { username: "student-synthetic" },
          },
        };
      }
      if (parsed.pathname === "/passport/v1/security/passportTokenExchange") {
        if (!currentTrusted) {
          return { body: { code: 75500313, message: "device untrusted" } };
        }
        issued = "synthetic-pt-1";
        return {
          body: {
            code: 0,
            data: { passportToken: issued, username: "student-synthetic" },
          },
        };
      }
      if (parsed.pathname === "/passport/v1/security/queryDevice") {
        return {
          body: {
            code: 0,
            data: {
              selfId: "row-synth-1",
              currentTrustStatus: currentTrusted ? 1 : 0,
              currentTrustDeviceCount: currentTrusted ? 1 : 0,
              maxDeviceCount: 50,
              deviceTrusted: currentTrusted,
              trustDeviceConfig: {
                enable: true,
                enableSelfBind: 1,
                pcLimit: 3,
                mobileLimit: 2,
                deviceTrustedByOne: 0,
                enableNetworkZone: 0,
              },
              data: [
                {
                  id: "row-synth-1",
                  deviceName: "Elecon Client",
                  deviceType: "SDPClient",
                  os: "Linux",
                  osVersion: "",
                  browser: "aTrust Client/2.4.10.50",
                  mac: "",
                  lastLoginIp: "192.0.2.10",
                  lastLoginTime: "2026-12-28 20:00:00",
                  lastLoginAddress: "LAN",
                  trustStatus: currentTrusted ? 1 : 0,
                  onlineStatus: true,
                },
              ],
            },
          },
        };
      }
      if (parsed.pathname === "/passport/v1/security/trustDevice") {
        currentTrusted = true;
        return { body: { code: 0, data: {} } };
      }
      if (parsed.pathname === "/passport/v1/security/untrustDevice") {
        currentTrusted = false;
        return { body: { code: 0, data: {} } };
      }
      if (parsed.pathname === "/passport/v1/public/passportTokenOffline") {
        return { body: { code: 0, data: {} } };
      }
      if (parsed.pathname === "/passport/v1/user/logout") {
        return { body: { code: 0, data: {} } };
      }
      return { status: 404, body: { code: 404 } };
    },
    interact: async (opts) => {
      assert.equal(opts.extract, defaultBrowserDeviceExtract);
      assert.equal(opts.inject, defaultBrowserDeviceInject);
      assert.equal(Array.isArray(opts.args), true);
      assert.equal(opts.args[1], XIDIAN_ATRUST_ORIGIN);
      assert.deepEqual(opts.origins, [XIDIAN_ATRUST_ORIGIN, XIDIAN_IDS_ORIGIN]);
      const check = await opts.onCheck({
        trigger: "cookie",
        url: `${XIDIAN_ATRUST_ORIGIN}/portal/#!/service_center`,
        value: null,
        userAgent: webviewUa,
        extracted: {
          origin: XIDIAN_ATRUST_ORIGIN,
          userAgent: webviewUa,
          fingerprint: "synth-fp-abc123",
          gatewayDeviceId: null,
        },
        cookies: [
          {
            url: XIDIAN_ATRUST_ORIGIN,
            cookies: [
              {
                name: "sid",
                value: "synthetic-sid",
                domain: "atrust.xidian.edu.cn",
                path: "/",
                isSecure: true,
                isHttpOnly: true,
              },
            ],
          },
        ],
      });
      assert.equal(check.done, true);
      return { status: "completed", value: check.value, cookies: [] };
    },
  });

  // 1. Verify before login is signedOut; queryTrustedDevices safely reports hasSession=false
  assert.equal((await vpnSession.verify(ctx)).status, "signedOut");
  assert.equal((await queryTrustedDevices(ctx)).hasSession, false);

  // 2. Caller can explicitly save a deviceId (managed inside internal per-gateway store)
  const customId = "0123456789abcdef0123456789abcdef";
  const savedIdView = await setDeviceId(ctx, customId);
  assert.equal(savedIdView.deviceFingerprint, "012345…cdef");
  assert.equal(await getDeviceId(ctx), customId);
  assert.equal((await getDeviceIdentity(ctx)).deviceId, undefined);

  // 3. Acquire injects the persisted deviceId into WebView, syncs UA/fingerprint, and caches 75500313 rejection
  const acquired = await vpnSession.acquire(ctx);
  assert.equal(acquired.status, "authenticated");
  assert.equal(acquired.accountId, "student-synthetic");

  const authConfigCall = fetchCalls.find((c) => c.url.includes("/passport/v1/public/authConfig"));
  assert.equal(authConfigCall?.init?.headers?.["user-agent"], webviewUa);
  assert.equal(authConfigCall?.init?.tunnel, "direct");

  const saved1 = JSON.parse(creds.get("xidian.vpn/atrust_state"));
  assert.equal(saved1.device_id, customId);
  assert.equal(saved1.passport_token, null);
  assert.ok(saved1.passport_token_rejected_reason?.includes("75500313"));

  const idAfterLogin = await getDeviceIdentity(ctx, { includeRaw: true });
  assert.equal(idAfterLogin.deviceId, customId);
  assert.equal(idAfterLogin.userAgent, webviewUa);
  assert.equal(idAfterLogin.fingerprint, "synth-fp-abc123");

  // 4. Subsequent verify skips doomed passportTokenExchange while cached 75500313 applies
  const exchangesBeforeVerify = fetchCalls.filter((c) =>
    c.url.includes("/passport/v1/security/passportTokenExchange"),
  ).length;
  assert.equal((await vpnSession.verify(ctx)).status, "authenticated");
  assert.equal(
    fetchCalls.filter((c) => c.url.includes("/passport/v1/security/passportTokenExchange")).length,
    exchangesBeforeVerify,
  );

  // 5. queryTrustedDevices + trustCurrentDevice binds terminal and auto-obtains 30-day passportToken
  const devList = await queryTrustedDevices(ctx);
  assert.equal(devList.hasSession, true);
  assert.equal(devList.currentTrusted, false);
  assert.equal(devList.devices.length, 1);

  const bound = await trustCurrentDevice(ctx);
  assert.equal(bound.outcome.status, "trusted");
  assert.equal(bound.passportTokenObtained, true);
  assert.equal(bound.view.currentTrusted, true);
  assert.equal(bound.view.hasPassportToken, true);

  const saved2 = JSON.parse(creds.get("xidian.vpn/atrust_state"));
  assert.equal(saved2.passport_token, issued);
  assert.equal(saved2.passport_token_rejected_reason, null);

  // 6. Graceful offline preserves passportToken; untrustDevices unbinds current selfId
  const off = await offlineVpn(ctx);
  assert.deepEqual(off, { status: "offline", preservedPassportToken: true });

  const unbound = await untrustDevices(ctx);
  assert.equal(unbound.outcome, "untrusted");
  assert.deepEqual(unbound.untrustedIds, ["row-synth-1"]);
  assert.equal(unbound.view.currentTrusted, false);

  // 7. Logout deletes session state but preserves per-gateway deviceId; resetDeviceId rotates it
  assert.equal((await vpnSession.logout(ctx)).status, "signedOut");
  assert.equal(creds.has("xidian.vpn/atrust_state"), false);
  assert.equal(await getDeviceId(ctx), customId);

  const rotated = await resetDeviceId(ctx);
  assert.notEqual(await getDeviceId(ctx), customId);
  assert.ok(rotated.deviceFingerprint?.includes("…"));
});

test("probeDirectReachable uses direct fetch with bounded timeoutMs", async () => {
  const seen = [];
  const fakeCtx = {
    async fetch(url, init) {
      seen.push({ url, init });
      return { status: 200, ok: true, headers: { get: () => null } };
    },
  };
  const ok = await probeDirectReachable(fakeCtx, "https://rs.xidian.edu.cn", { timeoutMs: 2000 });
  assert.equal(ok, true);
  assert.equal(seen[0].init.tunnel, "direct");
  assert.equal(seen[0].init.timeoutMs, 2000);
});
