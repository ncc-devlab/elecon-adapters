import assert from "node:assert/strict";
import test from "node:test";
import { facultyReviewSubmit, facultyReviews } from "../src/faculty_reviews.js";
import { ensurePidsTicket, signPidsChallenge } from "../src/pids.js";

const SYNTHETIC_TX_ID = "0123456789abcdef0123456789abcdef";
const SYNTHETIC_REDEEM = "r".repeat(43);
const syntheticJwt = "a.b.c";
const SYNTHETIC_TOKEN = "t".repeat(43);

function fixture({ locale = "zh-CN", ehallSetCookieOnce = false, ticketPendingOnce = false } = {}) {
  const now = 1800000000000;
  const records = new Map();
  const calls = [];
  const proofCalls = [];
  records.set(
    "xidian.auth/ids",
    JSON.stringify({
      version: 1,
      service: "ids",
      data: { verifiedSubject: "1111111111" },
      cookies: [
        {
          name: "CASTGC",
          value: "SYNTHETIC_CAMPUS_TGT",
          domain: "ids.xidian.edu.cn",
          hostOnly: true,
          path: "/",
          isSecure: true,
        },
      ],
    }),
  );
  records.set(
    "xidian.auth/ehall",
    JSON.stringify({
      version: 1,
      service: "ehall",
      data: {},
      cookies: [
        {
          name: "MOD_AMP_AUTH",
          value: "SYNTHETIC_EHALL_SESSION",
          domain: "ehall.xidian.edu.cn",
          hostOnly: true,
          path: "/",
          isSecure: true,
        },
      ],
    }),
  );

  let failSubmit = false;
  let subject = "1111111111";
  let flushed = 0;
  let ehallProbeCount = 0;
  let ticketPollCount = 0;
  let proofCloseCode = 1000;

  const ctx = {
    locale,
    now: () => now,
    errors: {
      business: (code, message) =>
        Object.assign(new Error(message ?? code), { code: "script_business_error", businessCode: code }),
    },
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
    tlsNotary: {
      proveProxy: async (request) => {
        proofCalls.push(request);
        return {
          closeCode: proofCloseCode,
          closeReason: proofCloseCode === 1000 ? "verified" : "failed",
          httpStatus: 200,
          sentBytes: 240,
          recvBytes: 512,
          redactedBytes: 42,
          elapsedMs: 1200,
          decompressMs: 180,
        };
      },
    },
    fetch: async (url, init = {}) => {
      calls.push({ url, init });
      const headers = init.headers ?? {};
      if (url.startsWith("https://ids.xidian.edu.cn/authserver/login")) {
        return {
          url,
          ok: false,
          status: 302,
          headers: {
            get: (k) =>
              k.toLowerCase() === "location"
                ? "https://ehall.xidian.edu.cn:443/login?ticket=SYNTHETIC_ST"
                : null,
            getSetCookie: () => [],
          },
          json: async () => ({}),
          text: async () => "",
        };
      }
      if (
        url.startsWith("https://ehall.xidian.edu.cn:443/login") ||
        url.startsWith("https://ehall.xidian.edu.cn/login")
      ) {
        return {
          url: "https://ehall.xidian.edu.cn/new/index.html",
          ok: true,
          status: 200,
          headers: {
            get: () => null,
            getSetCookie: () => ["MOD_AMP_AUTH=SYNTHETIC_EHALL_EXCHANGED; Path=/; Secure"],
          },
          json: async () => ({}),
          text: async () => "<html>ok</html>",
        };
      }
      if (url.startsWith("https://ids.xidian.edu.cn/")) {
        const data = { code: 0, datas: { userid: subject } };
        return {
          url,
          ok: true,
          status: 200,
          headers: { get: () => null, getSetCookie: () => [] },
          json: async () => data,
          text: async () => JSON.stringify(data),
        };
      }
      if (url === "https://ehall.xidian.edu.cn/jsonp/userInfo.json") {
        ehallProbeCount++;
        const setCookies =
          ehallSetCookieOnce && ehallProbeCount === 1
            ? ["MOD_AMP_AUTH=SYNTHETIC_EHALL_ROTATED; Path=/; Secure"]
            : [];
        const data = { hasLogin: true, userId: subject };
        return {
          url,
          ok: true,
          status: 200,
          headers: { get: () => null, getSetCookie: () => setCookies },
          json: async () => data,
          text: async () => JSON.stringify(data),
        };
      }
      if (url.startsWith("https://pids.xidian.one/")) {
        assert.equal(headers.Cookie, undefined);
        const serialized = JSON.stringify(init);
        assert.ok(!serialized.includes("SYNTHETIC_CAMPUS_TGT"));
        assert.ok(!serialized.includes("SYNTHETIC_EHALL"));
        assert.ok(!serialized.includes(subject));
        if (url.endsWith("/v1/transactions")) {
          const body = JSON.parse(init.body);
          assert.equal(body.holderPublicKey.kty, "EC");
          assert.equal(body.holderPublicKey.crv, "P-256");
          assert.equal(body.holderPublicKey.d, undefined);
          const data = { id: SYNTHETIC_TX_ID, redeem: SYNTHETIC_REDEEM, expires: now / 1000 + 300 };
          return {
            url,
            ok: true,
            status: 201,
            headers: { get: () => null, getSetCookie: () => [] },
            json: async () => data,
            text: async () => JSON.stringify(data),
          };
        }
        if (url.endsWith("/v1/ticket")) {
          ticketPollCount++;
          if (ticketPendingOnce && ticketPollCount === 1) {
            return {
              url,
              ok: true,
              status: 202,
              headers: { get: () => null, getSetCookie: () => [] },
              json: async () => ({ status: "pending" }),
              text: async () => '{"status":"pending"}',
            };
          }
          const data = { ticket: syntheticJwt, expires_at: now / 1000 + 90 * 86400 };
          return {
            url,
            ok: true,
            status: 200,
            headers: { get: () => null, getSetCookie: () => [] },
            json: async () => data,
            text: async () => JSON.stringify(data),
          };
        }
      }

      assert.ok(url.startsWith("https://rateprofessors.xidian.one/api/v1/"), `unexpected URL: ${url}`);
      if ((init.method ?? "GET") === "GET") assert.equal(headers.Authorization, undefined);
      assert.equal(headers.Cookie, undefined);
      const serialized = JSON.stringify(init);
      assert.ok(!serialized.includes("SYNTHETIC_CAMPUS_TGT"));
      assert.ok(!serialized.includes("SYNTHETIC_EHALL"));
      assert.ok(!serialized.includes(subject));

      let status = 200;
      let data;
      if (url.endsWith("/auth/pids/challenge")) {
        status = 201;
        data = {
          challengeId: "00000000-0000-4000-8000-000000000000",
          message:
            "pids-login:v1\nhttps://rateprofessors.xidian.one\n00000000-0000-4000-8000-000000000000\nnonce",
          expiresAt: now / 1000 + 300,
          algorithm: "ECDSA_P256_SHA256_P1363",
        };
      } else if (url.endsWith("/auth/pids/session")) {
        const body = JSON.parse(init.body);
        assert.equal(body.ticket, syntheticJwt);
        assert.equal(body.signature.length, 86);
        data = {
          token: SYNTHETIC_TOKEN,
          expiresAt: now / 1000 + 604800,
          userId: "synthetic-user-id",
          authProvider: "pids",
        };
      } else if (url.endsWith("/reviews") && init.method === "POST") {
        assert.ok(flushed >= 2);
        if (failSubmit) throw new Error("synthetic_lost_response");
        status = 201;
        data = { id: "synthetic-review", status: "pending" };
      } else if (url.endsWith("/teachers/xidian%3A123")) {
        data = {
          id: "xidian:123",
          name: "合成教师",
          reviewCount: 4,
          avgOverall: 4.5,
          ratedOverallCount: 4,
          avgDifficulty: 3.0,
          ratedDifficultyCount: 2,
          wouldTakeAgainCount: 3,
          wouldTakeAgainTotal: 4,
          topTags: [
            { tag: "clear_lectures", count: 3 },
            { tag: "good_grading", count: 2 },
          ],
          unresolvedHistoricalGroupCount: 1,
        };
      } else if (url.endsWith("/teachers/xidian%3A123/groups")) {
        data = {
          items: [
            {
              id: "campus:1",
              teacherId: "xidian:123",
              teacherName: "合成教师",
              courseName: "合成主干课",
              reviewCount: 4,
            },
          ],
        };
      } else if (url.includes("/historical/groups")) {
        data = {
          items: [
            {
              id: "duice:1",
              teacherId: null,
              teacherName: "合成教师",
              courseName: "合成选修课",
              identityStatus: "unresolved",
              reviewCount: 2,
              avgOverall: 3.0,
              ratedOverallCount: 2,
              avgDifficulty: 4.0,
              ratedDifficultyCount: 2,
              wouldTakeAgainCount: 1,
              wouldTakeAgainTotal: 2,
              topTags: [{ tag: "good_grading", count: 2 }],
            },
          ],
        };
      } else {
        const isGroup = url.includes("/groups/");
        data = {
          items: [
            {
              id: isGroup ? "review:hist1" : "review:1",
              groupId: isGroup ? "duice:1" : "campus:1",
              teacherId: isGroup ? null : "xidian:123",
              teacherName: "合成教师",
              courseName: isGroup ? "合成选修课" : "合成主干课",
              content: isGroup ? "合成历史评价内容" : "合成社区公开评价",
              overallScore: isGroup ? 3 : 5,
              difficultyScore: isGroup ? 4 : 3,
              wouldTakeAgain: !isGroup,
              tags: isGroup ? ["good_grading"] : ["clear_lectures", "good_grading"],
              identityStatus: isGroup ? "unresolved" : "confirmed",
              createdAt: 1700000000,
            },
          ],
          nextCursor: null,
        };
      }
      return {
        url,
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ data }),
        text: async () => JSON.stringify({ data }),
      };
    },
  };
  return {
    ctx,
    calls,
    proofCalls,
    records,
    fail: (v) => (failSubmit = v),
    subject: (v) => (subject = v),
    setProofCloseCode: (v) => (proofCloseCode = v),
  };
}

