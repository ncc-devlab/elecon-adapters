import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveContractPath } from "@elecon/cli";
import { dataObjects } from "@elecon/cli/testing-data";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { ACCOUNT_URL } from "../src/account.js";
import {
  messagesConversations,
  messagesEnrich,
  messagesHistory,
  messagesImage,
  messagesSend,
} from "../src/chat.js";
import { activityWebRef, messagesOpen } from "../src/message_web.js";
import { incoming } from "../src/messages.js";
import { decode, encode, one, str, sub } from "../src/protobuf.js";

const ajv = new Ajv2020({ strict: true, addUsedSchema: false });
addFormats(ajv);
function valid(cap, data) {
  const validator = ajv.compile(
    JSON.parse(readFileSync(resolveContractPath("schema", `${cap}.schema.json`), "utf8")),
  );
  assert.equal(validator(data), true, JSON.stringify(validator.errors));
}
const target = {
  accountId: "123456",
  conversationId: "789012",
  conversationKind: "group",
};
const jid = (id) => encode([[2, id]]);
function message({
  id = 9007199254740993n,
  from = "456789",
  to = "789012",
  type = 2,
  content = 0,
  media = [],
  text = "Synthetic text",
  recalled,
  action,
  recallId,
  attachment,
  ns = 2,
} = {}) {
  return encode([
    [1, id],
    [2, jid(from)],
    [3, jid(to)],
    [4, 1800000000000n + (id % 100n)],
    [5, ns],
    [
      6,
      encode([
        [1, type],
        [2, jid(from)],
        [3, jid(to)],
        [4, encode([[1, content], [2, text], ...media, ...(action ? [[10, action]] : [])])],
        ...(recalled ? [[6, recalled]] : []),
        ...(recallId
          ? [
              [
                5,
                encode([
                  [1, "msgId"],
                  [2, 7],
                  [6, recallId],
                ]),
              ],
            ]
          : []),
        ...(attachment
          ? [
              [
                5,
                encode([
                  [1, "attachment"],
                  [6, JSON.stringify(attachment)],
                ]),
              ],
            ]
          : []),
      ]),
    ],
  ]);
}
const encoded = (bytes) => ({ msg: Buffer.from(bytes).toString("base64") });
const provision = (code = 0) =>
  encode([
    [8, 3],
    [9, encode([[8, encode([[1, code]])]])],
  ]);
const ack = (clientId, code = 0) =>
  encode([
    [8, 0],
    [
      9,
      encode([
        [1, encode([[1, code]])],
        [2, BigInt(clientId)],
        [3, 9007199254740999n],
        [8, 1800000000100n],
      ]),
    ],
  ]);
function harness({
  history,
  attendance,
  groups = [{ groupid: "789012", groupname: "Synthetic group" }],
  contacts = ["456780"],
  groupDetails = [{ id: "789012", mute: false, disabled: false }],
  admins = [],
  members = [],
  people = [
    { uid: 456789, name: "Synthetic sender" },
    { uid: 456780, name: "Synthetic peer" },
  ],
  image,
  memberMuted = false,
  permissionDelay = 0,
  allowlisted = { member: "456789", white: false },
  channels = { channel_infos: [] },
  fail,
  events = [],
} = {}) {
  const records = new Map([
    [
      "chaoxing",
      JSON.stringify({
        version: 1,
        serviceId: "chaoxing",
        accountId: "123456",
        accountLabel: "Synthetic",
        cookies: [
          {
            name: "SESSION",
            value: "SYNTHETIC_COOKIE",
            domain: "chaoxing.com",
            path: "/",
            isSecure: true,
          },
        ],
      }),
    ],
  ]);
  const calls = [],
    sent = [];
  let closed = 0,
    now = 1800000000000;
  const data = dataObjects(() => ctx.now());
  const ctx = {
    cache: data.cache,
    now: () => now++,
    credentials: {
      get: async (k) => (records.has(k) ? { value: records.get(k) } : null),
      set: async (k, v) => records.set(k, v),
      delete: async (k) => records.delete(k),
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const path = new URL(url).pathname;
      const failure = fail?.(url);
      if (failure?.code) throw failure;
      if (failure === "unauthenticated") return { ok: false, status: 401 };
      if (typeof failure === "number") return { ok: false, status: failure };
      if (failure) throw new Error("SYNTHETIC_FAILURE");
      let body;
      if (url === ACCOUNT_URL)
        body = {
          msg: {
            puid: 123456,
            uid: 456789,
            fid: 789012,
            name: "Synthetic",
            hxToken: "SYNTHETIC_TOKEN",
          },
        };
      else if (path.endsWith("getAttendInfo") && attendance)
        body = attendance(new URL(url).searchParams.get("activeId"));
      else if (path.endsWith("joined_chatgroups")) body = { data: groups };
      else if (path.endsWith("contacts/users")) body = { data: contacts };
      else if (path.includes("/mute/")) {
        now += permissionDelay;
        body = { data: memberMuted };
      } else if (path.includes("/white/users/")) body = { data: allowlisted };
      else if (path.endsWith("/admin")) body = { data: admins };
      else if (path.endsWith("/users") && path.includes("/chatgroups/")) body = { data: members };
      else if (new URL(url).hostname === "photo.chaoxing.com" || path.includes("/chatfiles/")) {
        if (typeof image === "function") return image(url, init);
        return {
          ok: true,
          status: 200,
          headers: { get: (name) => (name === "content-type" ? "image/png" : null) },
          arrayBuffer: async () => image,
        };
      } else if (path.includes("/chatgroups/"))
        body =
          typeof groupDetails === "string"
            ? groupDetails
            : {
                data: typeof groupDetails === "function" ? groupDetails(url) : groupDetails,
              };
      else if (path.endsWith("user_channels/list"))
        body = {
          data: typeof channels === "function" ? channels(url) : channels,
        };
      else if (path.endsWith("messageroaming"))
        body = typeof history === "function" ? history(init) : history;
      else if (path.endsWith("getUsers4C"))
        body = {
          result: 1,
          data: typeof people === "function" ? people(init) : people,
        };
      else throw new Error("unexpected_endpoint");
      return {
        ok: true,
        status: 200,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
      };
    },
    websocket: {
      open: async () => {},
      send: async (bytes) => sent.push(bytes),
      receive: async () => events.shift() ?? null,
      close: async () => {
        closed++;
      },
    },
  };
  return { ctx, records, calls, sent, closed: () => closed };
}
// Exercise the actual two-phase module flow; native ordering has its own tests.
async function completeConversations(ctx, params) {
  const directory = await messagesConversations(ctx, params);
  const patches = new Map();
  for (let offset = 0; offset < directory.items.length; offset += 8) {
    const result = await messagesEnrich(ctx, {
      accountId: params.accountId,
      items: directory.items
        .slice(offset, offset + 8)
        .map(({ conversationId, conversationKind }) => ({ conversationId, conversationKind })),
    });
    valid("messages.enrich", result);
    for (const row of result.items) patches.set(`${row.conversationKind}:${row.conversationId}`, row);
  }
  return {
    ...directory,
    items: directory.items.map((row) => ({
      ...row,
      ...patches.get(`${row.conversationKind}:${row.conversationId}`),
    })),
  };
}
test("conversation discovery separates groups/contacts, names and IM credentials", async () => {
  const h = harness({
    groups: [{ id: "9007199254740999", name: "Big group" }],
  });
  const result = await completeConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", result);
  assert.equal(result.coverage, "complete");
  assert.deepEqual(
    result.items.map((row) => [row.conversationKind, row.title]),
    [
      ["group", "Big group"],
      ["direct", "Synthetic peer"],
    ],
  );
  for (const { url, init } of h.calls.filter(({ url }) => url.includes("easemob"))) {
    assert.equal(init.headers.Cookie, undefined);
    assert.equal(init.headers.Authorization, "Bearer SYNTHETIC_TOKEN");
    assert.equal(new URL(url).hostname, "a1-vip6.easemob.com");
    assert.equal(init.redirect, "manual");
  }
  assert.ok(!h.records.get("chaoxing").includes("SYNTHETIC_TOKEN"));
});
test("partial discovery is explicit; total failure is not an empty list", async () => {
  const h = harness({ fail: (u) => u.endsWith("contacts/users") });
  assert.equal((await completeConversations(h.ctx, { accountId: "123456" })).coverage, "partial");
  await assert.rejects(
    completeConversations(harness({ fail: (u) => u.includes("easemob") }).ctx, {
      accountId: "123456",
    }),
  );
});
test("batched group details fill missing names by exact admitted ID only", async () => {
  const h = harness({
    groups: [{ groupid: "9007199254740993" }, { groupid: "789012", groupname: "Known directory name" }],
    groupDetails:
      '{"data":[{"id":9007199254740993,"name":"Resolved group"},{"id":"789012","name":"   "},{"id":"999999","name":"Stranger"}]}',
  });
  const result = await completeConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", result);
  assert.equal(result.items[0].conversationId, "9007199254740993");
  assert.equal(result.items[0].title, "Resolved group");
  assert.equal(result.items[1].title, "Known directory name");
  assert.ok(!JSON.stringify(result).includes("Stranger"));
  const request = h.calls.find(({ url }) => url.includes("/chatgroups/"));
  assert.match(request.url, /chatgroups\/9007199254740993,789012\?joined_time=true$/);
  assert.equal(request.init.headers.Cookie, undefined);
});
test("course description resolves exact course group before member-name fallback", async () => {
  for (const name of ["", "placeholder_789012"]) {
    const h = harness({
      groups: [{ groupid: "789012", groupname: "" }],
      contacts: [],
      groupDetails: [
        {
          id: "789012",
          name,
          description: JSON.stringify({
            courseInfo: { "courseid ": "9007199254740993", coursename: "Synthetic quantum mechanics" },
          }),
          owner: "456789",
          affiliations_count: 120,
        },
      ],
    });
    const patch = await messagesEnrich(h.ctx, {
      accountId: "123456",
      items: [{ conversationId: "789012", conversationKind: "group" }],
      fields: ["title", "hasContent", "lastMessageAt"],
    });
    assert.equal(patch.items[0].title, "Synthetic quantum mechanics");
    assert.equal(patch.items[0].avatarImages, undefined);
    assert.ok(
      !h.calls.some(
        ({ url }) => url.includes("/users?") || url.includes("getUsers4C") || url.includes("photo.chaoxing"),
      ),
    );
    const count = h.calls.length;
    const cached = await messagesEnrich(h.ctx, {
      accountId: "123456",
      items: [{ conversationId: "789012", conversationKind: "group" }],
      fields: ["title"],
    });
    assert.equal(cached.items[0].title, "Synthetic quantum mechanics");
    assert.equal(h.calls.length - count, 1, "fresh metadata only needs account proof");
  }
  for (const description of [
    "broken",
    "",
    JSON.stringify({ coursename: "Wrong level" }),
    JSON.stringify({ courseInfo: { coursename: 42 } }),
  ]) {
    const h = harness({
      contacts: [],
      groupDetails: [{ id: "789012", name: "Explicit title", description }],
    });
    const result = await messagesEnrich(h.ctx, {
      accountId: "123456",
      items: [{ conversationId: "789012", conversationKind: "group" }],
      fields: ["title"],
    });
    assert.equal(result.items[0].title, "Explicit title");
  }
});

