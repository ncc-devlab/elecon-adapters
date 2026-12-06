import assert from "node:assert/strict";
import test from "node:test";
import { facultyReviewSubmit, facultyReviews } from "../src/faculty_reviews.js";

function fixture() {
  const now = 1800000000000,
    records = new Map(),
    calls = [];
  records.set(
    "xidian.auth/ids",
    JSON.stringify({
      version: 1,
      service: "ids",
      data: { verifiedSubject: "1111111111" },
      cookies: [
        {
          name: "CASTGC",
          value: "SYNTHETIC_CAMPUS",
          domain: "ids.xidian.edu.cn",
          hostOnly: true,
          path: "/",
          isSecure: true,
        },
      ],
    }),
  );
  let failSubmit = false,
    subject = "1111111111",
    flushed = 0;
  const ctx = {
    now: () => now,
    errors: { create: (code) => Object.assign(new Error(code), { code }) },
    credentials: {
      get: async (k, o) =>
        records.has(`${o.namespace}/${k}`) ? { value: records.get(`${o.namespace}/${k}`) } : null,
      set: async (k, v, o) => records.set(`${o.namespace}/${k}`, v),
      delete: async (k, o) => records.delete(`${o.namespace}/${k}`),
      flush: async () => {
        flushed++;
      },
    },
    signing: {
      publicKey: async () => ({ kty: "EC", crv: "P-256", x: "x".repeat(43), y: "y".repeat(43) }),
      sign: async () => "s".repeat(86),
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      let data;
      if (url.startsWith("https://ids.xidian.edu.cn/")) data = { code: 0, datas: { userid: subject } };
      else {
        const base =
          init.method === "GET"
            ? "https://elecon.xidian.one/teacher_review"
            : "https://elecon-teacher-reviews.nancunchild.workers.dev";
        assert.ok(url.startsWith(base + "/api/v1/"));
        if (init.method === "GET") assert.equal(init.headers.Authorization, undefined);
        assert.equal(init.headers.Cookie, undefined);
        assert.ok(!JSON.stringify(init).includes("SYNTHETIC_CAMPUS"));
        assert.ok(!JSON.stringify(init).includes(subject));
        if (url.includes("/auth/challenges"))
          data = {
            challengeId: "00000000-0000-4000-8000-000000000000",
            message:
              "elecon-reviews:v1\nelecon-teacher-reviews-v1\n00000000-0000-4000-8000-000000000000\nnonce\nthumb",
            expiresAt: now / 1000 + 300,
            algorithm: "ECDSA_P256_SHA256_P1363",
          };
        else if (url.includes("/auth/sessions"))
          data = {
            token: "t".repeat(43),
            expiresAt: now / 1000 + 604800,
            userId: "synthetic",
            eligibility: "client_reported_school_login",
          };
        else if (init.method === "POST") {
          assert.ok(flushed >= 2);
          if (failSubmit) throw new Error("synthetic_lost_response");
          data = { id: "synthetic-review", status: "pending" };
        } else if (url.includes("/legacy/groups"))
          data = {
            items: [
              {
                id: "duice:1",
                subject: "合成课程",
                teacher_name: "合成教师",
                teacher_id: null,
                identity_status: "unresolved",
                review_count: 12,
                good_count: 7,
              },
            ],
          };
        else if (url.endsWith("/teachers/xidian%3A123"))
          data = { id: "xidian:123", review_count: 35, good_count: 30 };
        else
          data = {
            items: [
              {
                id: "review:1",
                group_id: "duice:1",
                subject: "合成课程",
                content: "合成公开评价",
                is_good: 1,
                source: "duice",
                created_at: 1700000000,
                teacher_name: "合成教师",
                teacher_id: url.includes("/groups/") ? null : "xidian:123",
                identity_status: url.includes("/groups/") ? "unresolved" : "confirmed",
              },
            ],
            nextCursor: null,
          };
      }
      return {
        url,
        ok: true,
        status: 200,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ data }),
        text: async () => JSON.stringify(data),
      };
    },
  };
  return { ctx, calls, records, fail: (v) => (failSubmit = v), subject: (v) => (subject = v) };
}
const params = {
  teacherId: "123",
  subject: "合成课程",
  content: "合成测试评价内容",
  isGood: true,
  requestId: "synthetic_request_00001",
};
test("source groups become one paged list with stable full-range counts", async () => {
  const h = fixture(),
    p = { teacherId: "123", teacherName: "合成教师" };
  const result = await facultyReviews(h.ctx, p);
  assert.equal(result.items[0].identity, undefined);
  assert.equal(result.legacyGroups, undefined);
  assert.deepEqual(result.statistics, { total: 47, good: 37, bad: 10 });
  const next = await facultyReviews(h.ctx, { ...p, cursor: result.nextCursor });
  assert.equal(next.items[0].identity, undefined);
  assert.equal(next.nextCursor, undefined);
  assert.deepEqual(next.statistics, result.statistics);
  for (const cursor of [
    "bad-json",
    JSON.stringify(["xidian:999", p.teacherName, null, null]),
    JSON.stringify(["xidian:123", p.teacherName, "foreign-group", null]),
  ]) {
    await assert.rejects(facultyReviews(h.ctx, { ...p, cursor }), { code: "input_invalid_request" });
  }
  assert.equal(
    h.calls.some((c) => c.url.startsWith("https://ids.")),
    false,
  );
});
test("unassigned historical reviews are visible even when teacher ID counts are zero", async () => {
  const h = fixture(),
    fetch = h.ctx.fetch;
  h.ctx.fetch = async (url, init) => {
    const response = await fetch(url, init);
    if (url.endsWith("/teachers/xidian%3A123"))
      response.json = async () => ({ data: { id: "xidian:123", review_count: 0, good_count: 0 } });
    return response;
  };
  const result = await facultyReviews(h.ctx, { teacherId: "123", teacherName: "合成教师" });
  assert.deepEqual(result.statistics, { total: 12, good: 7, bad: 5 });
  assert.equal(result.items.length, 1);
  assert.equal(h.calls.filter((c) => c.url.includes("/groups/duice%3A1/reviews")).length, 1);
  assert.equal(
    h.calls.some((c) => c.url.includes("/teachers/xidian%3A123/reviews")),
    false,
  );
});
test("assigned groups are not double counted and malformed statistics remain errors", async () => {
  for (const assigned of [true, false]) {
    const h = fixture(),
      fetch = h.ctx.fetch;
    h.ctx.fetch = async (url, init) => {
      const response = await fetch(url, init);
      if (url.includes("/legacy/groups")) {
        const raw = await response.json();
        if (assigned) raw.data.items[0].teacher_id = "xidian:123";
        else raw.data.items[0].good_count = 13;
        response.json = async () => raw;
      }
      return response;
    };
    const work = facultyReviews(h.ctx, { teacherId: "123", teacherName: "合成教师" });
    if (assigned) assert.deepEqual((await work).statistics, { total: 35, good: 30, bad: 5 });
    else await assert.rejects(work, { code: "source_response_invalid" });
  }
});
test("submission is single, pending, independently authenticated and carries no school secrets", async () => {
  const h = fixture();
  assert.equal((await facultyReviewSubmit(h.ctx, params)).status, "pending");
  assert.equal((await facultyReviewSubmit(h.ctx, params)).status, "pending");
  assert.equal(h.calls.filter((c) => c.url.endsWith("/reviews") && c.init.method === "POST").length, 1);
});
test("unknown outcomes survive new explicit drafts and same-content retry reuses the original key", async () => {
  const h = fixture();
  h.fail(true);
  assert.equal((await facultyReviewSubmit(h.ctx, params)).status, "unknown");
  assert.equal(h.calls.filter((c) => c.url.endsWith("/reviews")).length, 1);
  await assert.rejects(facultyReviewSubmit(h.ctx, { ...params, content: "改变后的合成评价" }), {
    code: "input_invalid_request",
  });
  assert.equal(
    (
      await facultyReviewSubmit(h.ctx, {
        ...params,
        content: "另一条显式合成评价",
        requestId: "synthetic_request_00002",
      })
    ).status,
    "unknown",
  );
  assert.equal(JSON.parse(h.records.get("xidian.reviews/session")).pending.length, 2);
  h.fail(false);
  const result = await facultyReviewSubmit(h.ctx, { ...params, requestId: "fresh_request_after_reopen" });
  assert.equal(result.requestId, params.requestId);
  assert.equal(
    h.calls.filter((c) => c.url.endsWith("/reviews")).at(-1).init.headers["Idempotency-Key"],
    params.requestId,
  );
});
test("campus subject change never reuses the previous review token", async () => {
  const h = fixture();
  await facultyReviewSubmit(h.ctx, params);
  h.subject("2222222222");
  await facultyReviewSubmit(h.ctx, { ...params, requestId: "synthetic_request_00002" });
  assert.equal(h.calls.filter((c) => c.url.endsWith("/auth/sessions")).length, 2);
});
test("failed persistence stops before submission", async () => {
  const h = fixture();
  h.ctx.credentials.flush = async () => {
    throw new Error("synthetic_storage_failure");
  };
  await assert.rejects(facultyReviewSubmit(h.ctx, params), /synthetic_storage_failure/);
  assert.equal(
    h.calls.some((c) => c.url.endsWith("/reviews")),
    false,
  );
});

