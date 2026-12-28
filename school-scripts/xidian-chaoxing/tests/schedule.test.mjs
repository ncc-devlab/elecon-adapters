import { md5Hex as md5 } from "elecon:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveContractPath } from "@elecon/cli";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { scheduleWeek } from "../src/schedule.js";

const NOW = Date.parse("2026-11-10T02:00:00Z");
const fixture = () => ({
  result: 1,
  data: {
    curriculum: {
      puid: "123456",
      schoolYear: "2026",
      semester: 1,
      currentWeek: 10,
      maxWeek: 23,
      firstWeekDate: Date.parse("2026-09-07T00:00:00+08:00"),
      lessonTimeConfigArray: ["08:30-09:15", "09:20-10:05", "10:25-11:10", "11:15-12:00"],
    },
    lessonArray: [
      {
        role: 4,
        name: "Synthetic course",
        courseNo: "COURSE-A",
        courseId: "9911",
        classId: "8811",
        classNo: "SOURCE-CLASS-A",
        teacherName: "Synthetic teacher A; Synthetic teacher B",
        location: "Synthetic building A",
        dayOfWeek: 1,
        beginNumber: 1,
        length: 2,
        wholeDay: "2026-11-09",
        weeks: "1-16",
      },
    ],
  },
});
function harness(value = fixture(), { accountId = "123456", status = 200, now = NOW } = {}) {
  const calls = [],
    logs = [];
  const records = new Map(
    accountId
      ? [
          [
            "chaoxing",
            JSON.stringify({
              version: 1,
              serviceId: "chaoxing",
              accountId,
              cookies: [
                {
                  name: "SYNTHETIC_SESSION",
                  value: "SYNTHETIC_SECRET",
                  domain: "chaoxing.com",
                  path: "/",
                  isSecure: true,
                },
              ],
            }),
          ],
        ]
      : [],
  );
  const ctx = {
    now: () => now,
    log: (...args) => logs.push(args),
    credentials: {
      get: async (key, opts) => {
        assert.equal(opts.namespace, "xidian.services");
        return records.has(key) ? { value: records.get(key) } : null;
      },
      set: async (key, data) => records.set(key, data),
    },
    fetch: async (url, init) => {
      calls.push([url, init]);
      return {
        status,
        ok: status === 200,
        headers: { get: () => null, getSetCookie: () => [] },
        text: async () => (typeof value === "string" ? value : JSON.stringify(value)),
      };
    },
  };
  return { ctx, calls, logs };
}
const ajv = new Ajv2020({ strict: true });
addFormats(ajv);
const validate = ajv.compile(
  JSON.parse(readFileSync(resolveContractPath("schema", "schedule.week.schema.json"), "utf8")),
);

test("default current week uses response calendar and one HTTPS request with account proof", async () => {
  const { ctx, calls, logs } = harness();
  const result = await scheduleWeek(ctx);
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  assert.equal(result.term, "xyt:2026:1");
  assert.equal(result.week, 10);
  assert.equal(result.timeZone, "Asia/Shanghai");
  assert.equal(result.termStartDate, "2026-09-07");
  assert.equal(result.teachingWeekStart, "2026-11-09");
  assert.equal(result.teachingWeekEnd, "2026-11-15");
  assert.equal(result.termWeeks, undefined);
  assert.equal(result.weekPreviews, undefined);
  assert.equal(result.updatedAt, undefined);
  const slot = result.days[0].slots[0];
  assert.equal(slot.courseId, "COURSE-A");
  assert.equal(slot.classNo, "SOURCE-CLASS-A");
  assert.equal(slot.teacher, "Synthetic teacher A; Synthetic teacher B");
  assert.equal(slot.timeStart, "08:30");
  assert.equal(slot.timeEnd, "10:05");
  assert.equal(slot.changeType, undefined);
  assert.equal(slot.room, undefined);
  assert.equal(slot.location, "Synthetic building A");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "https://kb.chaoxing.com/curriculum/getMyLessons?role=4");
  assert.equal(calls[0][1].headers.Cookie, "SYNTHETIC_SESSION=SYNTHETIC_SECRET");
  assert.equal(calls[0][1].redirect, "manual");
  assert.deepEqual(logs, []);
});