test("selective images never republish metadata or accept malformed field selection", async () => {
  const h = harness({ groupDetails: [{ id: "789012", name: "Synthetic course" }] });
  const base = { accountId: "123456", items: [{ conversationId: "789012", conversationKind: "group" }] };
  const images = await messagesEnrich(h.ctx, { ...base, fields: ["avatarImages"] });
  assert.deepEqual(Object.keys(images.items[0]).sort(), ["conversationId", "conversationKind"]);
  assert.ok(!h.calls.some(({ url }) => url.includes("user_channels/list")));
  for (const fields of [[], ["title", "title"], ["other"], ["lastMessageAt"], "title", null]) {
    await assert.rejects(messagesEnrich(h.ctx, { ...base, fields }), { code: "input_invalid_request" });
  }
});

test("text refresh retains member samples without renewing their original age", async () => {
  const h = harness({
    contacts: [],
    groupDetails: [{ id: "789012", name: "Synthetic course" }],
    members: [{ owner: "456789" }],
  });
  let clock = 1800000000000;
  h.ctx.now = () => clock;
  const base = { accountId: "123456", items: [{ conversationId: "789012", conversationKind: "group" }] };
  await messagesEnrich(h.ctx, { ...base, fields: ["avatarImages"] });
  const first = (await h.ctx.cache.open("chat-enrichment").get("a123456.group.789012")).sample;
  assert.deepEqual(first.ids, ["456789"]);
  assert.equal(first.fetchedAt, new Date(clock).toISOString());

  clock += 240000;
  await messagesEnrich(h.ctx, { ...base, fields: ["title"] });
  const afterText = (await h.ctx.cache.open("chat-enrichment").get("a123456.group.789012")).sample;
  assert.deepEqual(afterText, first);
  const before = h.calls.length;
  await messagesEnrich(h.ctx, { ...base, fields: ["avatarImages"] });
  assert.ok(!h.calls.slice(before).some(({ url }) => url.includes("/users?limit=")));

  clock += 60001;
  const expired = h.calls.length;
  await messagesEnrich(h.ctx, { ...base, fields: ["avatarImages"] });
  assert.ok(h.calls.slice(expired).some(({ url }) => url.includes("/users?limit=")));
  const refreshed = (await h.ctx.cache.open("chat-enrichment").get("a123456.group.789012")).sample;
  assert.equal(refreshed.fetchedAt, new Date(clock).toISOString());
});
test("recent conversation evidence orders content first without treating unknown groups as empty", async () => {
  const channel = (id, time, type = "txt", to = id, msg = "Synthetic preview") => ({
    session_to: id,
    session_type: "groupchat",
    unread_num: 123,
    meta: {
      timestamp: time,
      payload: JSON.stringify({
        to,
        bodies: [type === "txt" ? { type, msg } : { type }],
      }),
    },
  });
  const h = harness({
    groups: [
      { groupid: "100", groupname: "Unknown" },
      { groupid: "200", groupname: "Old content" },
      { groupid: "300", groupname: "Recent content" },
      { groupid: "400", groupname: "Only command" },
      { groupid: "500", groupname: "Wrong target" },
      { groupid: "600", groupname: "Image content" },
    ],
    channels: {
      channel_infos: [
        channel("200", 1800000000000, "txt", "200", "Earlier\nnotice"),
        channel("300", "1800000000100", "txt", "300", "Latest   homework   reminder"),
        channel("400", 1800000000200, "cmd"),
        channel("500", 1800000000300, "txt", "999", "Wrong target preview"),
        channel("600", 1800000000050, "img"),
        channel("999", 1800000000400, "txt", "999", "Stranger preview"),
      ],
    },
  });
  const directDirectory = await messagesConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", directDirectory);
  assert.equal(
    directDirectory.items.find((row) => row.conversationId === "300").lastMessagePreview,
    "Latest homework reminder",
  );
  assert.equal(
    directDirectory.items.find((row) => row.conversationId === "600").lastMessagePreview,
    "[图片]",
  );
  const result = await completeConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", result);
  const recent = result.items.find((row) => row.conversationId === "300");
  assert.equal(recent.hasContent, true);
  assert.equal(recent.lastMessageAt, new Date(1800000000100).toISOString());
  assert.equal(recent.lastMessagePreview, "Latest homework reminder");
  for (const row of result.items.filter((row) => !["200", "300", "600"].includes(row.conversationId))) {
    assert.equal(row.hasContent, undefined);
    assert.equal(row.lastMessageAt, undefined);
    assert.equal(row.lastMessagePreview, undefined);
  }
  assert.ok(!JSON.stringify(result).includes("Wrong target preview"));
  assert.ok(!JSON.stringify(result).includes("Stranger preview"));
  assert.ok(!JSON.stringify(result).includes("unread"));
  assert.equal(h.calls.filter(({ url }) => url.endsWith("messageroaming")).length, 0);
});
test("optional enrichment failures preserve the directory but authentication expiry stops it", async () => {
  const failed = (url) => url.includes("/chatgroups/") || url.includes("user_channels/list");
  const h = harness({ fail: failed });
  const result = await completeConversations(h.ctx, { accountId: "123456" });
  assert.equal(result.coverage, "complete");
  assert.equal(result.items[0].title, "Synthetic group");
  assert.equal(result.items[0].hasContent, undefined);
  await assert.rejects(
    completeConversations(
      harness({
        fail: (url) => (url.includes("user_channels/list") ? "unauthenticated" : false),
      }).ctx,
      { accountId: "123456" },
    ),
    (error) => error.code === "authentication_required",
  );
});
test("optional detail/recent 403 preserves the joined directory and account; 401 still expires it", async () => {
  for (const endpoint of ["/chatgroups/", "user_channels/list"]) {
    const h = harness({
      fail: (url) => (url.includes(endpoint) ? 403 : false),
    });
    const result = await completeConversations(h.ctx, { accountId: "123456" });
    valid("messages.conversations", result);
    assert.equal(result.coverage, "complete");
    assert.equal(result.accountId, "123456");
    assert.equal(result.items[0].title, "Synthetic group");
    assert.equal(result.items[0].hasContent, undefined);
    assert.equal(JSON.parse(h.records.get("chaoxing")).accountId, "123456");
    assert.ok(h.calls.every(({ url }) => !url.includes("messageroaming")));
    await assert.rejects(
      completeConversations(
        harness({
          fail: (url) => (url.includes(endpoint) ? 401 : false),
        }).ctx,
        { accountId: "123456" },
      ),
      (error) => error.code === "authentication_required",
    );
  }
  await assert.rejects(
    completeConversations(
      harness({
        fail: (url) => (url.endsWith("joined_chatgroups") ? 403 : false),
      }).ctx,
      { accountId: "123456" },
    ),
    (error) => error.code === "authentication_required",
  );
});
test("directory defers optional names and recent metadata to bounded enrichment", async () => {
  const groups = Array.from({ length: 121 }, (_, i) => ({
    groupid: `${1000 + i}`,
  }));
  const h = harness({
    groups,
    contacts: [],
    groupDetails: (url) =>
      new URL(url).pathname
        .split("/")
        .at(-1)
        .split(",")
        .map((id) => ({ id, name: `Synthetic ${id}` })),
    channels: (url) => ({
      channel_infos: [],
      cursor: `${+(new URL(url).searchParams.get("cursor") || 0) + 1}`,
    }),
  });
  const result = await messagesConversations(h.ctx, { accountId: "123456" });
  assert.equal(result.items.length, 121);
  assert.equal(h.calls.filter(({ url }) => url.includes("/chatgroups/")).length, 0);
  assert.equal(h.calls.filter(({ url }) => url.includes("user_channels/list")).length, 1);
  assert.ok(h.calls.length < 40);
  assert.ok(h.calls.every(({ url }) => !url.includes("messageroaming")));
  await messagesEnrich(h.ctx, {
    accountId: "123456",
    items: result.items
      .slice(0, 8)
      .map(({ conversationId, conversationKind }) => ({ conversationId, conversationKind })),
  });
  const detailCalls = h.calls.filter(({ url }) => /\/chatgroups\/[0-9,]+\?/.test(url));
  assert.equal(detailCalls.length, 1);
  assert.equal(new URL(detailCalls[0].url).pathname.split("/").at(-1).split(",").length, 8);
  assert.equal(h.calls.filter(({ url }) => url.includes("user_channels/list")).length, 2);
  const cycle = harness({ channels: { channel_infos: [], cursor: "same" } });
  await messagesConversations(cycle.ctx, { accountId: "123456" });
  assert.equal(cycle.calls.filter(({ url }) => url.includes("user_channels/list")).length, 1);
});

