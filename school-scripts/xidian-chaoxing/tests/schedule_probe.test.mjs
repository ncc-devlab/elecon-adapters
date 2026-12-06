import assert from "node:assert/strict";
import test from "node:test";
import { chaoxingWeek, compareSchedule, syntheticContext } from "../research/schedule-compare.mjs";
import { capabilities as deviceCapabilities } from "../research/schedule-device.js";
import { endpointLabel, fieldCoverage, measureScheduleRun } from "../research/schedule-metrics.js";
import {
  compareScheduleSemantics,
  countAcademicChanges,
  emptyAcademicChanges,
} from "../research/schedule-semantics.js";

test("schedule comparison executes current module and keeps term/cache coverage distinct", async () => {
  const report = await compareSchedule(syntheticContext(), { samples: 1 });
  assert.equal(report.current.rows[0].requests, 4);
  assert.equal(report.candidate.rows[0].requests, 1);
  assert.equal(report.sameTermStart, true);
  assert.equal(report.current.completeTerm, true);
  assert.equal(report.candidate.completeTerm, false);
  assert.equal(report.cachedWeekSwitch.currentNetworkRequests, 0);
  assert.equal(report.equivalence.startsWith("unverified"), true);
});

test("request metrics count full response bytes and use fixed labels without leaking source values", async () => {
  const ctx = syntheticContext();
  let time = 0;
  const run = await measureScheduleRun(
    {
      ...ctx,
      fetch: async (...args) => {
        time += 7;
        const response = await ctx.fetch(...args);
        response.headers.set("Set-Cookie", "PRIVATE_COOKIE=private-value");
        return response;
      },
    },
    "current",
    { term: "2026-2027-1", week: 1 },
    () => time,
  );
  assert.equal(run.summary.ok, true);
  assert.equal(run.summary.ms, 28);
  assert.equal(run.summary.requests, 4);
  assert.deepEqual(
    run.summary.requestRows.map((row) => row.endpoint),
    ["ehall.openApp", "ehall.termStart", "ehall.baseSchedule", "ehall.academicChanges"],
  );
  assert.ok(run.summary.requestRows.every((row) => row.ms === 7 && row.status === 200 && row.bytes > 0));
  assert.equal(
    run.summary.bytes,
    run.summary.requestRows.reduce((sum, row) => sum + row.bytes, 0),
  );
  const text = JSON.stringify(run.summary);
  for (const secret of ["Synthetic course", "PRIVATE_COOKIE", "private-value", "studentId", "https://"]) {
    assert.equal(text.includes(secret), false);
  }
  assert.equal(
    endpointLabel("https://kb.chaoxing.com/curriculum/getMyLessons?token=PRIVATE"),
    "xyt.weekSchedule",
  );
  assert.equal(endpointLabel("https://unknown.example/PRIVATE?token=PRIVATE"), "other");
  assert.equal(
    endpointLabel("https://ehall.xidian.edu.cn/jwapp/sys/wdkb/*default/index.do?PRIVATE"),
    "ehall.scheduleLanding",
  );
  assert.equal(endpointLabel("https://ehall.xidian.edu.cn/jwapp/sys/wdkb/PRIVATE/index.do"), "ehall.other");
});

test("field coverage counts presence separately from non-empty values without printing records", () => {
  const coverage = fieldCoverage("candidate", {
    lessonArray: [
      { name: "PRIVATE_NAME", location: "", teacherName: null, courseNo: "PRIVATE_COURSE", dayOfWeek: 1 },
      { name: "PRIVATE_OTHER", location: "PRIVATE_ROOM", weeks: [] },
    ],
  });
  assert.equal(coverage.rows, 2);
  assert.equal(coverage.fields.teacher.present, 1);
  assert.equal(coverage.fields.teacher.nonEmpty, 0);
  assert.equal(coverage.fields.room.present, 2);
  assert.equal(coverage.fields.room.nonEmpty, 1);
  assert.equal(coverage.fields.weeks.nonEmpty, 0);
  assert.equal(coverage.stage, "raw-candidate-response");
  assert.equal(JSON.stringify(coverage).includes("PRIVATE"), false);
});

