import assert from "node:assert/strict";
import test from "node:test";
import { validatorFor } from "../../test-support.mjs";
import { mapTerms, mapScheduleWeek, mapGraduateSchedule } from "../src/academic.js";
import undergraduate from "../src/undergraduate.js";
import postgraduate from "../src/postgraduate.js";

const semester = { id: 21, name: "2024-2025学年1学期", startDate: "2024-09-01", endDate: "2025-01-11" };
const term = mapTerms([semester], "21").items[0];
const lesson = {
  courseName: "示例课",
  lessonCode: "TEST-01",
  weekday: 1,
  weekIndexes: [3, 1, 3],
  startUnit: 2,
  endUnit: 4,
  teachers: ["教师甲", "教师乙"],
  room: "示例楼",
};
const table = activities => ({ studentTableVms: [{ activities }] });
const badSource = { code: "source_response_invalid" };
const badInput = { code: "input_invalid_request" };

function valid(capability, result) {
  const validate = validatorFor(capability);
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  return result;
}

test("fudan: only HTTPS-backed capabilities are advertised", () => {
  assert.deepEqual(Object.keys(undergraduate.capabilities).sort(), [
    "calendar.academic", "exam.list", "grades.list", "notice.detail", "notice.list", "schedule.week", "term.list",
  ]);
  assert.deepEqual(Object.keys(postgraduate.capabilities).sort(), ["grades.list", "notice.detail", "notice.list"]);
  for (const adapter of [undergraduate, postgraduate]) {
    assert.ok(adapter.origins.every(origin => origin.startsWith("https://") && !origin.includes("*")));
    assert.deepEqual(adapter.permissions, { browser: true });
  }
});

test("fudan: offline graduate week masks start at week one and keep Sunday in that week", () => {
  const lesson = { KCMC: "示例课", JASMC: "A", JSXM: "教师甲", XQ: 7, KSJCDM: 2, ZCBH: "101" };
  const data = { results: [lesson] };
  const first = valid("schedule.week", mapGraduateSchedule(data, "demo", 1));
  assert.equal(first.days[0].dayOfWeek, 7);
  assert.deepEqual(first.days[0].slots[0].weeks, [1, 3]);
  assert.deepEqual(mapGraduateSchedule(data, "demo", 2).days, []);
  assert.throws(() => mapGraduateSchedule({ results: [{ ...lesson, ZCBH: "1?" }] }, "demo", 1), badSource);
});

test("fudan: map the supplied term selection and dates without guessing missing information", () => {
  const terms = [{ id: 20, name: "短学期" }, semester];
  const mapped = valid("term.list", mapTerms(terms, "21"));
  assert.equal(mapped.currentTerm, "21");
  assert.deepEqual(mapped.items, [
    { id: "20", name: "短学期" },
    { ...semester, id: "21", academicYear: "2024-2025" },
  ]);
  assert.equal(Object.hasOwn(mapTerms(terms), "currentTerm"), false);
  assert.equal(mapTerms(terms, 20).currentTerm, "20");
});

test("fudan: malformed semester data, invalid dates and unknown default fail explicitly", () => {
  for (const source of [
    null, [], [null], [semester, semester], [{ ...semester, name: " " }],
    [{ ...semester, startDate: "2024-02-30" }], [{ ...semester, endDate: "2024-08-31" }],
  ]) {
    assert.throws(() => mapTerms(source), badSource);
  }
  assert.throws(() => mapTerms([semester], "22"), badSource);
});

test("fudan: Monday-based week preserves periods and maps Sunday into the preceding week", () => {
  const source = table([
    { ...lesson, weekday: 7, weekIndexes: [1, 2, 4], startUnit: 1, endUnit: 1 },
    { ...lesson, startUnit: 10, endUnit: 11, room: null, teachers: [] },
    lesson,
    { ...lesson, weekday: 7, weekIndexes: [1] },
  ]);
  const week = valid("schedule.week", mapScheduleWeek(source, term, 1));
  assert.equal(week.termStartDate, "2024-09-01");
  assert.equal(week.teachingWeekStart, "2024-09-02");
  assert.equal(week.teachingWeekEnd, "2024-09-08");
  assert.deepEqual(week.days.map(d => d.dayOfWeek), [1, 7]);
  assert.deepEqual(week.days[0].slots[0], {
    start: "2", end: "4", courseName: "示例课", courseId: "TEST-01",
    weeks: [1, 3], teacher: "教师甲、教师乙", room: "示例楼", date: "2024-09-02",
  });
  assert.equal(week.days[0].slots[1].start, "10");
  assert.equal(Object.hasOwn(week.days[0].slots[1], "room"), false);
  assert.equal(Object.hasOwn(week.days[0].slots[1], "teacher"), false);
  assert.equal(week.days[1].slots.length, 1);
  assert.deepEqual(week.days[1].slots[0].weeks, [1, 3]);
  assert.equal(week.days[1].slots[0].date, "2024-09-08");
  assert.deepEqual(valid("schedule.week", mapScheduleWeek(source, term, 2)).days, []);
  assert.equal(mapScheduleWeek(source, term, 3).days[1].slots[0].date, "2024-09-22");
});

test("fudan: no invented dates for ambiguous origins, explicitly empty activities are a valid empty week", () => {
  for (const startDate of [undefined, "2024-09-03"]) {
    const week = valid("schedule.week", mapScheduleWeek(table([lesson]), { ...term, startDate }, 1));
    assert.equal(Object.hasOwn(week, "teachingWeekStart"), false);
    assert.equal(Object.hasOwn(week.days[0].slots[0], "date"), false);
  }
  assert.deepEqual(valid("schedule.week", mapScheduleWeek(table([]), term, 1)).days, []);
});

test("fudan: invalid week requests, missing table data and bad periods cannot look like empty weeks", () => {
  for (const week of [0, 1.5, 101, "1", 30]) {
    assert.throws(() => mapScheduleWeek(table([]), term, week), badInput);
  }
  for (const payload of [null, {}, { studentTableVms: [] }, table(null), table([null])]) {
    assert.throws(() => mapScheduleWeek(payload, term, 1), badSource);
  }
  for (const patch of [
    { weekday: 0 }, { weekday: 8 }, { startUnit: 0 }, { endUnit: 1 }, { courseName: "" },
    { weekIndexes: null }, { weekIndexes: [0] }, { weekIndexes: ["1"] }, { teachers: "unknown" },
  ]) {
    assert.throws(() => mapScheduleWeek(table([{ ...lesson, ...patch }]), term, 1), badSource);
  }
});
