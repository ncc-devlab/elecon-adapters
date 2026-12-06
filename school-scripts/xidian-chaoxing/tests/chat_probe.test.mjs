import assert from "node:assert/strict";
import test from "node:test";
import { chatContext, chatProbe } from "../src/chat_probe.js";

test("message fetch diagnostics record bounded durations and fixed phases without private values", async () => {
  const logs = [];
  let clock = 100;
  const marker = new Error("PRIVATE_BODY_COOKIE_NAME");
  const ctx = chatContext({
    now: () => clock,
    log: (_, message) => logs.push(message),
    fetch: async (url) => {
      clock += 37;
      if (url.includes("fail")) throw marker;
      return { ok: true, status: 200 };
    },
  });
  for (const path of [
    "joined_chatgroups",
    "contacts/users",
    "messageroaming",
    "user_channels/list",
    "chatgroups/PRIVATE/mute/PRIVATE",
    "chatgroups/PRIVATE/white/users/PRIVATE",
  ])
    await ctx.fetch(`https://a1-vip6.easemob.com/PRIVATE/${path}?token=PRIVATE`);
  await assert.rejects(
    ctx.fetch("https://a1-vip6.easemob.com/PRIVATE/messageroaming?fail=PRIVATE"),
    (error) => error === marker,
  );
  assert.deepEqual(
    logs.map((row) => /stage=(\d+)/.exec(row)[1]),
    ["18", "18", "29", "30", "31", "32", "29"],
  );
  assert.ok(logs.every((row) => row.includes("ms=37") && row.endsWith("1")));
  assert.match(logs[0], /flags=1\?{6}1$/);
  assert.match(logs[1], /flags=0\?{6}1$/);
  assert.match(logs.at(-1), /event=failed http=0/);
  assert.ok(logs.every((row) => !/PRIVATE|https|Cookie/.test(row)));
  chatProbe(ctx, 18, "ok", 200, [], -20);
  assert.match(logs.at(-1), /ms=0 /);
  chatProbe(ctx, 18, "ok", 200, [], 999999);
  assert.match(logs.at(-1), /ms=120000 /);
});