test("failed requests retain sanitized metrics and device channels fail independently", async () => {
  const ctx = syntheticContext();
  const logs = [];
  const result = await deviceCapabilities["generic.section"]({
    ...ctx,
    log: (_, message) => logs.push(message),
    fetch: async (url, init) => {
      if (url.includes("ehall.xidian.edu.cn")) throw new Error("PRIVATE_TOKEN and PRIVATE_STUDENT");
      return ctx.fetch(url, init);
    },
  });
  assert.equal(result.fields.find((row) => row.label === "ehall result").value, "probe_failed");
  assert.equal(result.fields.find((row) => row.label === "xyt result").value, "ok");
  assert.equal(result.table.rows[0][3], 200);
  assert.equal(result.table.rows[1][3], null);
  assert.equal(result.table.rows[1][4], 0);
  assert.equal(logs.length, 3);
  assert.deepEqual(
    JSON.parse(result.fields.find((row) => row.label === "semantic comparison counts").value),
    { computed: 0 },
  );
  assert.equal(JSON.stringify({ logs, result }).includes("PRIVATE"), false);
});

const semanticFixture = () => ({
  current: {
    termStartDate: "2026-09-07",
    week: 10,
    timeZone: "Asia/Shanghai",
    days: [
      {
        dayOfWeek: 1,
        slots: [
          {
            courseName: "PRIVATE_COURSE",
            courseId: "PRIVATE_ID",
            classNo: "PRIVATE_CLASS",
            teacher: "PRIVATE_TEACHER",
            room: "PRIVATE_ROOM",
            start: "1",
            end: "2",
            date: "2026-11-09",
            weeks: [10],
            changeType: "none",
          },
        ],
      },
    ],
  },
  candidate: {
    curriculum: { firstWeekDate: Date.parse("2026-09-07T00:00:00+08:00") },
    lessonArray: [
      {
        name: "PRIVATE_COURSE",
        courseNo: "PRIVATE_ID",
        classNo: "PRIVATE_CLASS",
        teacherName: "PRIVATE_TEACHER",
        location: "PRIVATE_ROOM",
        dayOfWeek: 1,
        beginNumber: 1,
        length: 2,
        wholeDay: "2026-11-09",
        weeks: "10",
      },
    ],
  },
});

test("semantic comparison joins in memory and emits numeric counts only", () => {
  const { current, candidate } = semanticFixture();
  candidate.lessonArray[0].weeks = "1-17";
  const report = compareScheduleSemantics(current, candidate, 10);
  assert.equal(report.calendar.comparableWindow, 1);
  assert.equal(report.currentQuality.inRequestedWindow, 1);
  assert.equal(report.candidateQuality.dateMatchesExpectedDay, 1);
  assert.equal(report.candidateQuality.includesRequestedWeek, 1);
  assert.equal(report.matched.exactSlot, 1);
  assert.equal(report.fields.date.equal, 1);
  assert.equal(report.periodCoverage.shared, 2);
  const assertNumeric = (value) => {
    if (typeof value === "object") Object.values(value).forEach(assertNumeric);
    else assert.equal(typeof value, "number");
  };
  assertNumeric(report);
  assert.equal(JSON.stringify(report).includes("PRIVATE"), false);
});

test("semantic comparison separates missing active courses, field drift and moved courses", () => {
  const { current, candidate } = semanticFixture();
  current.days[0].slots.push({
    ...current.days[0].slots[0],
    courseName: "PRIVATE_EXTRA",
    courseId: "PRIVATE_EXTRA_ID",
    changeType: "makeup",
    start: "3",
    end: "4",
  });
  candidate.lessonArray[0] = {
    ...candidate.lessonArray[0],
    dayOfWeek: 2,
    beginNumber: 3,
    wholeDay: "2026-11-10",
    location: "PRIVATE_CHANGED_ROOM",
  };
  const report = compareScheduleSemantics(current, candidate, 10);
  assert.equal(report.matched.courseOnly, 1);
  assert.equal(report.unmatched.current, 1);
  assert.equal(report.unmatched.currentCourseAbsent, 1);
  assert.equal(report.currentOnlyStatus.modified, 1);
  assert.equal(report.currentOnlyStatus.makeup, 1);
  assert.equal(report.currentStatus.none, 1);
  assert.equal(report.currentStatus.canceled, 0);
  for (const field of ["day", "start", "end", "date", "room"])
    assert.equal(report.fields[field].different, 1);
});

test("calendar mismatch prevents misleading pairing and malformed dates stay unknown", () => {
  const { current, candidate } = semanticFixture();
  candidate.curriculum.firstWeekDate += 7 * 86400000;
  candidate.lessonArray[0].wholeDay = "2026-02-30";
  const report = compareScheduleSemantics(current, candidate, 10);
  assert.equal(report.calendar.comparableWindow, 0);
  assert.equal(report.matched.exactSlot, 0);
  assert.equal(report.candidateQuality.validDates, 0);
  assert.equal(report.unmatched.current, 1);
  assert.equal(report.unmatched.candidate, 1);
});