test("source-local term and selected week are forwarded without semester season inference", async () => {
  const value = fixture();
  value.data.curriculum.semester = 3;
  // Source calendar metadata stays on the current week while rows follow week.
  value.data.curriculum.currentWeek = 10;
  value.data.lessonArray[0].wholeDay = "2026-11-16";
  const { ctx, calls } = harness(value);
  const result = await scheduleWeek(ctx, { term: "xyt:2026:3", week: 11 });
  assert.equal(result.term, "xyt:2026:3");
  assert.equal(result.week, 11);
  assert.equal(result.teachingWeekStart, "2026-11-16");
  assert.match(calls[0][0], /schoolYear=2026&semester=3&week=11$/);
  for (const params of [
    { term: "2026-2027-1", week: 10 },
    { term: "xyt:2026:1" },
    { week: 0 },
    { week: 1.5 },
    { week: "10" },
    { year: 2026 },
    { term: "xyt:2026:4", week: 10 },
  ]) {
    const clean = harness();
    await assert.rejects(scheduleWeek(clean.ctx, params), { code: "input_invalid_request" });
    assert.equal(clean.calls.length, 0);
  }
});

test("documented trailing empty period keeps exact evening times and display fields", async () => {
  const value = fixture();
  value.data.curriculum.lessonTimeConfigArray = [
    "08:30-09:15",
    "09:20-10:05",
    "10:25-11:10",
    "11:15-12:00",
    "14:00-14:45",
    "14:50-15:35",
    "15:55-16:40",
    "16:45-17:30",
    "19:00-19:45",
    "19:50-20:35",
    "20:40-21:25",
    "",
  ];
  Object.assign(value.data.lessonArray[0], {
    beginNumber: 9,
    length: 2,
    teacherName: "  Synthetic teacher A\n Synthetic teacher B  ",
    location: "  Synthetic building\troom 101  ",
    className: " Synthetic teaching class ",
    meetCode: "SYNTHETIC_MEETING_CODE",
    onlineLocation: "Online class (SYNTHETIC_MEETING_CODE)",
  });
  const { ctx, calls } = harness(value);
  const result = await scheduleWeek(ctx);
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  assert.equal(calls.length, 1);
  assert.equal(result.timeSegments.length, 11);
  const slot = result.days[0].slots[0];
  assert.equal(slot.timeStart, "19:00");
  assert.equal(slot.timeEnd, "20:35");
  assert.equal(slot.teacher, "Synthetic teacher A Synthetic teacher B");
  assert.equal(slot.location, "Synthetic building room 101");
  assert.equal(slot.group, "Synthetic teaching class");
  assert.equal(slot.courseId, "COURSE-A");
  assert.equal(slot.room, undefined);
  assert.equal(slot.onlineUrl, undefined);
  assert.equal(JSON.stringify(result).includes("SYNTHETIC_MEETING_CODE"), false);
});

test("interior empty period never shifts later section numbers", async () => {
  const value = fixture();
  value.data.curriculum.lessonTimeConfigArray = ["08:30-09:15", "", "10:25-11:10", ""];
  const result = await scheduleWeek(harness(value).ctx);
  assert.equal(result.days[0].slots.length, 1);
  assert.equal(result.days[0].slots[0].timeStart, undefined);
  assert.equal(result.timeSegments, undefined);
});

