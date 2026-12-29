import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { compilePackageProject } from "@elecon/cli";
import { createMockContext, withMockElecon } from "@elecon/sdk/testing";
import { assertValidSchema } from "../../test-support.mjs";
import {
  acquirePortal,
  campusCapabilities,
  dormLedgerCred,
  dormPageRouter,
  ORIGIN,
  portalCred,
} from "../src/index.js";

const projectDir = fileURLToPath(new URL("..", import.meta.url));

const VALID_PORTAL_CRED = JSON.stringify({
  portalToken: "tok-demo-123",
  principal: "demo",
  cookies: [
    {
      name: "CAMPUS_SID",
      value: "sid-demo-123",
      domain: "example3.sandbox.elecon.app",
      hostOnly: true,
      path: "/",
      isSecure: true,
      isHttpOnly: true,
    },
  ],
});

describe("Example 3: Interactive Web Auth + Settings + Card/QR + Write Idempotency + PackagePage", () => {
  it("compiles with browser permission, settings, locales, and zero-egress PackagePage asset", async () => {
    const compiled = await compilePackageProject(projectDir);
    assert.equal(compiled.length, 1);
    const { manifest, assets } = compiled[0].source;
    assert.equal(manifest.id, "example-sandbox-campus");
    assert.equal(manifest.browser, true);
    assert.equal(manifest.settings.fields[0].id, "dorm_room");
    assert.equal(manifest.pages[0].template, "package");
    assert.equal(manifest.pages[0].asset, "assets/dorm.html");
    assert.ok(assets.has("assets/dorm.html"));
    assert.ok(manifest.localization.messages.zh["error.dorm_night_lock"]);
    assert.ok(manifest.localization.messages.en["error.dorm_night_lock"]);
  });

  it("completes browser.interact with Cookie + localStorage extraction via onCheck", async () => {
    const ctx = createMockContext({
      browser: {
        async interact(opts) {
          assert.deepEqual(opts.extractStorage, ["portal_token"]);
          const check = await opts.onCheck({
            trigger: "manual",
            url: opts.url,
            value: null,
            cookies: [{ url: `${ORIGIN}/`, cookies: [{ name: "CAMPUS_SID", value: "sid-1", path: "/" }] }],
            storage: { portal_token: "pt-1" },
          });
          assert.equal(check.done, true);
          return { status: "completed", value: check.value, cookies: [], storage: { portal_token: "pt-1" } };
        },
      },
      routes: {
        [`${ORIGIN}/auth/verify`]: { status: 200, json: { ok: true, uid: "demo", displayName: "赵综合" } },
      },
    });
    const state = await withMockElecon(ctx, () => acquirePortal(ctx));
    assert.equal(state.status, "authenticated");
    assert.equal((await portalCred.getJSON(ctx)).portalToken, "pt-1");
  });

  it("throws configuration_required when dorm_room setting is unset", async () => {
    const ctx = createMockContext({
      credentials: { "sandbox.campus/portal_session": VALID_PORTAL_CRED },
    });
    await assert.rejects(
      withMockElecon(ctx, () => campusCapabilities["energy.meters"](ctx, {})),
      { code: "configuration_required" },
    );
  });

  it("validates card.balance, card.transactions (non-negative amountMinor), card.qr, energy, and climate reads", async () => {
    const ctx = createMockContext({
      now: Date.parse("2026-09-10T12:00:00Z"),
      credentials: { "sandbox.campus/portal_session": VALID_PORTAL_CRED },
      storage: { prefs: { room: "A-302" } },
      routes: {
        [`${ORIGIN}/card/api/balance`]: {
          status: 200,
          json: { balanceMinor: 12850, currency: "CNY", status: "normal", cardNumberMasked: "****8842" },
        },
        [`${ORIGIN}/card/api/transactions`]: {
          status: 200,
          json: {
            currency: "CNY",
            hasMore: true,
            nextCursor: "2",
            items: [
              { id: "tx-1", occurredAt: "2026-09-10T12:18:00+08:00", merchant: "食堂", amountMinor: -1450, balanceAfterMinor: 12850, kind: "expense" },
              { id: "tx-2", occurredAt: "2026-09-10T07:50:00+08:00", merchant: "充值", amountMinor: 10000, balanceAfterMinor: 14300, kind: "topup" },
            ],
          },
        },
        [`${ORIGIN}/card/api/qr`]: {
          status: 200,
          json: { qrPayload: "ELECON-DEMO-QR:v1:abc", ttlSeconds: 30, expiresAt: "2026-09-10T12:00:30Z" },
        },
        [`${ORIGIN}/energy/api/meters?room=A-302`]: {
          status: 200,
          json: { meters: [{ id: "elec-A-302", name: "电表", kind: "electricity", remainingValue: 64.5, unit: "kWh" }] },
        },
        [`${ORIGIN}/energy/api/usage?room=A-302`]: {
          status: 200,
          json: { meterId: "elec-A-302", unit: "kWh", points: [{ date: "2026-09-10", usage: 3.7 }] },
        },
        [`${ORIGIN}/dorm/api/devices?room=A-302`]: {
          status: 200,
          json: { devices: [{ id: "ac-A-302", name: "A-302 空调", minTempC: 18, maxTempC: 30 }] },
        },
        [`${ORIGIN}/dorm/api/status?deviceId=ac-A-302`]: {
          status: 200,
          json: { deviceId: "ac-A-302", online: true, power: "on", mode: "cool", currentTempC: 26.5, targetTempC: 24 },
        },
      },
    });

    assertValidSchema("card.balance", await withMockElecon(ctx, () => campusCapabilities["card.balance"](ctx, {})));
    const txs = assertValidSchema("card.transactions", await withMockElecon(ctx, () => campusCapabilities["card.transactions"](ctx, {})));
    assert.equal(txs.items[0].amountMinor, 1450);
    assert.equal(txs.items[0].direction, "debit");
    assert.equal(txs.items[1].direction, "credit");

    assertValidSchema("card.qr", await withMockElecon(ctx, () => campusCapabilities["card.qr"](ctx, {})));
    assertValidSchema("energy.meters", await withMockElecon(ctx, () => campusCapabilities["energy.meters"](ctx, {})));
    assertValidSchema("energy.usage", await withMockElecon(ctx, () => campusCapabilities["energy.usage"](ctx, {})));
    assertValidSchema("climate.devices", await withMockElecon(ctx, () => campusCapabilities["climate.devices"](ctx, {})));
    assertValidSchema("climate.status", await withMockElecon(ctx, () => campusCapabilities["climate.status"](ctx, { deviceId: "ac-A-302" })));
    assertValidSchema("page.query", await withMockElecon(ctx, () => dormPageRouter.query(ctx, { query: "dorm_summary" })));
  });

  it("enforces credentials.flush() before write, retains unknown on 504 without retry, and maps 422 to business error", async () => {
    let flushedBeforeFetch = false;
    let commandFetchCount = 0;

    const ctx = createMockContext({
      credentials: { "sandbox.campus/portal_session": VALID_PORTAL_CRED },
      storage: { prefs: { room: "A-302" } },
      fetch: async (url, init) => {
        commandFetchCount += 1;
        flushedBeforeFetch = ctx.credentials.flushCount >= commandFetchCount;
        assert.ok(init.headers["x-idempotency-key"], "Write MUST include X-Idempotency-Key");
        if (url.includes("scenario=timeout")) {
          return { status: 504, json: { code: "gateway_timeout" } };
        }
        if (url.includes("scenario=rejected")) {
          return { status: 422, json: { code: "dorm_night_lock", message: "夜间锁定" } };
        }
        return { status: 200, json: { applied: true } };
      },
    });

    // 1. Normal applied write
    const okOut = assertValidSchema(
      "climate.command",
      await withMockElecon(ctx, () =>
        campusCapabilities["climate.command"](ctx, {
          deviceId: "ac-A-302",
          command: "temperature",
          settings: { power: true, mode: "cool", targetTemperature: 25 },
        }),
      ),
    );
    assert.equal(okOut.status, "applied");
    assert.equal(flushedBeforeFetch, true, "credentials.flush() MUST complete before write HTTP dispatch");
    assert.equal((await dormLedgerCred.getJSON(ctx)).state, "applied");

    // 2. 504 timeout -> returns `unknown` and MUST NOT retry (fetch count increments by exactly 1!)
    const callsBeforeTimeout = commandFetchCount;
    const unknownOut = assertValidSchema(
      "climate.command",
      await withMockElecon(ctx, () =>
        campusCapabilities["climate.command"](ctx, {
          deviceId: "ac-A-302",
          command: "temperature",
          settings: { targetTemperature: 25 },
          scenario: "timeout",
        }),
      ),
    );
    assert.equal(unknownOut.status, "unknown");
    assert.equal(commandFetchCount, callsBeforeTimeout + 1, "Timeout MUST NOT auto-retry write!");

    // 3. 422 rejected -> script_business_error
    await assert.rejects(
      withMockElecon(ctx, () =>
        campusCapabilities["climate.command"](ctx, {
          deviceId: "ac-A-302",
          command: "mode",
          settings: { mode: "cool" },
          scenario: "rejected",
        }),
      ),
      (err) => err?.code === "script_business_error" && String(err?.businessCode).endsWith(":dorm_night_lock"),
    );

    // 4. PackagePage action routes through the exact same write-safety path
    const pageAct = assertValidSchema(
      "page.action",
      await withMockElecon(ctx, () =>
        dormPageRouter.action(ctx, { action: "set_temp", input: JSON.stringify({ targetTempC: 26 }) }),
      ),
    );
    assert.equal(pageAct.status, "succeeded");
  });
});