test("ambiguous duplicate rows are not forced together and period sets expose slot splitting", () => {
  const { current, candidate } = semanticFixture();
  candidate.lessonArray.push({ ...candidate.lessonArray[0] });
  let report = compareScheduleSemantics(current, candidate, 10);
  assert.equal(report.matched.exactSlot, 0);
  assert.equal(report.unmatched.currentWithPotentialPeer, 1);
  assert.equal(report.unmatched.candidateWithPotentialPeer, 2);
  current.days[0].slots[0].end = "4";
  candidate.lessonArray[1].beginNumber = 3;
  report = compareScheduleSemantics(current, candidate, 10);
  assert.equal(report.periodCoverage.shared, 4);
  assert.equal(report.periodCoverage.currentOnly, 0);
  assert.equal(report.periodCoverage.candidateOnly, 0);
});

test("raw academic change counts retain cancellations removed by normalized schedule", () => {
  const summary = emptyAcademicChanges();
  countAcademicChanges(
    summary,
    {
      datas: {
        xsdkkc: {
          rows: [
            { TKLXDM: "02", SKZC: "9-11", KCM: "PRIVATE_CANCELED" },
            { TKLXDM: "02", SKZC: "9", KCM: "PRIVATE_OTHER" },
            { TKLXDM: "01", SKZC: "0000000001", XSKZC: "00000000001" },
            { TKLXDM: "01", SKZC: "000000001", XSKZC: "0000000001" },
          ],
        },
      },
    },
    10,
  );
  assert.deepEqual(summary, {
    rows: 4,
    canceled: 2,
    rescheduled: 2,
    other: 0,
    canceledRequestedWeek: 1,
    rescheduledFromRequestedWeek: 1,
    rescheduledToRequestedWeek: 1,
    unknownWeekEncoding: 0,
    unreadableResponses: 0,
  });
  assert.equal(JSON.stringify(summary).includes("PRIVATE"), false);
});

test("device defaults to xyt first and permits explicit alternating order", async () => {
  const ctx = { ...syntheticContext(), log: () => {} };
  const first = await deviceCapabilities["generic.section"](ctx);
  const second = await deviceCapabilities["generic.section"](ctx, { order: "ehall-first" });
  assert.equal(first.table.rows[0][0], "xyt");
  assert.equal(second.table.rows[0][0], "ehall");
  await assert.rejects(
    deviceCapabilities["generic.section"](ctx, { order: "PRIVATE_INVALID" }),
    /input_invalid_request/,
  );
});

test("measured source cancellations remain counted when the production module removes the slot", async () => {
  const ctx = syntheticContext();
  const run = await measureScheduleRun(
    {
      ...ctx,
      fetch: async (url, init) => {
        if (!url.includes("/xsdkkc.do")) return ctx.fetch(url, init);
        const response = new Response(
          JSON.stringify({
            code: "0",
            datas: {
              xsdkkc: {
                rows: [
                  {
                    TKLXDM: "02",
                    KCH: "course",
                    KXH: "01",
                    KCM: "PRIVATE_CANCEL",
                    SKZC: "1",
                    KSJC: "1",
                    JSJC: "2",
                    SKXQ: "1",
                  },
                ],
                totalSize: 1,
                extParams: { code: 1 },
              },
            },
          }),
        );
        Object.defineProperty(response, "url", { value: url });
        return response;
      },
    },
    "current",
    { term: "2026-2027-1", week: 1 },
  );
  assert.equal(run.summary.ok, true);
  assert.equal(run.summary.fieldCoverage.rows, 0);
  assert.equal(run.summary.academicChanges.canceled, 1);
  assert.equal(run.summary.academicChanges.canceledRequestedWeek, 1);
  assert.equal(JSON.stringify(run.summary).includes("PRIVATE"), false);
});

test("candidate must return successful JSON for the requested year/semester", async () => {
  const ctx = syntheticContext();
  await assert.rejects(
    chaoxingWeek(ctx, { year: "2025", semester: "1", week: 1 }),
    /candidate_response_invalid/,
  );
  await assert.rejects(
    chaoxingWeek(
      { ...ctx, fetch: async () => new Response("<html>login</html>") },
      { year: "2026", semester: "1", week: 1 },
    ),
  );
  await assert.rejects(compareSchedule(ctx, { samples: 6 }), /probe_input_invalid/);
});