test("independent membership requests start before either response completes", {
  timeout: 2000,
}, async () => {
  const h = harness();
  const original = h.ctx.fetch;
  const ready = Promise.withResolvers(),
    release = Promise.withResolvers();
  const started = new Set();
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("joined_chatgroups") || url.endsWith("contacts/users")) {
      started.add(url.endsWith("joined_chatgroups") ? "groups" : "contacts");
      if (started.size === 2) ready.resolve();
      await release.promise;
    }
    return original(url, init);
  };
  const result = messagesConversations(h.ctx, { accountId: "123456" });
  await ready.promise;
  assert.equal(started.size, 2);
  release.resolve();
  assert.equal((await result).items.length, 2);
});

test("history and sender profiles progress while permission lookup is pending", {
  timeout: 2000,
}, async () => {
  const h = harness({ history: { data: { msgs: [encoded(message())], is_last: true } } });
  const original = h.ctx.fetch;
  const profilesStarted = Promise.withResolvers(),
    releasePermission = Promise.withResolvers();
  let permissionStarted = false,
    historyStarted = false;
  h.ctx.fetch = async (url, init) => {
    if (url.includes("/chatgroups/") && url.includes("joined_time=true")) {
      permissionStarted = true;
      await releasePermission.promise;
    }
    if (url.endsWith("messageroaming")) historyStarted = true;
    if (new URL(url).pathname.endsWith("getUsers4C")) profilesStarted.resolve();
    return original(url, init);
  };
  const result = messagesHistory(h.ctx, target);
  await profilesStarted.promise;
  assert.equal(permissionStarted, true);
  assert.equal(historyStarted, true);
  releasePermission.resolve();
  const page = await result;
  assert.equal(page.sendPermission, "allowed");
  assert.equal(page.items[0].senderLabel, "Synthetic sender");
  assert.equal(h.sent.length, 0);
});
test("history keeps uint64 cursor exact, deduplicates messages and filters receipts/commands", async () => {
  const rows = [
    message(),
    message(),
    message({ type: 4 }),
    message({ content: 6 }),
    message({ ns: 3 }),
    message({
      id: 9007199254740994n,
      from: "456780",
      attachment: {
        att_homework: {
          title: "Synthetic homework",
          url: "https://secret.invalid/",
        },
      },
    }),
  ];
  const h = harness({
    history: `{"data":{"msgs":${JSON.stringify(rows.map(encoded))},"is_last":false,"next_key":9007199254740993}}`,
  });
  const result = await messagesHistory(h.ctx, {
    ...target,
    cursor: "9007199254740995",
  });
  valid("messages.history", result);
  assert.equal(result.nextCursor, "9007199254740993");
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].direction, "outgoing");
  assert.equal(result.items[0].senderLabel, "Synthetic sender");
  assert.equal(result.items[1].kind, "command");
  assert.equal(result.items[1].commandLabel, "作业");
  assert.ok(result.items[1].webRef.startsWith("cmd:homework:"));
  assert.ok(result.items[1].text.includes("Synthetic homework"));
  assert.ok(!JSON.stringify(result).includes("secret.invalid"));
  assert.match(
    h.calls.find(({ url }) => url.endsWith("messageroaming")).init.body,
    /"start":9007199254740995,/,
  );
});
test("private history binds both participants and preserves recall tombstones", async () => {
  const p = { ...target, conversationId: "456780", conversationKind: "direct" };
  const h = harness({
    history: {
      data: {
        is_last: true,
        next_key: "undefined",
        msgs: [
          encoded(message({ from: "456780", to: "456789", type: 1, ns: 1 })),
          encoded(
            message({
              id: 9007199254740994n,
              from: "456789",
              to: "456780",
              type: 1,
              ns: 1,
            }),
          ),
          encoded(
            message({
              id: 9007199254740995n,
              from: "456780",
              to: "456789",
              type: 6,
              ns: 1,
              recalled: 9007199254740993n,
            }),
          ),
          encoded(message({ from: "999999", to: "456789", type: 1, ns: 1 })),
        ],
      },
    },
  });
  const result = await messagesHistory(h.ctx, p);
  valid("messages.history", result);
  assert.deepEqual(result.recalledIds, ["9007199254740993"]);
  assert.deepEqual(
    result.items.map((row) => row.id),
    ["9007199254740993", "9007199254740994"],
  );
  assert.equal(result.hasMore, false);
  assert.ok(
    h.calls.find(({ url }) => url.endsWith("messageroaming")).init.body.includes("456780@easemob.com"),
  );
});
test("terminal cursor variants and non-progressing cursors", async () => {
  for (const next_key of [undefined, null, "undefined", "NaN", "0"]) {
    const result = await messagesHistory(
      harness({ history: { data: { msgs: [], is_last: false, next_key } } }).ctx,
      target,
    );
    assert.equal(result.hasMore, false);
  }
  for (const next_key of ["9007199254740995", "9007199254740996", "malformed"]) {
    await assert.rejects(
      messagesHistory(harness({ history: { data: { msgs: [], is_last: false, next_key } } }).ctx, {
        ...target,
        cursor: "9007199254740995",
      }),
    );
  }
});
test("wrong account/invalid target fails before history or send", async () => {
  const h = harness();
  await assert.rejects(messagesHistory(h.ctx, { ...target, accountId: "999999" }), {
    code: "authentication_required",
  });
  await assert.rejects(messagesHistory(h.ctx, { ...target, conversationId: "123@evil.invalid" }), {
    code: "input_invalid_request",
  });
  assert.ok(!h.calls.some(({ url }) => url.includes("easemob")));
});
test("send transmits exactly one text upload and requires matching server confirmation", async () => {
  const params = {
    ...target,
    clientId: "9007199254740993",
    text: "Synthetic outgoing",
  };
  const h = harness({
    events: [provision(), ack("777"), ack(params.clientId)],
  });
  const result = await messagesSend(h.ctx, params);
  valid("messages.send", result);
  assert.equal(result.status, "sent");
  assert.equal(result.messageId, "9007199254740999");
  assert.equal(h.sent.length, 2);
  assert.equal(h.closed(), 1);
  const meta = sub(sub(decode(h.sent[1]), 9), 1);
  assert.equal(one(meta, 1), 9007199254740993n);
  assert.equal(one(meta, 5), 1n);
  assert.equal(str(sub(meta, 3), 3), "conference.easemob.com");
  assert.equal(str(decode(one(sub(meta, 6), 4)), 2), params.text);
});
test("send rejection, lost ACK, write failure and close failure never retry or invent success", async () => {
  const params = { ...target, clientId: "123", text: "Synthetic outgoing" };
  for (const [events, status] of [
    [[provision(), ack("123", 403)], "rejected"],
    [[provision(), ack("999")], "unknown"],
  ]) {
    const h = harness({ events });
    assert.equal((await messagesSend(h.ctx, params)).status, status);
    assert.equal(h.sent.length, 2);
  }
  const lost = harness({ events: [provision()] });
  let attempts = 0;
  lost.ctx.websocket.send = async () => {
    if (++attempts === 2) throw new Error("SYNTHETIC_TIMEOUT");
  };
  assert.equal((await messagesSend(lost.ctx, params)).status, "unknown");
  assert.equal(attempts, 2);
  const closed = harness({ events: [provision(), ack("123")] });
  closed.ctx.websocket.close = async () => {
    throw new Error("SYNTHETIC_CLOSE");
  };
  assert.equal((await messagesSend(closed.ctx, params)).status, "sent");
  const auth = harness({ events: [provision(401)] });
  await assert.rejects(messagesSend(auth.ctx, params), {
    code: "authentication_required",
  });
  assert.equal(auth.sent.length, 1);
});