test("statistics retain full-range counts on later pages and reject invalid source counts or identity", async () => {
  const p = {
    teacherId: "123",
    teacherName: "合成教师",
    cursor: JSON.stringify(["xidian:123", "合成教师", null, "synthetic-page-two"]),
  };
  const h = fixture();
  const result = await facultyReviews(h.ctx, p);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.statistics, { total: 47, good: 37, bad: 10 });
  for (const row of [
    { id: "xidian:123", review_count: 1, good_count: 2 },
    { id: "xidian:123", review_count: -1, good_count: 0 },
    { id: "xidian:123", review_count: 2.5, good_count: 1 },
    { id: "xidian:456", review_count: 2, good_count: 1 },
    { id: "xidian:123", review_count: 2 },
  ]) {
    const h = fixture(),
      fetch = h.ctx.fetch;
    h.ctx.fetch = async (url, init) =>
      url.endsWith("/teachers/xidian%3A123")
        ? { ok: true, json: async () => ({ data: row }) }
        : fetch(url, init);
    await assert.rejects(facultyReviews(h.ctx, p), { code: "source_response_invalid" });
  }
  const empty = fixture(),
    fetch = empty.ctx.fetch;
  empty.ctx.fetch = async (url, init) =>
    url.endsWith("/teachers/xidian%3A123")
      ? { ok: true, json: async () => ({ data: { id: "xidian:123", review_count: 0, good_count: 0 } }) }
      : fetch(url, init);
  assert.deepEqual((await facultyReviews(empty.ctx, p)).statistics, { total: 12, good: 7, bad: 5 });
});
