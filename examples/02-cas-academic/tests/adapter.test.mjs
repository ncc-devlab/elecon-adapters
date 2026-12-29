import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { compilePackageProject } from "@elecon/cli";
import { createMockContext, withMockElecon } from "@elecon/sdk/testing";
import { assertValidSchema } from "../../test-support.mjs";
import { academicCapabilities, classroomControls, schedulePrefetch } from "../src/academic.js";
import { acquireCas, casCred, encryptCasPassword, exchangeJwxt, jwxtCred, ORIGIN, verifyJwxt } from "../src/auth.js";

const projectDir = fileURLToPath(new URL("..", import.meta.url));
const SALT = "16ByteSandboxKey";

describe("Example 2: CAS SSO + Dual-Session DAG + Extreme Academic", () => {
  it("compiles with declared browser permission, account sessions DAG, query.controls and query.prefetch", async () => {
    const compiled = await compilePackageProject(projectDir);
    assert.equal(compiled.length, 1);
    const manifest = compiled[0].source.manifest;
    assert.equal(manifest.id, "example-sandbox-academic");
    assert.equal(manifest.browser, true);
    assert.deepEqual(
      manifest.accounts[0].sessions.map((s) => ({ id: s.id, kind: s.acquisition.kind })),
      [
        { id: "cas", kind: "userInput" },
        { id: "jwxt", kind: "exchange" },
      ],
    );
    const capIds = manifest.capabilities.map((c) => c.id);
    assert.ok(capIds.includes("account.session"));
    assert.ok(capIds.includes("query.controls"));
    assert.ok(capIds.includes("query.prefetch"));
  });

  it("encrypts CAS password with AES-128-CBC (64-byte random prefix), handles Captcha/MFA, and exchanges ST ticket", async () => {
    const cipher1 = encryptCasPassword("elecon123", SALT);
    const cipher2 = encryptCasPassword("elecon123", SALT);
    assert.notEqual(cipher1, cipher2, "Random prefix + IV must produce non-deterministic ciphertext");
    assert.ok(Buffer.from(cipher1, "base64").byteLength >= 80);

    // Test Captcha + Principal Switch + ST ticket exchange end-to-end
    let loginAttempt = 0;
    const ctx = createMockContext({
      credentials: {
        "sandbox.academic/cas_session": JSON.stringify({ cookies: [], principal: "20260001" }),
        "sandbox.academic/jwxt_session": JSON.stringify({ cookies: [{ name: "JWXT_SESSION", value: "old" }] }),
      },
      accounts: {
        async password() {
          return { attemptId: "att-1", username: "20260002", password: "elecon123" };
        },
        async completePassword() {},
      },
      ui: {
        async requestInput() {
          return { captcha: "4289" };
        },
      },
      fetch: async (url, init) => {
        if (url === `${ORIGIN}/cas/login` && (!init?.method || init.method === "GET")) {
          return {
            status: 200,
            body: `<form id="casLoginForm"><input name="execution" value="e1s1" /><input id="pwdEncryptSalt" value="${SALT}" /></form>`,
          };
        }
        if (url === `${ORIGIN}/cas/login` && init?.method === "POST") {
          loginAttempt += 1;
          if (loginAttempt === 1) {
            return { status: 200, body: '<div id="captchaRequired">captcha</div>' };
          }
          assert.ok(String(init.body).includes("captcha=4289"));
          return {
            status: 200,
            headers: { "set-cookie": "CASTGC=tgc-20260002; Path=/cas; HttpOnly; Secure" },
            body: "ok",
          };
        }
        if (url === `${ORIGIN}/cas/profile`) {
          return { status: 200, json: { ok: true, uid: "20260002", name: "陈校验" } };
        }
        if (url.startsWith(`${ORIGIN}/cas/login?service=`)) {
          return {
            status: 302,
            headers: { location: `${ORIGIN}/jwxt/sso?ticket=ST-valid-ticket` },
          };
        }
        if (url === `${ORIGIN}/jwxt/sso?ticket=ST-valid-ticket`) {
          return {
            status: 200,
            headers: { "set-cookie": "JWXT_SESSION=jwxt-20260002; Path=/jwxt; HttpOnly; Secure" },
            json: { ok: true, uid: "20260002" },
          };
        }
        if (url === `${ORIGIN}/jwxt/api/profile`) {
          return { status: 200, json: { uid: "20260002", name: "陈校验" } };
        }
        throw new Error(`Unexpected url: ${url}`);
      },
    });

    const casState = await withMockElecon(ctx, () => acquireCas(ctx));
    assert.equal(casState.status, "authenticated");
    assert.equal(casState.principal, "20260002");
    assert.equal(loginAttempt, 2);
    // Principal switched from 20260001 -> 20260002, so stale jwxt session was wiped!
    assert.equal(await jwxtCred.getJSON(ctx), null);
    assert.ok(await casCred.getJSON(ctx));

    // Exchange root CAS ticket for child JWXT session
    const jwxtState = await withMockElecon(ctx, () => exchangeJwxt(ctx));
    assert.equal(jwxtState.status, "authenticated");
    assert.equal((await withMockElecon(ctx, () => verifyJwxt(ctx))).status, "authenticated");
  });

  it("handles MFA challenge (20260003) cleanly", async () => {
    const ctx = createMockContext({
      accounts: {
        async password() {
          return { attemptId: "att-mfa", username: "20260003", password: "elecon123" };
        },
        async completePassword() {},
      },
      ui: {
        async requestInput() {
          return { code: "123456" };
        },
      },
      routes: {
        [`${ORIGIN}/cas/login`]: (_u, init) =>
          init?.method === "POST"
            ? {
                status: 200,
                body: '<div id="mfaRequired"><form id="mfaForm"><input name="mfaToken" value="tok-mfa-1" /></form></div>',
              }
            : {
                status: 200,
                body: `<form id="casLoginForm"><input name="execution" value="e1s1" /><input id="pwdEncryptSalt" value="${SALT}" /></form>`,
              },
        [`${ORIGIN}/cas/mfa`]: {
          status: 200,
          headers: { "set-cookie": "CASTGC=tgc-mfa; Path=/cas; HttpOnly" },
          body: "ok",
        },
        [`${ORIGIN}/cas/profile`]: { status: 200, json: { ok: true, uid: "20260003", name: "周二次" } },
      },
    });
    const res = await withMockElecon(ctx, () => acquireCas(ctx));
    assert.equal(res.status, "authenticated");
    assert.equal(res.principal, "20260003");
  });

  it("validates extreme academic capabilities, pagination loop guard, 0/ungraded scores, and 403 business error", async () => {
    const jwxtCookie = {
      cookies: [
        {
          name: "JWXT_SESSION",
          value: "tok-1",
          domain: "example2.sandbox.elecon.app",
          hostOnly: true,
          path: "/jwxt",
          isSecure: true,
          isHttpOnly: true,
        },
      ],
      principal: "20260001",
    };

    const ctx = createMockContext({
      credentials: { "sandbox.academic/jwxt_session": JSON.stringify(jwxtCookie) },
      routes: {
        [`${ORIGIN}/jwxt/api/terms`]: {
          status: 200,
          json: {
            currentTerm: "2026-2027-1",
            terms: [{ id: "2026-2027-1", name: "2026-2027 第一学期", startDate: "2026-09-02", totalWeeks: 20, current: true }],
          },
        },
        [`${ORIGIN}/jwxt/api/calendar?term=2026-2027-1`]: {
          status: 200,
          json: {
            term: "2026-2027-1",
            termStartDate: "2026-09-02",
            holidays: [{ name: "国庆节", startDate: "2026-10-01" }],
            adjustments: [{ date: "2026-09-05", note: "补课" }],
          },
        },
        [`${ORIGIN}/jwxt/api/schedule?term=2026-2027-1&week=1`]: {
          status: 200,
          json: {
            term: "2026-2027-1",
            week: 1,
            courses: [
              { courseId: "CS-101", courseName: "数据结构", teacher: "王明", teacherId: "T001", dayOfWeek: 1, startSection: 1, endSection: 2, location: "B204", status: "normal" },
              { courseId: "EE-108", courseName: "数字逻辑", teacher: "王明", teacherId: "T002", dayOfWeek: 3, startSection: 3, endSection: 4, location: "II302", status: "cancelled", note: "停课" },
            ],
          },
        },
        [`${ORIGIN}/jwxt/api/schedule?term=2026-2027-1&week=19`]: {
          status: 200,
          json: { term: "2026-2027-1", week: 19, courses: [] },
        },
        [`${ORIGIN}/jwxt/api/grades?page=1&term=2026-2027-1`]: {
          status: 200,
          json: {
            page: 1,
            hasMore: true,
            items: [
              { courseId: "PE-102", courseName: "体育", credit: 1, score: 0, gpa: 0, examKind: "normal" },
              { courseId: "CS-299", courseName: "开题", credit: 2, score: null, gradeText: null, examKind: "normal" },
            ],
          },
        },
        [`${ORIGIN}/jwxt/api/grades?page=2&term=2026-2027-1`]: {
          status: 200,
          json: {
            page: 2,
            hasMore: false,
            items: [
              { courseId: "HUM-105", courseName: "写作", credit: 2, score: null, gradeText: "优秀", gpa: 4.0, examKind: "normal" },
              { courseId: "MATH-102", courseName: "高数", credit: 5, score: 76, gpa: 2.7, examKind: "retake" },
            ],
          },
        },
        // Pagination loop scenario: page 1 & page 2 repeat identical records with hasMore=true forever
        [`${ORIGIN}/jwxt/api/grades?page=1&scenario=pagination-loop`]: {
          status: 200,
          json: { page: 1, hasMore: true, items: [{ courseId: "CS-101", courseName: "数据结构", credit: 4, score: 92 }] },
        },
        [`${ORIGIN}/jwxt/api/grades?page=2&scenario=pagination-loop`]: {
          status: 200,
          json: { page: 2, hasMore: true, items: [{ courseId: "CS-101", courseName: "数据结构", credit: 4, score: 92 }] },
        },
        [`${ORIGIN}/jwxt/api/exams?term=2026-2027-1`]: {
          status: 200,
          json: {
            term: "2026-2027-1",
            items: [
              { id: "ex-1", courseName: "数据结构", startAt: "2027-01-06T09:00:00+08:00", endAt: "2027-01-06T11:00:00+08:00", location: "B204", seat: "A12", kind: "final" },
              { id: "ex-2", courseName: "概率论", startAt: null, location: null, kind: "final" },
            ],
          },
        },
        [`${ORIGIN}/jwxt/api/profile`]: {
          status: 200,
          json: { uid: "20260001", name: "林示例", department: "计科院", major: "CS", grade: "2026", role: "undergraduate" },
        },
        [`${ORIGIN}/jwxt/api/profile?scenario=child-expired`]: {
          status: 302,
          headers: { location: "/cas/login?service=..." },
        },
        [`${ORIGIN}/jwxt/api/profile?scenario=403-no-login`]: {
          status: 403,
          json: { code: "permission_denied", message: "选课高峰期暂停查询" },
        },
        [`${ORIGIN}/jwxt/api/classrooms/buildings`]: {
          status: 200,
          json: { campuses: [{ id: "north", name: "北校区", buildings: [{ id: "B", name: "B 教学楼" }] }] },
        },
        [`${ORIGIN}/jwxt/api/classrooms/types`]: {
          status: 200,
          json: { types: [{ id: "all", name: "全部" }, { id: "smart", name: "智慧教室" }] },
        },
        [`${ORIGIN}/jwxt/api/classrooms/available?building=B&date=2026-09-10&type=all`]: {
          status: 200,
          json: {
            date: "2026-09-10",
            rooms: [
              { id: "B-101", name: "B楼 101", buildingId: "B", capacity: 120, sections: [{ section: 1, status: "occupied" }, { section: 2, status: "free" }] },
            ],
          },
        },
      },
    });

    const terms = assertValidSchema("term.list", await withMockElecon(ctx, () => academicCapabilities["term.list"](ctx, {})));
    assert.equal(terms.currentTerm, "2026-2027-1");

    const cal = assertValidSchema("calendar.academic", await withMockElecon(ctx, () => academicCapabilities["calendar.academic"](ctx, { term: "2026-2027-1" })));
    assert.equal(cal.startDate, "2026-09-02");

    const w1 = assertValidSchema("schedule.week", await withMockElecon(ctx, () => academicCapabilities["schedule.week"](ctx, { term: "2026-2027-1", week: 1 })));
    assert.equal(w1.days.length, 2);
    assert.ok(w1.days[0].slots[0].teacher.includes("T001"));
    assert.ok(w1.days[1].slots[0].teacher.includes("T002"));
    assert.equal(w1.days[1].slots[0].changeType, "cancelled");

    const w19 = assertValidSchema("schedule.week", await withMockElecon(ctx, () => academicCapabilities["schedule.week"](ctx, { term: "2026-2027-1", week: 19 })));
    assert.deepEqual(w19.days, []);

    const grades = assertValidSchema("grades.list", await withMockElecon(ctx, () => academicCapabilities["grades.list"](ctx, { term: "2026-2027-1" })));
    assert.equal(grades.items.length, 4);
    assert.equal(grades.items[0].score.value, 0, "Literal 0 score MUST be preserved");
    assert.equal(grades.items[1].score.status, "notReleased", "Ungraded score MUST NOT become 0");
    assert.equal(grades.items[2].score.kind, "letter");
    assert.equal(grades.items[3].sourceStatus, "retake");

    // Loop guard breaks cleanly after page 2 returns duplicate rows
    const looped = assertValidSchema("grades.list", await withMockElecon(ctx, () => academicCapabilities["grades.list"](ctx, { scenario: "pagination-loop" })));
    assert.equal(looped.items.length, 1);
    assert.equal(looped.hasNext, false);

    const exams = assertValidSchema("exam.list", await withMockElecon(ctx, () => academicCapabilities["exam.list"](ctx, { term: "2026-2027-1" })));
    assert.equal(exams.items[0].status, "scheduled");
    assert.equal(exams.items[1].status, "unknown");
    assert.equal(Object.hasOwn(exams.items[1], "examAt"), false);

    assertValidSchema("profile.me", await withMockElecon(ctx, () => academicCapabilities["profile.me"](ctx, {})));
    assertValidSchema("classroom.buildings", await withMockElecon(ctx, () => academicCapabilities["classroom.buildings"](ctx, {})));
    assertValidSchema("classroom.available", await withMockElecon(ctx, () => academicCapabilities["classroom.available"](ctx, {})));

    const ctrlInitial = assertValidSchema("query.controls", {
      target: "classroom.available",
      ...(await withMockElecon(ctx, () => classroomControls(ctx, {}))),
    });
    assert.equal(ctrlInitial.controls[2].deferred, true);

    const ctrlResolved = assertValidSchema("query.controls", {
      target: "classroom.available",
      ...(await withMockElecon(ctx, () => classroomControls(ctx, { load: ["roomType"] }))),
    });
    assert.equal(ctrlResolved.controls[2].options.length, 2);

    assertValidSchema("query.prefetch", await withMockElecon(ctx, () => schedulePrefetch(ctx, { seed: { params: { term: "2026-2027-1", week: 1 } } })));

    // child-expired -> authentication_required scoped to jwxt session (triggers host exchange!)
    await assert.rejects(
      withMockElecon(ctx, () => academicCapabilities["profile.me"](ctx, { scenario: "child-expired" })),
      (err) => err?.code === "authentication_required",
    );

    // 403-no-login -> script_business_error (MUST NOT trigger login prompt!)
    await assert.rejects(
      withMockElecon(ctx, () => academicCapabilities["profile.me"](ctx, { scenario: "403-no-login" })),
      { code: "script_business_error" },
    );
  });
});