test("fresh permission distinguishes group mute, member mute, exemption, disabled and unknown", async () => {
  const history = { data: { msgs: [], is_last: true } };
  for (const [options, permission, reason] of [
    [{}, "allowed", undefined],
    [{ groupDetails: [{ id: "789012", mute: true, disabled: false }] }, "muted", "group_muted"],
    [{ memberMuted: true }, "muted", "member_muted"],
    [
      {
        groupDetails: [{ id: "789012", mute: true, disabled: false }],
        allowlisted: { member: "456789", white: true },
      },
      "allowed",
      undefined,
    ],
    [
      {
        groupDetails: [{ id: "789012", mute: true, disabled: false }],
        memberMuted: true,
        allowlisted: { member: "456789", white: true },
      },
      "muted",
      "member_muted",
    ],
    [{ groupDetails: [{ id: "789012", mute: false, disabled: true }] }, "muted", "group_disabled"],
    [{ groupDetails: [{ id: "789012", mute: false }] }, "unknown", "verification_failed"],
    [
      {
        groupDetails: [{ id: "789012", mute: true, disabled: false }],
        allowlisted: { member: "999", white: true },
      },
      "unknown",
      "verification_failed",
    ],
    [{ memberMuted: "false" }, "unknown", "verification_failed"],
    [{ fail: (url) => (url.includes("/mute/") ? 403 : false) }, "unknown", "verification_failed"],
  ]) {
    const h = harness({ history, ...options });
    const result = await messagesHistory(h.ctx, target);
    valid("messages.history", result);
    assert.equal(result.sendPermission, permission);
    assert.equal(result.sendPermissionReason, reason);
    if (permission !== "allowed") {
      const out = await messagesSend(h.ctx, {
        ...target,
        clientId: "1234",
        text: "Synthetic",
      });
      assert.equal(out.status, "rejected");
      assert.equal(h.sent.length, 0, "denied/unknown permissions cannot open a sending session");
    }
  }
});

test("permission is checked again at send time and cannot use a previously allowed history", async () => {
  let muted = false;
  const h = harness({
    history: { data: { msgs: [], is_last: true } },
    groupDetails: () => [{ id: "789012", mute: false, disabled: muted }],
  });
  assert.equal((await messagesHistory(h.ctx, target)).sendPermission, "allowed");
  muted = true;
  assert.equal(
    (
      await messagesSend(h.ctx, {
        ...target,
        clientId: "1234",
        text: "Synthetic",
      })
    ).status,
    "rejected",
  );
  assert.equal(h.sent.length, 0);
});

test("activity and command are explicit inert types; commands never expose wire actions", async () => {
  const h = harness({
    history: {
      data: {
        msgs: [
          encoded(
            message({
              id: 100n,
              attachment: { att_chat_course: { title: "合成活动" } },
            }),
          ),
          encoded(message({ id: 101n, content: 6, text: "SYNTHETIC_EXECUTE_ACTION" })),
        ],
        is_last: true,
      },
    },
  });
  const result = await messagesHistory(h.ctx, target);
  valid("messages.history", result);
  assert.deepEqual(
    result.items.map((i) => i.kind),
    ["command", "command"],
  );
  assert.equal(result.items[0].commandLabel, "课堂活动");
  assert.equal(result.items[1].text, "[指令消息]");
  assert.equal(JSON.stringify(result).includes("SYNTHETIC_EXECUTE_ACTION"), false);
});

test("slow permission verification does not consume the socket confirmation window", async () => {
  const h = harness({ permissionDelay: 20000, events: [provision(), ack("1234")] });
  const result = await messagesSend(h.ctx, { ...target, clientId: "1234", text: "Synthetic" });
  assert.equal(result.status, "sent");
  assert.equal(h.sent.length, 2);
});

test("placeholder group names and avatars use owner/admin/member order, exact profiles and deduplication", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  const h = harness({
    groups: [{ groupid: "789012", groupname: "placeholder_789012" }],
    contacts: [],
    groupDetails: [
      {
        id: "789012",
        name: "placeholder_789012",
        owner: "456789",
        affiliations_count: 8,
        affiliations: [
          { owner: "456789" },
          { admin: "444444" },
          { member: "111111" },
          { member: "222222" },
          { member: "333333" },
        ],
      },
      { id: "999999", owner: "999999" },
    ],
    admins: ["456789", "444444"],
    people: [
      { uid: "456789", name: "Owner", pic120: "http://photo.chaoxing.com/synthetic.png" },
      { uid: "444444", name: "Admin", pic: "https://photo.chaoxing.com/synthetic.png" },
      { uid: "111111", name: "Member A", pic: "https://unapproved.invalid/a.png" },
      { uid: "222222", nick: "Member B" },
      { uid: "999999", name: "Stranger", pic: "https://photo.chaoxing.com/stranger.png" },
    ],
    image: png,
  });
  const result = await completeConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", result);
  assert.equal(result.items[0].title, "Owner、Admin、Member A、Member B...");
  assert.deepEqual(
    result.items[0].avatarImages,
    Array(2).fill(`data:image/png;base64,${png.toString("base64")}`),
  );
  const images = h.calls.filter(({ url }) => new URL(url).hostname === "photo.chaoxing.com");
  assert.equal(images.length, 1);
  assert.deepEqual(images[0].init, { redirect: "manual", headers: {} });
  assert.ok(h.calls.every(({ url }) => !url.includes("unapproved") && !url.includes("stranger")));
  assert.ok(!h.calls.some(({ url }) => url.includes("chatgroups/999999/")));
});