test("unverified campus, weekly and morning variants keep courses without default clocks", async () => {
  for (const config of [
    { campusLessonTimeConfigArray: [{ campusId: "SYNTHETIC_CAMPUS" }] },
    { weeksLessonTimeConfigArray: [{ weeks: "10" }] },
    { campusLessonTimeConfigArray: {} },
    { opType: 2 },
    { opType: 3 },
    { earlyMorningSection: 1 },
  ]) {
    const value = fixture();
    Object.assign(value.data.curriculum, config);
    const result = await scheduleWeek(harness(value).ctx);
    assert.equal(result.timeSegments, undefined);
    assert.equal(result.days[0].slots.length, 1);
    assert.equal(result.days[0].slots[0].start, "1");
    assert.equal(result.days[0].slots[0].timeEnd, undefined);
    assert.equal(result.days[0].slots[0].teacher, "Synthetic teacher A; Synthetic teacher B");
  }
  const value = fixture();
  Object.assign(value.data.curriculum, {
    campusLessonTimeConfigArray: [],
    weeksLessonTimeConfigArray: [],
    earlyMorningSection: 0,
  });
  assert.equal((await scheduleWeek(harness(value).ctx)).days[0].slots[0].timeEnd, "10:05");
});

test("verified weekly and campus configurations produce requested-week wall-clock intervals", async () => {
  const value = fixture();
  value.data.curriculum.weeksLessonTimeConfigArray = [
    { weeks: "1,2,10", timeConfig: ["09:00-09:45", "09:55-10:40", ""] },
    { weeks: "11,12", timeConfig: ["10:00-10:45", "10:55-11:40"] },
  ];
  let result = await scheduleWeek(harness(value).ctx);
  assert.equal(result.days[0].slots[0].timeStart, "09:00");
  assert.equal(result.days[0].slots[0].timeEnd, "10:40");
  value.data.lessonArray[0].wholeDay = "2026-11-16";
  result = await scheduleWeek(harness(value).ctx, { term: "xyt:2026:1", week: 11 });
  assert.equal(result.days[0].slots[0].timeStart, "10:00");
  assert.equal(result.days[0].slots[0].timeEnd, "11:40");
  delete value.data.curriculum.weeksLessonTimeConfigArray;
  value.data.lessonArray[0].wholeDay = "2026-11-09";
  value.data.curriculum.campusLessonTimeConfigArray = [
    { name: "Synthetic A", timeConfig: ["07:00-07:45", "07:55-08:40"] },
    { name: "Synthetic B", timeConfig: ["11:00-11:45", "11:55-12:40", ""] },
  ];
  value.data.curriculum.extend = JSON.stringify({ currentCampusId: md5("Synthetic B") });
  result = await scheduleWeek(harness(value).ctx);
  assert.equal(result.days[0].slots[0].timeStart, "11:00");
  assert.equal(result.days[0].slots[0].timeEnd, "12:40");
  delete value.data.curriculum.extend;
  assert.equal(
    (await scheduleWeek(harness(value).ctx)).days[0].slots[0].timeStart,
    undefined,
    "ambiguous campus must not select the first by guess",
  );
});

test("partial or contradictory rows fail the entire snapshot instead of silently losing courses", async () => {
  const mutations = [
    (v) => (v.data.lessonArray[0].wholeDay = "2026-11-10"),
    (v) => (v.data.lessonArray[0].dayOfWeek = 8),
    (v) => (v.data.lessonArray[0].beginNumber = 0),
    (v) => (v.data.lessonArray[0].length = 25),
    (v) => (v.data.lessonArray[0].weeks = "11"),
    (v) => (v.data.lessonArray[0].weeks = "unknown"),
    (v) => (v.data.lessonArray[0].name = ""),
    (v) => (v.data.lessonArray[0].role = 1),
    (v) => v.data.lessonArray.push(null),
    (v) => (v.data.curriculum.firstWeekDate += 3600000),
    (v) => (v.data.curriculum.firstWeekDate += 86400000),
    (v) => (v.data.curriculum.currentWeek = 9),
    (v) => (v.data.curriculum.maxWeek = 9),
  ];
  for (const mutate of mutations) {
    const value = fixture();
    mutate(value);
    await assert.rejects(scheduleWeek(harness(value).ctx), { code: "source_response_invalid" });
  }
  const empty = fixture();
  empty.data.lessonArray = [];
  assert.equal((await scheduleWeek(harness(empty).ctx)).days.flatMap((d) => d.slots).length, 0);
  assert.equal((await scheduleWeek(harness(empty).ctx, { term: "xyt:2026:1", week: 11 })).week, 11);
  empty.data.curriculum.semester = 2;
  await assert.rejects(scheduleWeek(harness(empty).ctx, { term: "xyt:2026:1", week: 10 }), {
    code: "source_response_invalid",
  });
});