const params = {
  teacherId: "123",
  teacherName: "合成教师",
  subject: "合成主干课",
  content: "合成测试评价内容足够长",
  rating: { kind: "stars5", score: 5 },
  difficultyScore: 3,
  wouldTakeAgain: true,
  tags: ["clear_lectures", "good_grading"],
  requestId: "synthetic_request_00001",
};

test("multi-dimensional reviews merge confirmed + historical buckets with stable weighted stats", async () => {
  const h = fixture();
  const p = { teacherId: "123", teacherName: "合成教师" };
  const result = await facultyReviews(h.ctx, p);
  assert.equal(result.teacherName, "合成教师");
  assert.deepEqual(result.ratingScale, { kind: "stars5", starStep: "whole" });
  assert.deepEqual(result.dimensions.difficulty, { min: 1, max: 5, step: 1, optional: true });
  assert.deepEqual(result.dimensions.wouldTakeAgain, { optional: true });
  assert.equal(result.dimensions.tags.maxSelect, 3);
  assert.equal(result.dimensions.tags.options.length, 16);
  assert.equal(result.dimensions.tags.options[0].label, "给分好");
  assert.deepEqual(result.dimensions.subjects, ["合成主干课", "合成选修课"]);
  assert.deepEqual(result.statistics, {
    total: 6,
    average: 4,
    ratedOverallCount: 6,
    averageDifficulty: 3.5,
    ratedDifficultyCount: 4,
    wouldTakeAgainCount: 4,
    wouldTakeAgainTotal: 6,
    topTags: [
      { id: "good_grading", label: "给分好", count: 4 },
      { id: "clear_lectures", label: "讲课清晰", count: 3 },
    ],
  });
  assert.equal(result.items[0].rating.score, 5);
  assert.equal(result.items[0].difficultyScore, 3);
  assert.equal(result.items[0].wouldTakeAgain, true);
  assert.deepEqual(result.items[0].tags, ["clear_lectures", "good_grading"]);
  assert.equal("source" in result.items[0], false);
  assert.equal(result.sourceLabel, "西电评教社区");
  assert.equal(result.sourceUrl, "https://rateprofessors.xidian.one");

  const next = await facultyReviews(h.ctx, { ...p, cursor: result.nextCursor });
  assert.equal(next.items[0].id, "review:hist1");
  assert.equal("source" in next.items[0], false);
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
    h.calls.some(
      (c) =>
        c.url.startsWith("https://ids.") ||
        c.url.startsWith("https://ehall.") ||
        c.url.startsWith("https://pids."),
    ),
    false,
  );
  assert.equal(h.proofCalls.length, 0);
});