test("avatar failure and invalid/oversized bytes retain title; cancellation and resource limits propagate", async () => {
  const setup = {
    groupDetails: [{ id: "789012", owner: "456789", name: "Known" }],
    people: [{ uid: "456789", name: "Owner", pic: "https://photo.chaoxing.com/a.png" }],
  };
  for (const image of [new Uint8Array(17000), Uint8Array.of(1, 2, 3)]) {
    const h = harness({ ...setup, image });
    const result = await completeConversations(h.ctx, { accountId: "123456" });
    assert.equal(result.items[0].title, "Known");
    assert.equal(result.items[0].avatarImages, undefined);
  }
  for (const code of ["invocation_cancelled", "request_limit", "authentication_required"]) {
    const h = harness({
      ...setup,
      fail: (url) => (url.includes("/users?limit=") ? Object.assign(new Error(code), { code }) : false),
    });
    await assert.rejects(completeConversations(h.ctx, { accountId: "123456" }), { code });
  }
});

test("member and image enrichment stay within per-query budgets", async () => {
  const png = new Uint8Array(16384);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const groups = Array.from({ length: 70 }, (_, i) => ({
    groupid: `${1000 + i}`,
    groupname: `Synthetic ${i}`,
  }));
  const h = harness({
    groups,
    contacts: [],
    image: png,
    groupDetails: (url) =>
      new URL(url).pathname
        .split("/")
        .at(-1)
        .split(",")
        .map((id) => ({ id, owner: id })),
    people: (init) =>
      groups
        .filter((row) => new URLSearchParams(init.body).get("tuids").split(",").includes(row.groupid))
        .map((row) => ({
          uid: row.groupid,
          name: "Member",
          pic120: `https://photo.chaoxing.com/${row.groupid}.png`,
        })),
  });
  const result = await messagesConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", result);
  assert.equal(result.items.length, 70);
  assert.equal(
    h.calls.filter(({ url }) => url.endsWith("/admin") || url.startsWith("https://photo.chaoxing.com/"))
      .length,
    0,
  );
  assert.ok(h.calls.length <= 5);
  const before = h.calls.length;
  const extra = await messagesEnrich(h.ctx, {
    accountId: "123456",
    items: result.items
      .slice(0, 8)
      .map(({ conversationId, conversationKind }) => ({ conversationId, conversationKind })),
  });
  valid("messages.enrich", extra);
  assert.ok(h.calls.filter(({ url }) => url.endsWith("/admin")).length <= 4);
  assert.ok(h.calls.filter(({ url }) => url.startsWith("https://photo.chaoxing.com/")).length <= 4);
  assert.ok(h.calls.length - before <= 12);
  const cachedBefore = h.calls.length;
  const cached = await messagesEnrich(h.ctx, {
    accountId: "123456",
    items: [{ conversationId: "1000", conversationKind: "group" }],
  });
  valid("messages.enrich", cached);
  assert.ok(
    h.calls.length - cachedBefore > 1,
    "metadata without cached image bytes must retry image enrichment",
  );
  assert.equal(
    h.calls.slice(cachedBefore).filter(({ url }) => url.includes("/users?limit=")).length,
    0,
    "fresh member samples avoid repeating their network requests",
  );
});

test("member samples survive unavailable details and decode every role with exact ids", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const h = harness({
    groups: [{ groupid: "789012" }],
    contacts: [],
    fail: (url) => (/\/chatgroups\/[^/]+\?joined_time=true$/.test(url) ? 403 : false),
    members: [{ owner: "456789" }, { admin: "9007199254740993" }, { member: "111111" }],
    people: [
      { uid: "456789", name: "Owner", pic: "https://photo.chaoxing.com/a.png?psize=original&other=1" },
      { uid: "9007199254740993", name: "Admin" },
      { uid: "111111", name: "Member" },
    ],
    image: png,
  });
  const result = await completeConversations(h.ctx, { accountId: "123456" });
  valid("messages.conversations", result);
  assert.equal(result.items[0].title, "Owner、Admin、Member");
  assert.equal(result.items[0].avatarImages.length, 1);
  assert.ok(h.calls.some(({ url }) => url.endsWith("/users?limit=4&joined_time=true")));
  assert.ok(h.calls.some(({ url }) => url.endsWith("a.png?psize=120_120c&other=1")));
  assert.ok(h.calls.every(({ url }) => !url.endsWith("/admin")));
});

test("complete small avatar patches are cached while metadata-only patches retry", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const h = harness({
    contacts: [],
    groupDetails: [{ id: "789012", owner: "456789" }],
    people: [{ uid: "456789", name: "Owner", pic120: "https://photo.chaoxing.com/a.png" }],
    image: png,
  });
  const params = { accountId: "123456", items: [{ conversationId: "789012", conversationKind: "group" }] };
  const first = await messagesEnrich(h.ctx, params);
  const before = h.calls.length;
  const cached = await messagesEnrich(h.ctx, params);
  assert.deepEqual(cached.items, first.items);
  assert.equal(h.calls.length - before, 1);
  const directory = await messagesConversations(h.ctx, { accountId: "123456" });
  assert.equal(directory.items[0].title, "Synthetic group", "explicit source names win over cached fallback");
});

test("member diagnostics contain only fixed phases statuses and booleans", async () => {
  const h = harness({
    groupDetails: [],
    members: [{ admin: "9007199254740993" }],
    people: [{ uid: "9007199254740993", name: "PRIVATE_NAME" }],
  });
  const logs = [];
  h.ctx.log = (_level, value) => logs.push(value);
  await messagesEnrich(h.ctx, {
    accountId: "123456",
    items: [{ conversationId: "789012", conversationKind: "group" }],
  });
  assert.ok(logs.length > 0);
  assert.ok(
    logs.every((line) =>
      /^probe\/1 stage=(1[7-9]|2[0-9]|3[0-2]) event=(ok|failed|skipped) http=(0|[1-5][0-9]{2}) ms=\d{1,6} flags=[01?]{8}$/.test(
        line,
      ),
    ),
  );
  assert.ok(logs.every((line) => !/PRIVATE|9007199254740993|789012|chaoxing|SYNTHETIC/.test(line)));
});

test("custom recall requires the service action and target in this conversation", async () => {
  const rec = { content: 6, action: "REVOKE_FLAG", recallId: "9007199254740993" };
  const msgs = [
    message(),
    message({ id: 2n, ...rec }),
    message({ id: 3n, ...rec, action: "OTHER", recallId: "88" }),
    message({ id: 4n, ...rec, to: "111", recallId: "99" }),
  ].map(encoded);
  const h = harness({ history: { data: { msgs, is_last: true } } });
  const result = await messagesHistory(h.ctx, target);
  assert.deepEqual(result.recalledIds, ["9007199254740993"]);
  assert.equal(result.items.find((row) => row.id === rec.recallId).text, "Synthetic text");
  assert.equal(result.items.find((row) => row.id === "3").kind, "command");
  assert.equal(
    result.items.some((row) => row.id === "2"),
    false,
  );
  assert.equal(h.calls.filter(({ url }) => url.endsWith("messageroaming")).length, 1);
});