test("missing detail stays unknown and contiguous source rows are preserved", async () => {
  const value = fixture(),
    row = value.data.lessonArray[0];
  for (const key of ["courseNo", "classNo", "teacherName", "location", "weeks", "wholeDay"]) delete row[key];
  value.data.lessonArray.push({ ...row, beginNumber: 3, length: 2 });
  await assert.rejects(scheduleWeek(harness(value).ctx, { term: "xyt:2026:1", week: 10 }), {
    code: "source_response_invalid",
  });
  for (const config of [undefined, ["08:30-09:15", "09:00-09:45"], ["unknown"]]) {
    value.data.curriculum.lessonTimeConfigArray = config;
    const result = await scheduleWeek(harness(value).ctx),
      slots = result.days[0].slots;
    assert.equal(slots.length, 2);
    assert.equal(slots[0].date, "2026-11-09");
    assert.equal(slots[1].start, "3");
    for (const key of [
      "courseId",
      "classNo",
      "teacher",
      "room",
      "weeks",
      "timeStart",
      "timeEnd",
      "changeType",
    ])
      assert.equal(slots[0][key], undefined);
    assert.equal(result.timeSegments, undefined);
  }
});

test("absent/mismatched identity and transport failure never become empty schedules", async () => {
  const absent = harness(undefined, { accountId: null });
  await assert.rejects(scheduleWeek(absent.ctx), { code: "authentication_required" });
  assert.equal(absent.calls.length, 0);
  await assert.rejects(scheduleWeek(harness(undefined, { accountId: "7777" }).ctx), {
    code: "authentication_required",
  });
  const unknown = fixture();
  delete unknown.data.curriculum.puid;
  await assert.rejects(scheduleWeek(harness(unknown).ctx), { code: "source_response_invalid" });
  for (const value of [{ result: 0, data: null }, "<html>SYNTHETIC_PRIVATE_LOGIN</html>"]) {
    await assert.rejects(
      scheduleWeek(harness(value).ctx),
      (error) => error.message === "source_response_invalid",
    );
  }
  await assert.rejects(scheduleWeek(harness(undefined, { status: 401 }).ctx), {
    code: "authentication_required",
  });
  await assert.rejects(scheduleWeek(harness(undefined, { status: 500 }).ctx), {
    code: "source_response_invalid",
  });
  await assert.rejects(scheduleWeek(harness(undefined, { now: NOW + 7 * 86400000 }).ctx), {
    code: "source_response_invalid",
  });
});

test("queryable weeks use source maxWeek without inventing counts or an absent range", async () => {
  const first = await scheduleWeek(harness().ctx);
  assert.deepEqual(
    first.queryableWeeks,
    Array.from({ length: 23 }, (_, i) => i + 1),
  );
  const short = fixture();
  short.data.curriculum.maxWeek = 10;
  assert.deepEqual(
    (await scheduleWeek(harness(short).ctx)).queryableWeeks,
    Array.from({ length: 10 }, (_, i) => i + 1),
  );
  delete short.data.curriculum.maxWeek;
  assert.equal((await scheduleWeek(harness(short).ctx)).queryableWeeks, undefined);
});
