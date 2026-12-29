// Example 3: Interactive Web Auth (Cookie + localStorage), Settings (configRequired),
// Card Balance/Tx/QR, Energy, Write Idempotency + Unknown Timeout Retention, and Zero-Egress PackagePage.
import {
  defineAccount,
  defineCredential,
  defineDataset,
  definePageRouter,
  defineSession,
  defineSetting,
  errors,
} from "@elecon/sdk";
import { bytesToHex, randomBytes } from "elecon:crypto";
import { createCookieJar } from "elecon:net";

export const ORIGIN = "https://example3.sandbox.elecon.app";
const PORTAL_AUTH_URL = `${ORIGIN}/auth/portal`;
const PORTAL_VERIFY_URL = `${ORIGIN}/auth/verify`;

export const portalCred = defineCredential("sandbox.campus", "portal_session");
export const dormLedgerCred = defineCredential("sandbox.campus", "dorm_last_command");

export const prefsDataset = defineDataset({
  id: "prefs",
  kind: "storage",
  maxEntries: 16,
  maxBytes: 8192,
});

export const roomSetting = defineSetting({
  id: "dorm_room",
  dataset: prefsDataset,
  key: "room",
  kind: "text",
  label: { zh: "宿舍房间号", en: "Dorm Room" },
  description: { zh: "填写宿舍房间号（沙箱示例：A-302）", en: "Enter dorm room (sandbox example: A-302)" },
  maxBytes: 64,
});

function authHeaders(saved, url) {
  const cookie = createCookieJar(saved.cookies ?? []).headerFor(url);
  return {
    cookie,
    "x-portal-token": saved.portalToken,
  };
}

export async function verifyPortal(ctx) {
  const saved = await portalCred.getJSON(ctx);
  if (!saved?.portalToken || !saved?.cookies?.length) {
    return { status: "signedOut" };
  }
  const res = await ctx.fetch(PORTAL_VERIFY_URL, {
    redirect: "manual",
    headers: authHeaders(saved, PORTAL_VERIFY_URL),
  });
  if (res.status === 200) {
    const data = await res.json();
    if (data?.ok) {
      return { status: "authenticated", accountId: "campus", principal: data.uid };
    }
  }
  if (res.status === 401) {
    return { status: "expired" };
  }
  throw errors.unavailable({ reason: `portal_verify_http_${res.status}` });
}

export async function acquirePortal(ctx) {
  if (!ctx.browser?.interact) {
    throw errors.authRequired({ account: "campus", reason: "browser_required" });
  }
  const result = await ctx.browser.interact({
    url: PORTAL_AUTH_URL,
    title: "示例综合大学门户登录",
    origins: [ORIGIN],
    cookieUrls: [`${ORIGIN}/`],
    extractStorage: ["portal_token"],
    doneLabel: "已完成登录",
    async onCheck(snapshot) {
      const portalToken = snapshot.storage?.portal_token?.trim();
      const jar = createCookieJar();
      for (const bucket of snapshot.cookies ?? []) {
        jar.ingestBrowserCookies(bucket.url || `${ORIGIN}/`, bucket.cookies ?? []);
      }
      if (!portalToken || !jar.headerFor(PORTAL_VERIFY_URL)) {
        return { done: false, hint: "请在页面点击登录后重试（需同时包含 CAMPUS_SID 与 portal_token）" };
      }
      const probe = await ctx.fetch(PORTAL_VERIFY_URL, {
        redirect: "manual",
        headers: {
          cookie: jar.headerFor(PORTAL_VERIFY_URL),
          "x-portal-token": portalToken,
        },
      });
      if (probe.status !== 200) return { done: false, hint: "会话核验未通过" };
      const info = await probe.json();
      if (!info?.ok) return { done: false };
      return { done: true, value: { cookies: jar.toJSON(), portalToken, principal: info.uid } };
    },
  });

  if (result.status === "closed") {
    throw errors.cancelled({ reason: "portal_login_closed" });
  }
  if (result.status === "timedOut") {
    throw errors.authTimeout("portal_login_timeout");
  }
  const session = result.value;
  if (!session?.portalToken || !session?.cookies?.length) {
    throw errors.authRequired({ account: "campus", reason: "portal_login_incomplete" });
  }
  await portalCred.setJSON(ctx, session, { type: "token" });
  ctx.log("info", "campus_portal_authenticated");
  return { status: "authenticated", accountId: "campus", principal: session.principal };
}