test("a location check-in opens the signed local command view first and optionally opens official page with scoped cookies", async () => {
  const url =
    "https://mobilelearn.chaoxing.com/newsign/preSign?courseId=1&classId=2&activePrimaryId=3&ignored=secret";
  const course = { atype: 2, aid: "3", title: "位置签到", msgStatus: 0, url };
  const attachment = { attachmentType: 15, att_chat_course: course };
  const h = harness({ history: { data: { msgs: [encoded(message({ attachment }))], is_last: true } } });
  const stores = new Map();
  const caches = new Map();
  h.ctx.storage = {
    open: (dataset) => {
      if (!stores.has(dataset)) stores.set(dataset, new Map());
      return stores.get(dataset);
    },
  };
  h.ctx.cache = {
    open: (dataset) => {
      if (!caches.has(dataset)) caches.set(dataset, new Map());
      return caches.get(dataset);
    },
  };
  let assetReply = { status: "closed", value: null };
  let webReply = { status: "closed", value: null };
  const calls = [];
  h.ctx.browser = {
    setCookies: async (url, cookies) => calls.push({ url, cookies }),
    interact: async (options) => {
      calls.push(options);
      return options.asset ? assetReply : webReply;
    },
  };
  const result = await messagesHistory(h.ctx, target);
  const [item] = result.items;
  assert.equal(item.kind, "command");
  assert.equal(item.commandLabel, "课堂签到");
  assert.equal(item.webRef, "sign:1:2:3");
  assert.equal(calls.length, 0);
  assert.equal(JSON.stringify(result).includes("secret"), false);
  const params = { ...target, messageId: item.id, webRef: item.webRef };
  await assert.rejects(messagesOpen(h.ctx, { ...params, accountId: "33" }), {
    code: "authentication_required",
  });
  await assert.rejects(messagesOpen(h.ctx, { ...params, webRef: url }), { code: "input_invalid_request" });
  assert.equal(calls.length, 0);

  // Closing the local asset view does not open the official page or touch cookies.
  assert.deepEqual(await messagesOpen(h.ctx, params), { status: "closed" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].asset, "assets/command_view.html");
  assert.equal(calls[0].args[0].actions[0].id, "open_web");

  // Explicitly choosing "open_web" in the asset view navigates to the official page with scoped cookies.
  assetReply = { status: "completed", value: { action: "open_web" } };
  webReply = { status: "closed", value: null };
  assert.deepEqual(await messagesOpen(h.ctx, params), { status: "closed" });
  const cookieCall = calls.find((c) => c.cookies);
  const webCall = calls.at(-1);
  assert.equal(cookieCall.cookies[0].value, "SYNTHETIC_COOKIE");
  assert.equal(cookieCall.cookies[0].domain, undefined);
  assert.equal(cookieCall.url, webCall.url);
  assert.deepEqual(webCall.origins, ["https://mobilelearn.chaoxing.com"]);
  assert.equal(webCall.url.includes("ignored"), false);

  // Backward compatibility: legacy `1:2:3` webRef archived earlier still opens cleanly.
  const place = { label: "Test", latitude: 34, longitude: 108 };
  webReply = { status: "completed", value: place };
  await messagesOpen(h.ctx, { ...params, webRef: "1:2:3" });
  assert.deepEqual(stores.get("checkin-preferences")?.get("savedPlaces"), [
    {
      label: "Test",
      address: "Test",
      latitude: 34,
      longitude: 108,
      coordSystem: "bd09",
      source: "map",
    },
  ]);
  webReply = { status: "timedOut", value: null };
  await messagesOpen(h.ctx, params);
  assert.deepEqual(calls.at(-1).args, ["3", place]);
  webReply = { status: "completed", value: { ...place, latitude: 91 } };
  await assert.rejects(messagesOpen(h.ctx, params), { code: "input_invalid_request" });
  assert.equal(stores.get("checkin-preferences")?.get("savedPlaces")?.length, 1);
  webReply = { status: "completed", value: "delete" };
  await messagesOpen(h.ctx, params);
  assert.equal(stores.get("checkin-preferences")?.has("savedPlaces"), false);
  for (const changed of [
    url.replace(".chaoxing.com", ".invalid"),
    url + "&classId=9",
    url.replace("Id=3", "Id=4"),
  ])
    assert.equal(activityWebRef({ ...attachment, att_chat_course: { ...course, url: changed } }), null);
  assert.equal(
    activityWebRef({
      attachmentType: 15,
      att_chat_course: {
        atype: 2,
        aid: "3",
        url: "https://mobilelearn.chaoxing.com/sign/preSign?activeId=3&general=0&ls=1",
      },
    }),
    "sign-legacy:3",
  );
});