test("English locale localizes tag catalog and topTags labels", async () => {
  const h = fixture({ locale: "en-US" });
  const result = await facultyReviews(h.ctx, { teacherId: "123", teacherName: "合成教师" });
  assert.equal(result.dimensions.tags.options[0].label, "Generous grading");
  assert.equal(result.statistics.topTags[0].label, "Generous grading");
});

test("unindexed teacher (404) falls back cleanly to unresolved historical reviews", async () => {
  const h = fixture();
  const baseFetch = h.ctx.fetch;
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/teachers/xidian%3A123")) {
      return {
        url,
        ok: false,
        status: 404,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ error: { code: "TEACHER_NOT_FOUND" } }),
        text: async () => '{"error":{"code":"TEACHER_NOT_FOUND"}}',
      };
    }
    return baseFetch(url, init);
  };
  const result = await facultyReviews(h.ctx, { teacherId: "123", teacherName: "合成教师" });
  assert.equal(result.statistics.total, 2);
  assert.equal(result.statistics.average, 3);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "review:hist1");
  assert.equal(
    h.calls.some((c) => c.url.includes("/teachers/xidian%3A123/reviews")),
    false,
  );
});

test("assigned historical groups are not double counted and invalid stats are rejected", async () => {
  for (const assigned of [true, false]) {
    const h = fixture();
    const baseFetch = h.ctx.fetch;
    h.ctx.fetch = async (url, init) => {
      const response = await baseFetch(url, init);
      if (url.includes("/historical/groups")) {
        const raw = await response.json();
        if (assigned) raw.data.items[0].teacherId = "xidian:123";
        else raw.data.items[0].wouldTakeAgainCount = 99;
        response.json = async () => raw;
      }
      return response;
    };
    const work = facultyReviews(h.ctx, { teacherId: "123", teacherName: "合成教师" });
    if (assigned) assert.equal((await work).statistics.total, 4);
    else await assert.rejects(work, { code: "source_response_invalid" });
  }
});