export async function logoutPortal(ctx) {
  await portalCred.delete(ctx);
  await dormLedgerCred.delete(ctx);
  return { status: "signedOut" };
}

export const portalSession = defineSession({
  id: "portal",
  accountId: "campus",
  methodId: "interactive-web",
  credentials: [portalCred, dormLedgerCred],
  verify: verifyPortal,
  acquire: acquirePortal,
  logout: logoutPortal,
});

export const campusAccount = defineAccount({
  id: "campus",
  name: "示例综合大学门户账号",
  instructions: "网页交互登录（演示账号 demo / elecon123），登录后自动提取 HttpOnly Cookie 与 localStorage.portal_token。",
  sessions: [portalSession],
  status: verifyPortal,
  login: acquirePortal,
  logout: logoutPortal,
});

async function portalFetchJson(ctx, pathWithQuery, init = {}) {
  const saved = await portalCred.getJSON(ctx);
  if (!saved?.portalToken || !saved?.cookies?.length) {
    throw portalSession.authRequired({ reason: "portal_not_logged_in" });
  }
  const url = `${ORIGIN}${pathWithQuery}`;
  const res = await ctx.fetch(url, {
    redirect: "manual",
    ...init,
    headers: {
      ...authHeaders(saved, url),
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401) {
    throw portalSession.authRequired({ reason: "portal_session_expired" });
  }
  if (res.status >= 500) {
    const retryAfter = Number.parseInt(res.headers?.get?.("retry-after") ?? "", 10);
    throw errors.unavailable({ retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined });
  }
  if (!res.ok) {
    throw errors.unavailable({ reason: `portal_http_${res.status}` });
  }
  try {
    return await res.json();
  } catch {
    throw errors.invalidResponse(`portal_invalid_json:${pathWithQuery}`);
  }
}

async function cardBalance(ctx) {
  const data = await portalFetchJson(ctx, "/card/api/balance");
  if (typeof data?.balanceMinor !== "number") throw errors.invalidResponse("card_missing_balance");
  return {
    ...(data.cardNumberMasked ? { cardNumberMasked: String(data.cardNumberMasked) } : {}),
    status: data.status === "normal" ? "active" : "unknown",
    balance: {
      amountMinor: Math.trunc(data.balanceMinor),
      currency: String(data.currency || "CNY"),
    },
    ...(data.updatedAt ? { balanceUpdatedAt: String(data.updatedAt) } : {}),
  };
}

async function cardTransactions(ctx, params = {}) {
  const sp = new URLSearchParams();
  if (params.cursor) sp.set("cursor", String(params.cursor));
  if (params.size) sp.set("limit", String(params.size));
  const q = sp.toString();
  const data = await portalFetchJson(ctx, `/card/api/transactions${q ? `?${q}` : ""}`);
  if (!Array.isArray(data?.items)) throw errors.invalidResponse("card_tx_missing_items");

  const currency = String(data.currency || "CNY");
  const items = data.items.map((tx) => {
    const rawMinor = Math.trunc(Number(tx.amountMinor ?? 0));
    const direction =
      tx.kind === "refund"
        ? "refund"
        : tx.kind === "topup" || rawMinor > 0
          ? "credit"
          : "debit";
    return {
      transactionId: String(tx.id),
      time: String(tx.occurredAt),
      // Schema invariant: transaction amountMinor is ALWAYS non-negative; sign is carried by `direction`!
      amountMinor: Math.abs(rawMinor),
      currency,
      direction,
      ...(tx.merchant ? { merchant: String(tx.merchant) } : {}),
      ...(typeof tx.balanceAfterMinor === "number" ? { balanceAfterMinor: Math.trunc(tx.balanceAfterMinor) } : {}),
      status: "final",
    };
  });

  return {
    items,
    hasNext: Boolean(data.hasMore),
    ...(data.nextCursor ? { cursor: String(data.nextCursor) } : {}),
  };
}

async function cardQr(ctx) {
  const issuedAt = new Date(ctx.now()).toISOString();
  const data = await portalFetchJson(ctx, "/card/api/qr", { method: "POST" });
  if (typeof data?.qrPayload !== "string" || !data.qrPayload.trim()) {
    throw errors.invalidResponse("card_qr_missing_payload");
  }
  const ttlSec = Math.min(60, Math.max(5, Number(data.ttlSeconds ?? 30)));
  const expiresAt = data.expiresAt || new Date(ctx.now() + ttlSec * 1000).toISOString();
  return {
    qrPayload: data.qrPayload.trim(),
    issuedAt,
    expiresAt,
    purpose: "校园卡付款码",
  };
}

async function energyMeters(ctx) {
  // Missing user setting MUST throw `configuration_required` (never fabricate empty meters!)
  const room = await roomSetting.require(ctx);
  const data = await portalFetchJson(ctx, `/energy/api/meters?room=${encodeURIComponent(room)}`);
  if (!Array.isArray(data?.meters)) throw errors.invalidResponse("energy_missing_meters");
  return {
    items: data.meters.map((m) => ({
      meterId: String(m.id),
      type: m.kind === "electricity" ? "electricity" : m.kind === "water" ? "water" : "unknown",
      unit: String(m.unit || "kWh"),
      label: String(m.name || m.id),
      room,
      ...(typeof m.remainingValue === "number" ? { remaining: m.remainingValue } : {}),
    })),
  };
}

async function energyUsage(ctx) {
  const room = await roomSetting.require(ctx);
  const data = await portalFetchJson(ctx, `/energy/api/usage?room=${encodeURIComponent(room)}`);
  if (!Array.isArray(data?.points)) throw errors.invalidResponse("energy_missing_points");
  return {
    items: data.points.map((pt) => ({
      room,
      meterId: String(data.meterId || `elec-${room}`),
      type: "electricity",
      usage: Number(pt.usage ?? 0),
      unit: String(data.unit || "kWh"),
      from: `${pt.date}T00:00:00Z`,
      to: `${pt.date}T23:59:59Z`,
    })),
  };
}

async function climateDevices(ctx) {
  const room = await roomSetting.require(ctx);
  const data = await portalFetchJson(ctx, `/dorm/api/devices?room=${encodeURIComponent(room)}`);
  if (!Array.isArray(data?.devices)) throw errors.invalidResponse("climate_missing_devices");
  return {
    bindingMode: "account",
    items: data.devices.map((d) => ({
      deviceId: String(d.id),
      label: String(d.name),
      accountId: "campus",
      minTemperature: Number(d.minTempC ?? 18),
      maxTemperature: Number(d.maxTempC ?? 30),
      modes: ["cool", "heat", "fan", "dry", "auto"],
      commands: ["power", "temperature", "mode"],
    })),
  };
}

async function climateStatus(ctx, params = {}) {
  const deviceId = String(params.deviceId || "").trim();
  if (!deviceId) throw errors.invalidInput("deviceId is required");
  const data = await portalFetchJson(ctx, `/dorm/api/status?deviceId=${encodeURIComponent(deviceId)}`);
  return {
    deviceId: String(data.deviceId || deviceId),
    online: Boolean(data.online),
    power: data.power === "on",
    mode: ["cool", "heat", "fan", "dry", "auto"].includes(data.mode) ? data.mode : "auto",
    ...(typeof data.currentTempC === "number" ? { indoorTemperature: data.currentTempC } : {}),
    ...(typeof data.targetTempC === "number" ? { targetTemperature: Math.trunc(data.targetTempC) } : {}),
    ...(data.updatedAt ? { observedAt: String(data.updatedAt) } : {}),
  };
}

async function executeDormWrite(ctx, { deviceId, power, mode, targetTempC, scenario }) {
  const saved = await portalCred.getJSON(ctx);
  if (!saved?.portalToken || !saved?.cookies?.length) {
    throw portalSession.authRequired({ reason: "portal_not_logged_in" });
  }

  // CRITICAL WRITE-SAFETY PATTERN (ADR-040 / B4):
  // 1. Persist idempotency key and await `credentials.flush()` BEFORE dispatching side effect!
  const idempotencyKey = `cmd_${ctx.now()}_${bytesToHex(randomBytes(6))}`;
  await dormLedgerCred.setJSON(ctx, {
    idempotencyKey,
    deviceId,
    state: "in_flight",
    at: ctx.now(),
  });
  if (typeof ctx.credentials.flush === "function") {
    await ctx.credentials.flush();
  }

  const sp = new URLSearchParams();
  if (typeof scenario === "string" && scenario) sp.set("scenario", scenario);
  const url = `${ORIGIN}/dorm/api/command${sp.toString() ? `?${sp.toString()}` : ""}`;

  let res;
  try {
    res = await ctx.fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: {
        ...authHeaders(saved, url),
        "content-type": "application/json",
        "x-idempotency-key": idempotencyKey,
      },
      body: JSON.stringify({ deviceId, power, mode, targetTempC }),
    });
  } catch (err) {
    if (errors.isHostError(err) && !errors.isTimeout(err)) throw err;
    // Network/timeout with unknown side-effect outcome: NEVER auto-retry! Return `unknown`.
    ctx.log("warn", "dorm_command_outcome_unknown_network");
    return { status: "unknown" };
  }

  if (res.status === 504 || res.status === 408) {
    // Gateway timeout: command MAY have succeeded on dorm controller — retain `unknown`, NEVER retry!
    ctx.log("warn", "dorm_command_outcome_unknown_timeout");
    return { status: "unknown" };
  }
  if (res.status === 401) {
    throw portalSession.authRequired({ reason: "portal_expired_on_write" });
  }
  if (res.status === 422) {
    let body = {};
    try {
      body = await res.json();
    } catch {
      // ignore
    }
    throw errors.business(String(body.code || "dorm_command_rejected"), String(body.message || "指令被拒绝"));
  }
  if (!res.ok) {
    return { status: "unknown" };
  }

  const data = await res.json();
  await dormLedgerCred.setJSON(ctx, {
    idempotencyKey,
    deviceId,
    state: data?.applied ? "applied" : "accepted",
    at: ctx.now(),
  });
  return { status: data?.applied ? "applied" : "accepted" };
}