test("expanded IM attachments and CMD actions produce script-defined commandLabel and open asset WebView", async () => {
  const msgNotice = message({
    id: 301n,
    attachment: {
      attachmentType: 8,
      att_notice: {
        title: "实验报告截止提醒",
        content: "请于周五前提交实验三报告。",
        tag: "homework",
        shareUrl: "https://mooc1.chaoxing.com/work/doHomeWorkNew?workId=99",
      },
    },
  });
  const msgTopic = message({
    id: 302n,
    attachment: {
      attachmentType: 1,
      att_topic: {
        title: "第三章讨论",
        content: "请谈谈缓存一致性协议。",
        att_group: { name: "体系结构" },
        pcUrl: "https://mobilelearn.chaoxing.com/widget/discuss/proxyPcDiscuss?id=12",
      },
    },
  });
  const msgFile = message({
    id: 303n,
    attachment: {
      attachmentType: 18,
      att_clouddisk: { name: "课件.pdf", size: 204800, suffix: "pdf" },
    },
  });
  const msgWebNotice = message({
    id: 304n,
    attachment: {
      attachmentType: 25,
      att_web: {
        type: 1,
        title: "期中考试安排",
        content: "下周三 14:00 闭卷考试。",
        url: "https://evil.invalid/phish",
      },
    },
  });
  const msgQuiz = message({
    id: 305n,
    attachment: {
      attachmentType: 34,
      att_course_ceyan: { title: "第五周随堂测验", url: "https://mobilelearn.chaoxing.com/quiz?id=5" },
    },
  });
  const msgSchedule = message({
    id: 306n,
    attachment: {
      attachmentType: 45,
      att_schedule: { title: "提交课程设计", content: "提交 PDF 与源码", donestate: 0 },
    },
  });
  const msgSilentCmd = encode([
    [1, 307n],
    [2, encode([[2, "admin"]])],
    [3, encode([[2, target.conversationId]])],
    [4, 1800000000007n],
    [5, 1],
    [
      6,
      encode([
        [1, 2],
        [2, encode([[2, "456780"]])],
        [3, encode([[2, target.conversationId]])],
        [
          4,
          encode([
            [1, 6],
            [10, "silentTalk"],
          ]),
        ],
        [
          5,
          encode([
            [1, "silent"],
            [2, 7],
            [6, "1"],
          ]),
        ],
      ]),
    ],
  ]);
  const msgHintCmd = encode([
    [1, 308n],
    [2, encode([[2, "admin"]])],
    [3, encode([[2, target.conversationId]])],
    [4, 1800000000008n],
    [5, 1],
    [
      6,
      encode([
        [1, 2],
        [2, encode([[2, "456780"]])],
        [3, encode([[2, target.conversationId]])],
        [
          4,
          encode([
            [1, 6],
            [10, "CMD_MESSAGE_HINT"],
          ]),
        ],
        [
          5,
          encode([
            [1, "hint"],
            [2, 7],
            [6, "欢迎加入合成课程群"],
          ]),
        ],
      ]),
    ],
  ]);

  const msgCourseHomework = message({
    id: 309n,
    text: "[作业]",
    attachment: {
      attachmentType: 15,
      att_chat_course: {
        title: "第 6 章 CMOS 习题",
        courseInfo: { coursename: "数字集成电路" },
      },
    },
  });

  const msgPureServerCmd = encode([
    [1, 310n],
    [2, encode([[2, "admin"]])],
    [3, encode([[2, target.conversationId]])],
    [4, 1800000000010n],
    [5, 1],
    [
      6,
      encode([
        [1, 2],
        [2, encode([[2, "admin"]])],
        [3, encode([[2, target.conversationId]])],
        [
          4,
          encode([
            [1, 6],
            [10, "CMD_MESSAGE_HINT"],
          ]),
        ],
        [
          5,
          encode([
            [1, "hint"],
            [2, 7],
            [6, "系统维护提示"],
          ]),
        ],
      ]),
    ],
  ]);

  const h = harness({
    history: {
      data: {
        msgs: [
          msgNotice,
          msgTopic,
          msgFile,
          msgWebNotice,
          msgQuiz,
          msgSchedule,
          msgSilentCmd,
          msgHintCmd,
          msgCourseHomework,
          msgPureServerCmd,
        ].map(encoded),
        is_last: true,
      },
    },
  });
  const caches = new Map();
  const keyPattern = /^[A-Za-z0-9._-]{1,128}$/;
  h.ctx.cache = {
    open: (dataset) => {
      if (!caches.has(dataset)) caches.set(dataset, new Map());
      const store = caches.get(dataset);
      const checkKey = (key) => {
        if (typeof key !== "string" || !keyPattern.test(key)) {
          throw Object.assign(new Error("data_invalid_request"), { code: "data_invalid_request" });
        }
      };
      return {
        get: async (key) => {
          checkKey(key);
          return store.get(key) ?? null;
        },
        set: async (key, value) => {
          checkKey(key);
          store.set(key, structuredClone(value));
        },
        delete: async (key) => {
          checkKey(key);
          store.delete(key);
        },
      };
    },
  };
  const interactCalls = [];
  let assetReply = { status: "closed", value: null };
  h.ctx.browser = {
    setCookies: async (url, cookies) => interactCalls.push({ url, cookies }),
    interact: async (options) => {
      interactCalls.push(options);
      return options.asset ? assetReply : { status: "closed", value: null };
    },
  };

  const result = await messagesHistory(h.ctx, target);
  valid("messages.history", result);
  assert.deepEqual(
    result.items.map((item) => [item.id, item.kind, item.commandLabel]),
    [
      ["301", "command", "作业"],
      ["302", "command", "话题讨论"],
      ["303", "command", "云盘文件"],
      ["304", "command", "群公告"],
      ["305", "command", "随堂测验"],
      ["306", "command", "待办事项"],
      ["307", "command", "群禁言"],
      ["308", "command", "群提示"],
      ["309", "command", "作业"],
      ["310", "command", "群提示"],
    ],
  );
  // meta.from="admin" with real numeric body.from resolves real actor & display name.
  const silentCmdItem = result.items.find((i) => i.id === "307");
  assert.equal(silentCmdItem.senderId, "456780");
  assert.equal(silentCmdItem.senderLabel, "Synthetic peer");
  const hintCmdItem = result.items.find((i) => i.id === "308");
  assert.equal(hintCmdItem.senderId, "456780");
  assert.equal(hintCmdItem.senderLabel, "Synthetic peer");
  // Pure server command (both meta.from and body.from are "admin") omits senderId completely.
  const pureServerItem = result.items.find((i) => i.id === "310");
  assert.equal(pureServerItem.senderId, undefined);
  assert.equal(pureServerItem.senderLabel, undefined);
  assert.equal(
    result.items.some((i) => i.senderId === "admin"),
    false,
  );
  assert.equal(result.items.find((i) => i.id === "309").text, "第 6 章 CMOS 习题\n数字集成电路");
  // Non-sign commands must not trigger attendance queries.
  assert.equal(h.calls.filter(({ url }) => url.includes("getAttendInfo")).length, 0);
  assert.equal(JSON.stringify(result).includes("evil.invalid"), false);
  assert.equal(JSON.stringify(result).includes("_commandDetail"), false);

  // Opening a notice with an untrusted URL shows only the local custom view with no open_web action.
  const webNoticeItem = result.items.find((i) => i.id === "304");
  assert.deepEqual(
    await messagesOpen(h.ctx, { ...target, messageId: webNoticeItem.id, webRef: webNoticeItem.webRef }),
    { status: "closed" },
  );
  assert.equal(interactCalls.length, 1);
  assert.equal(interactCalls[0].asset, "assets/command_view.html");
  assert.equal(interactCalls[0].args[0].title, "期中考试安排");
  assert.deepEqual(interactCalls[0].args[0].actions, []);

  // Opening homework with a trusted chaoxing URL offers open_web and navigates only when confirmed.
  const hwItem = result.items.find((i) => i.id === "301");
  assetReply = { status: "completed", value: { action: "open_web" } };
  assert.deepEqual(await messagesOpen(h.ctx, { ...target, messageId: hwItem.id, webRef: hwItem.webRef }), {
    status: "closed",
  });
  assert.equal(interactCalls.at(-1).url, "https://mooc1.chaoxing.com/work/doHomeWorkNew?workId=99");
  assert.deepEqual(interactCalls.at(-1).origins, ["https://mooc1.chaoxing.com"]);

  // Cross-message webRef spoofing is rejected.
  await assert.rejects(messagesOpen(h.ctx, { ...target, messageId: "302", webRef: hwItem.webRef }), {
    code: "input_invalid_request",
  });
});

function attendanceMessage(messageId, aid, atype = 2) {
  const url = `https://mobilelearn.chaoxing.com/newsign/preSign?courseId=1&classId=2&activePrimaryId=${aid}`;
  return encoded(
    message({
      id: BigInt(messageId),
      attachment: {
        attachmentType: 15,
        att_chat_course: { atype, aid, title: atype === 74 ? "下课签退" : "位置签到", msgStatus: 0, url },
      },
    }),
  );
}

test("history reads personal attendance, independently for checkout, and updates repeated cards on refresh", async () => {
  const ids = ["40", "41", "41", "42", "43", "44", "45", "46", "47", "48"];
  const msgs = ids.map((id, index) => attendanceMessage(index + 1, id, id === "41" ? 74 : 2));
  msgs.push(encoded(message({ id: 20n, content: 6, action: "REVOKE_FLAG", recallId: "10" })));
  let checkout = 0;
  const h = harness({
    history: { data: { msgs, is_last: true } },
    attendance: (id) => ({
      result: id === "47" ? 0 : 1,
      data: {
        uid: id === "43" ? "333" : target.accountId,
        activeId: id === "44" ? "30" : id,
        status: { 40: "1", 41: checkout, 42: 9, 45: 3, 46: 2 }[id] ?? 1,
      },
    }),
  });
  const load = async () =>
    (await messagesHistory(h.ctx, target)).items.map((item) => item.text.split("\n").at(-1));
  assert.deepEqual(await load(), [
    "我的考勤：已完成",
    "我的考勤：未完成",
    "我的考勤：未完成",
    "我的考勤：已完成",
    "我的考勤：状态未知",
    "我的考勤：状态未知",
    "我的考勤：状态未知",
    "我的考勤：已完成",
    "我的考勤：状态未知",
    "位置签到",
  ]);
  const reads = h.calls.filter(({ url }) => url.includes("/sign/getAttendInfo"));
  assert.equal(reads.length, 8);
  assert.equal(reads.filter(({ url }) => url.endsWith("=41")).length, 1);
  assert.ok(reads.every(({ init }) => init.method === "GET"));
  assert.ok(!h.calls.some(({ url }) => url.includes("preSign") || url.includes("stuSignajax")));
  checkout = 2;
  assert.equal((await load())[1], "我的考勤：已完成");
});

test("history preserves cards on a failed or budget-limited status read, and propagates cancellation", async () => {
  const history = { data: { msgs: [attendanceMessage(2, "22"), attendanceMessage(1, "21")], is_last: true } };
  const h = harness({ history, fail: (url) => (url.includes("getAttendInfo") ? 503 : false) });
  h.ctx.budget = { remaining: async () => ({ requests: 5 }) };
  const result = await messagesHistory(h.ctx, target);
  assert.ok(result.items.every((item) => item.webRef && item.text.endsWith("状态未知")));
  assert.deepEqual(
    h.calls
      .filter(({ url }) => url.includes("getAttendInfo"))
      .map(({ url }) => new URL(url).searchParams.get("activeId")),
    ["22"],
  );
  const cancelled = harness({
    history,
    fail: (url) => url.includes("getAttendInfo") && { code: "invocation_cancelled" },
  });
  await assert.rejects(messagesHistory(cancelled.ctx, target), { code: "invocation_cancelled" });
});