test("pIDS Scheme C settles eHall Set-Cookie, proves via TLSNotary Proxy, caches 90d ticket, and submits once", async () => {
  const h = fixture({ ehallSetCookieOnce: true, ticketPendingOnce: true });
  await assert.rejects(facultyReviewSubmit(h.ctx, { ...params, teacherName: "   " }), {
    code: "input_invalid_request",
  });
  await assert.rejects(
    facultyReviewSubmit(h.ctx, { ...params, rating: { kind: "thumbs", sentiment: "good" } }),
    {
      code: "input_invalid_request",
    },
  );

  const first = await facultyReviewSubmit(h.ctx, params);
  assert.equal(first.status, "pending");
  assert.equal(first.reviewId, "synthetic-review");
  assert.equal(h.proofCalls.length, 1);
  assert.deepEqual(h.proofCalls[0], {
    verifierUrl: `wss://pids.xidian.one/v1/proof/${SYNTHETIC_TX_ID}`,
    verifierProtocols: [`pids.${SYNTHETIC_REDEEM}`],
    targetHost: "ehall.xidian.edu.cn",
    requestPath: "/jsonp/userInfo.json",
    headers: [
      ["X-Pids-Transaction", SYNTHETIC_TX_ID],
      ["Cookie", "MOD_AMP_AUTH=SYNTHETIC_EHALL_ROTATED"],
    ],
    redactHeaders: ["Cookie"],
    eofTextFrame: "eof",
    timeoutMs: 90000,
  });

  const second = await facultyReviewSubmit(h.ctx, params);
  assert.equal(second.status, "pending");
  assert.equal(h.calls.filter((c) => c.url.endsWith("/reviews") && c.init.method === "POST").length, 1);
  assert.equal(h.proofCalls.length, 1);
  assert.ok(h.records.has("xidian.pids/ticket"));

  const third = await facultyReviewSubmit(h.ctx, {
    ...params,
    content: "另一条通过缓存票据提交的评价",
    requestId: "synthetic_request_00002",
  });
  assert.equal(third.status, "pending");
  assert.equal(h.proofCalls.length, 1);
  assert.equal(h.calls.filter((c) => c.url.endsWith("/v1/transactions")).length, 1);
});