async function climateCommand(ctx, params = {}) {
  const deviceId = String(params.deviceId || "").trim();
  if (!deviceId) throw errors.invalidInput("deviceId is required");
  const settings = params.settings ?? {};
  return executeDormWrite(ctx, {
    deviceId,
    power: settings.power === false ? "off" : "on",
    mode: settings.mode ?? "cool",
    targetTempC: settings.targetTemperature,
    scenario: params.scenario,
  });
}

export const dormPageRouter = definePageRouter({
  queries: {
    async dorm_summary(ctx) {
      const room = await roomSetting.require(ctx);
      const [meters, status] = await Promise.all([
        energyMeters(ctx),
        climateStatus(ctx, { deviceId: `ac-${room}` }),
      ]);
      return { data: { room, meters: meters.items, climate: status } };
    },
  },
  actions: {
    async set_temp(ctx, input) {
      const room = await roomSetting.require(ctx);
      const targetTempC = Number(input?.targetTempC ?? 25);
      if (!Number.isInteger(targetTempC) || targetTempC < 18 || targetTempC > 30) {
        throw errors.invalidInput("targetTempC must be an integer between 18 and 30");
      }
      const res = await executeDormWrite(ctx, {
        deviceId: `ac-${room}`,
        power: "on",
        mode: "cool",
        targetTempC,
        scenario: input?.scenario,
      });
      return {
        status: res.status === "applied" ? "succeeded" : res.status === "unknown" ? "unknown" : "rejected",
        data: { room, targetTempC },
      };
    },
  },
});

export const campusCapabilities = {
  "card.balance": cardBalance,
  "card.transactions": cardTransactions,
  "card.qr": cardQr,
  "energy.meters": energyMeters,
  "energy.usage": energyUsage,
  "climate.devices": climateDevices,
  "climate.status": climateStatus,
  "climate.command": climateCommand,
};