test("image uses service cursors, rechecks message scope and returns only original bytes", async () => {
  const path = "https://a1.easemob.com/cx-dev/cxstudy/chatfiles/00000000-0000-4000-8000-000000000001";
  const secret = "synthetic-share";
  const id = 9007199254740993n;
  const args = { ...target, messageId: id.toString() };
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const image = (url, size = bytes.length) =>
    encoded(
      message({
        id,
        content: 1,
        media: [
          [7, url],
          [8, secret],
          [9, size],
        ],
      }),
    );
  const page = (msgs) => ({ data: { msgs, is_last: true } });
  const h = harness({
    image: bytes,
    history: (init) =>
      JSON.parse(init.body).start === -1
        ? { data: { msgs: [], is_last: false, next_key: "17" } }
        : page([image(path)]),
  });
  const result = await messagesImage(h.ctx, args);
  valid("messages.image", result);
  assert.deepEqual(result, { mimeType: "image/png", base64: bytes.toString("base64") });
  const request = h.calls.find((c) => c.url.includes("/chatfiles/"));
  assert.equal(request.url, path.replace("a1.", "a1-vip6."));
  assert.equal(request.init.redirect, "error");
  assert.equal(request.init.headers["share-secret"], secret);
  assert.equal(request.init.headers.Authorization, "Bearer SYNTHETIC_TOKEN");
  for (const msgs of [
    [image(path), encoded(message({ id: 23n, type: 6, recalled: id }))],
    [encoded(message({ id, content: 1, to: "123", media: [[7, path]] }))],
    [image(path.replace("a1.easemob.com", "evil.invalid"))],
    [image(path, 2621441)],
    [encoded(message({ id }))],
  ]) {
    const bad = harness({ history: page(msgs), image: bytes });
    await assert.rejects(messagesImage(bad.ctx, args));
    assert.ok(!bad.calls.some((c) => c.url.includes("/chatfiles/")));
  }
  const invalid = harness({ history: page([image(path)]), image: new Uint8Array([1, 2, 3]) });
  await assert.rejects(messagesImage(invalid.ctx, args));
});

test("messages.image uses cached locator fast-path, thumbnail header/fallback, WebP and 2.5 MiB limit", async () => {
  const path = "https://a1.easemob.com/cx-dev/cxstudy/chatfiles/00000000-0000-4000-8000-000000000002";
  const secret = "synthetic-share-2";
  const id = 9007199254740994n;
  const args = { ...target, messageId: id.toString() };
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  // Minimal valid RIFF....WEBP header payload (synthetic test fixture).
  const webpBytes = Uint8Array.from([
    0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0x0d,
    0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0x00,
  ]);
  const makeImageMsg = (msgId, size = pngBytes.length) =>
    encoded(
      message({
        id: msgId,
        content: 1,
        media: [
          [7, path],
          [8, secret],
          [9, size],
        ],
      }),
    );

  // 1. messages.history populates image_locators cache; messages.image uses 1-request fast path with thumbnail header.
  const h = harness({
    history: { data: { msgs: [makeImageMsg(id, webpBytes.length)], is_last: true } },
    image: (_url, init) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: async () => (init.headers.thumbnail === "true" ? webpBytes : pngBytes),
    }),
  });
  await messagesHistory(h.ctx, target);
  const roamingBefore = h.calls.filter((c) => c.url.endsWith("messageroaming")).length;
  const thumbResult = await messagesImage(h.ctx, { ...args, variant: "thumbnail" });
  valid("messages.image", thumbResult);
  assert.equal(thumbResult.mimeType, "image/webp");
  assert.equal(thumbResult.base64, Buffer.from(webpBytes).toString("base64"));
  // Zero extra roaming calls thanks to cached locator!
  assert.equal(h.calls.filter((c) => c.url.endsWith("messageroaming")).length, roamingBefore);
  const thumbCall = h.calls.at(-1);
  assert.equal(thumbCall.init.headers.thumbnail, "true");
  assert.equal(thumbCall.init.headers["share-secret"], secret);

  // Original variant omits thumbnail header and still hits cached locator.
  const origResult = await messagesImage(h.ctx, { ...args, variant: "original" });
  valid("messages.image", origResult);
  assert.equal(origResult.mimeType, "image/png");
  assert.equal(h.calls.filter((c) => c.url.endsWith("messageroaming")).length, roamingBefore);
  assert.equal(h.calls.at(-1).init.headers.thumbnail, undefined);

  // Recalling the image in history evicts its cached locator.
  const recallHistory = harness({
    history: {
      data: {
        msgs: [makeImageMsg(id, webpBytes.length)],
        is_last: true,
      },
    },
    image: pngBytes,
  });
  await messagesHistory(recallHistory.ctx, target);
  const recallCache = recallHistory.ctx.cache.open("image_locators");
  assert.ok((await recallCache.get("123456_group_789012"))?.[id.toString()]);
  // Now simulate a refresh containing a recall tombstone for id.
  const recallOnly = harness({
    history: {
      data: {
        msgs: [encoded(message({ id: 23n, type: 6, recalled: id }))],
        is_last: true,
      },
    },
    image: pngBytes,
  });
  recallOnly.ctx.cache = recallHistory.ctx.cache;
  await messagesHistory(recallOnly.ctx, target);
  assert.equal((await recallCache.get("123456_group_789012"))?.[id.toString()], undefined);

  // Invalid variant is rejected.
  await assert.rejects(messagesImage(h.ctx, { ...args, variant: "preview" }), {
    code: "input_invalid_request",
  });

  // 2. Thumbnail 404 falls back cleanly to original download.
  const fallback = harness({
    history: { data: { msgs: [makeImageMsg(id, pngBytes.length)], is_last: true } },
    image: (_url, init) => {
      if (init.headers.thumbnail === "true") {
        return {
          ok: false,
          status: 404,
          headers: { get: () => null },
          arrayBuffer: async () => new Uint8Array(),
        };
      }
      return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => pngBytes };
    },
  });
  await messagesHistory(fallback.ctx, target);
  const fallbackResult = await messagesImage(fallback.ctx, { ...args, variant: "thumbnail" });
  valid("messages.image", fallbackResult);
  assert.equal(fallbackResult.mimeType, "image/png");
  const fileCalls = fallback.calls.filter((c) => c.url.includes("/chatfiles/"));
  assert.equal(fileCalls.length, 2);
  assert.equal(fileCalls[0].init.headers.thumbnail, "true");
  assert.equal(fileCalls[1].init.headers.thumbnail, undefined);

  // 3. > 1 MiB (< 2.5 MiB) image succeeds under updated 2.5 MiB limit.
  const largeJpeg = new Uint8Array(1500000);
  largeJpeg[0] = 0xff;
  largeJpeg[1] = 0xd8;
  largeJpeg[2] = 0xff;
  const largeH = harness({
    history: { data: { msgs: [makeImageMsg(id, largeJpeg.length)], is_last: true } },
    image: largeJpeg,
  });
  await messagesHistory(largeH.ctx, target);
  const largeResult = await messagesImage(largeH.ctx, { ...args, variant: "original" });
  valid("messages.image", largeResult);
  assert.equal(largeResult.mimeType, "image/jpeg");
  assert.equal(Buffer.from(largeResult.base64, "base64").length, largeJpeg.length);
});

test("incoming websocket messages omit sentinel admin senderId", () => {
  const queue = encode([[2, target.conversationId]]);
  const makeBatch = (metaFrom, bodyFrom) =>
    encode([
      [8, 0],
      [
        9,
        encode([
          [
            4,
            encode([
              [1, 9007199254740998n],
              ...(metaFrom ? [[2, encode([[2, metaFrom]])]] : []),
              [3, queue],
              [4, 1800000000000n],
              [
                6,
                encode([
                  [1, 2],
                  ...(bodyFrom ? [[2, encode([[2, bodyFrom]])]] : []),
                  [
                    4,
                    encode([
                      [1, 6],
                      [10, "CMD_MESSAGE_HINT"],
                    ]),
                  ],
                ]),
              ],
            ]),
          ],
        ]),
      ],
    ]);
  const adminOnly = incoming(makeBatch("admin", "admin"));
  assert.equal(adminOnly.items.length, 1);
  assert.equal(adminOnly.items[0].senderId, undefined);
  const withActor = incoming(makeBatch("admin", "456780"));
  assert.equal(withActor.items[0].senderId, "456780");
});