test("expired or rejected pIDS ticket clears cache and re-proves once automatically", async () => {
  const h = fixture();
  h.records.set(
    "xidian.pids/ticket",
    JSON.stringify({
      version: 1,
      binding: JSON.stringify(["https://pids.xidian.one", "xidian-campus", "1111111111"]),
      ticket: "stale.jwt.token",
      expiresAt: h.ctx.now() + 86400000,
    }),
  );
  let sessionAttempts = 0;
  const baseFetch = h.ctx.fetch;
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/auth/pids/session")) {
      sessionAttempts++;
      if (sessionAttempts === 1) {
        return {
          url,
          ok: false,
          status: 401,
          headers: { get: () => null, getSetCookie: () => [] },
          json: async () => ({ error: { code: "PIDS_TICKET_EXPIRED" } }),
          text: async () => '{"error":{"code":"PIDS_TICKET_EXPIRED"}}',
        };
      }
    }
    return baseFetch(url, init);
  };
  const res = await facultyReviewSubmit(h.ctx, params);
  assert.equal(res.status, "pending");
  assert.equal(sessionAttempts, 2);
  assert.equal(h.proofCalls.length, 1);
});

test("signPidsChallenge rejects cross-origin phishing messages before signing", async () => {
  const h = fixture();
  await assert.rejects(
    signPidsChallenge(h.ctx, {
      origin: "https://rateprofessors.xidian.one",
      challengeId: "cid-1",
      message: "pids-login:v1\nhttps://evil.example\ncid-1\nnonce",
      binding: "b",
    }),
    { code: "source_response_invalid" },
  );
});

test("pIDS 4003 closeCode maps to authentication_required and 429/503 map to unavailable", async () => {
  const h = fixture();
  h.setProofCloseCode(4003);
  await assert.rejects(ensurePidsTicket(h.ctx, "1111111111"), { code: "authentication_required" });

  for (const status of [429, 503]) {
    const h2 = fixture();
    const baseFetch = h2.ctx.fetch;
    h2.ctx.fetch = async (url, init) => {
      if (url.endsWith("/v1/transactions")) {
        return {
          url,
          ok: false,
          status,
          headers: {
            get: (k) => (k === "retry-after" && status === 429 ? "120" : null),
            getSetCookie: () => [],
          },
          json: async () => ({ error: status === 429 ? "rate_limited" : "service_busy" }),
          text: async () => "{}",
        };
      }
      return baseFetch(url, init);
    };
    await assert.rejects(ensurePidsTicket(h2.ctx, "1111111111"), { code: "source_unavailable" });
  }
});

test("unknown outcomes survive new explicit drafts and same-content retry reuses original key", async () => {
  const h = fixture();
  h.fail(true);
  assert.equal((await facultyReviewSubmit(h.ctx, params)).status, "unknown");
  assert.equal(h.calls.filter((c) => c.url.endsWith("/reviews")).length, 1);
  await assert.rejects(facultyReviewSubmit(h.ctx, { ...params, content: "改变后的合成评价内容" }), {
    code: "input_invalid_request",
  });
  assert.equal(
    (
      await facultyReviewSubmit(h.ctx, {
        ...params,
        content: "另一条显式合成评价内容",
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

test("401 on review submission clears token and pending instead of returning unknown", async () => {
  const h = fixture();
  const baseFetch = h.ctx.fetch;
  h.ctx.fetch = async (url, init) => {
    if (url.endsWith("/reviews") && init.method === "POST") {
      return {
        url,
        ok: false,
        status: 401,
        headers: { get: () => null, getSetCookie: () => [] },
        json: async () => ({ error: { code: "UNAUTHORIZED" } }),
        text: async () => '{"error":{"code":"UNAUTHORIZED"}}',
      };
    }
    return baseFetch(url, init);
  };
  await assert.rejects(facultyReviewSubmit(h.ctx, params), { code: "authentication_required" });
  const state = JSON.parse(h.records.get("xidian.reviews/session"));
  assert.equal(state.token, undefined);
  assert.deepEqual(state.pending, []);
});

test("campus subject change isolates both pIDS ticket and review session", async () => {
  const h = fixture();
  await facultyReviewSubmit(h.ctx, params);
  assert.equal(h.proofCalls.length, 1);
  h.subject("2222222222");
  await facultyReviewSubmit(h.ctx, { ...params, requestId: "synthetic_request_00002" });
  assert.equal(h.proofCalls.length, 2);
  assert.equal(h.calls.filter((c) => c.url.endsWith("/auth/pids/session")).length, 2);
});

test("failed persistence stops before submission", async () => {
  const h = fixture();
  await ensurePidsTicket(h.ctx, "1111111111");
  h.ctx.credentials.flush = async () => {
    throw new Error("synthetic_storage_failure");
  };
  await assert.rejects(facultyReviewSubmit(h.ctx, params), /synthetic_storage_failure/);
  assert.equal(
    h.calls.some((c) => c.url.endsWith("/reviews")),
    false,
  );
});
