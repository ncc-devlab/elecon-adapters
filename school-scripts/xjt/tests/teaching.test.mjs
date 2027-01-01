import assert from "node:assert/strict";
import test from "node:test";
import { createAdapterHarness } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import undergraduate from "../src/undergraduate.js";
import postgraduate from "../src/postgraduate.js";

const TERM = "2026-2027-1";
const SPRING = "2026-2027-2";
const NOW = Date.parse("2026-09-13T16:00:00Z");
const BASE = "https://jwxt.xjtu.edu.cn/jwapp/sys/";
const PG = "https://gmis.xjtu.edu.cn/pyxx/pygl/";
const CURRENT = BASE + "wdkb/modules/jshkcb/dqxnxq.do";
const START = BASE + "wdkb/modules/jshkcb/cxjcs.do";
const SCHEDULE = BASE + "wdkb/modules/xskcb/xskcb.do";
const EXAMS = BASE + "studentWdksapApp/modules/wdksap/wdksap.do";
const GRADES = BASE + "cjcx/modules/cjcx/xscjcx.do";
const CATALOG = BASE + "kcbcx/*default/index.do";
const HISTORY = BASE + "kcbcx/modules/bjkcb/xnxqcx.do";

function harness(adapter, domain) {
  const cookies = [{ name: "demo", value: "test", domain, path: "/", hostOnly: true, isSecure: true, isHttpOnly: true }];
  return createAdapterHarness(adapter, {
    validatorFor: (name) => name === "params.calendar.academic" ? undefined : validatorFor(name),
    defaults: { now: NOW, credentials: { "xjtu.auth/academic": { cookies } } },
  });
}

function data(name, rows) {
  return { json: { datas: { [name]: { rows } } } };
}

const ug = harness(undergraduate, "jwxt.xjtu.edu.cn");
const pg = harness(postgraduate, "gmis.xjtu.edu.cn");
const current = data("dqxnxq", [{ DM: TERM }]);
const dates = data("cxjcs", [{ XQKSRQ: "2026-09-07 00:00:00" }]);
const lesson = {
  KCM: "合成课程", SKJS: "示例讲师", JASMC: "测试楼",
  SKXQ: "1", KSJC: "5", JSJC: "6", SKZC: "0101", XNXQDM: TERM,
};

test("xjt: undergraduate queries term history and computes week boundaries in campus time", async () => {
  const history = data("xnxqcx", [{ DM: TERM, MC: "秋季" }, { DM: "2025-2026-2", MC: "春季" }]);
  const routes = { [CURRENT]: current, [START]: dates, [CATALOG]: { body: "<main></main>" }, [HISTORY]: history };
  const { result, ctx } = await ug.invoke("term.list", { includePast: true }, { routes });
  assert.deepEqual(result.items.map((item) => item.id), [TERM, "2025-2026-2"]);
  assert.equal(result.currentTerm, TERM);
  assert.equal(new URLSearchParams(ctx.fetchCalls.at(-1).init.body).get("*order"), "-DM");
  const only = await ug.invoke("term.list", { includePast: false }, { routes });
  assert.deepEqual(only.result.items.map((item) => item.id), [TERM]);
  const calendar = await ug.invoke("calendar.academic", {}, { routes });
  assert.deepEqual(calendar.result, { term: TERM, startDate: "2026-09-07", currentWeek: 2 });
  const form = new URLSearchParams(calendar.ctx.fetchCalls.at(-1).init.body);
  assert.deepEqual(Object.fromEntries(form), { XN: "2026-2027", XQ: "1" });
});

test("xjt: undergraduate schedule uses week masks, seasonal periods and an explicit empty week", async () => {
  const routes = { [CURRENT]: current, [START]: dates, [SCHEDULE]: data("xskcb", [lesson]) };
  const { result, ctx } = await ug.invoke("schedule.week", {}, { routes });
  assert.equal(result.week, 2);
  assert.equal(result.days.length, 7);
  assert.deepEqual(result.days[0].slots, [{
    courseName: "合成课程", start: "5", end: "6", weeks: [2, 4], location: "测试楼", teacher: "示例讲师",
    date: "2026-09-14", timeStart: "14:30", timeEnd: "16:20",
  }]);
  assert.equal(result.teachingWeekEnd, "2026-09-20");
  assert.equal(result.timeSegments.length, 11);
  assert.ok(ctx.fetchCalls.every(({ init }) => init.method === "POST" && init.redirect === "manual"));
  assert.equal(new URLSearchParams(ctx.fetchCalls.at(-1).init.body).get("XNXQDM"), TERM);
  const empty = await ug.invoke("schedule.week", { term: TERM, week: 1 }, { routes });
  assert.equal(empty.ctx.fetchCalls.length, 2);
  assert.ok(empty.result.days.every((day) => day.slots.length === 0));
  const winter = await ug.invoke("schedule.week", { term: TERM, week: 6 }, { routes });
  assert.equal(winter.result.timeSegments[4].timeStart, "14:00");
});

test("xjt: exam.list and grades.list send read-only term filters, preserving zero and unpublished grades", async () => {
  const routes = {
    [CURRENT]: current,
    [EXAMS]: data("wdksap", [{ KCM: "甲", KSSJMS: "2027-01-09 09:00-10:30", JASMC: "测试楼", ZWH: "003" }]),
    [GRADES]: data("xscjcx", [
      { KCM: "甲", XF: "2.5", ZCJ: 0, XFJD: "0", KCXZDM_DISPLAY: "必修" },
      { KCM: "乙", XF: 3, ZCJ: null, XFJD: "0", KCXZDM_DISPLAY: "选修" },
      { KCM: "丙", XF: 1, ZCJ: "通过" },
      { KCM: "丁", XF: 1, ZCJ: "优秀" },
    ]),
  };
  const exams = await ug.invoke("exam.list", {}, { routes });
  const examForm = new URLSearchParams(exams.ctx.fetchCalls.at(-1).init.body);
  assert.deepEqual(Object.fromEntries(examForm), { XNXQDM: TERM, "*order": "-KSRQ,-KSSJMS" });
  assert.equal(exams.result.items[0].seat, "003");
  const { result, ctx } = await ug.invoke("grades.list", { term: TERM }, { routes });
  const form = new URLSearchParams(ctx.fetchCalls[0].init.body);
  const [valid, [term]] = JSON.parse(form.get("querySetting"));
  assert.equal(valid.name, "SFYX");
  assert.equal(valid.value, "1");
  assert.equal(term.name, "XNXQDM");
  assert.equal(term.value, TERM);
  const [zero, missing, pass, letter] = result.items;
  assert.equal(zero.score.value, 0);
  assert.equal(zero.gradePoint, 0);
  assert.equal(zero.category, "required");
  assert.equal(missing.score.status, "notReleased");
  assert.equal(missing.score.value, null);
  assert.equal(missing.gradePoint, undefined);
  assert.equal(pass.score.kind, "passfail");
  assert.equal(letter.score.kind, "letter");
  assert.notEqual(zero.courseId, missing.courseId);
});

test("xjt: malformed responses never silently produce an empty semester", async () => {
  for (const [capability, url, response] of [
    ["calendar.academic", START, data("cxjcs", [{ XQKSRQ: "2026-02-30" }])],
    ["schedule.week", SCHEDULE, data("xskcb", [{ ...lesson, SKZC: "1x0" }])],
    ["schedule.week", SCHEDULE, data("xskcb", [{ ...lesson, XNXQDM: SPRING }])],
    ["schedule.week", SCHEDULE, data("xskcb", [{ ...lesson, JSJC: 1 }])],
    ["exam.list", EXAMS, { json: {} }],
    ["grades.list", GRADES, data("xscjcx", [{ KCM: "甲", XF: "", ZCJ: "90" }])],
    ["grades.list", GRADES, data("xscjcx", [{ KCM: "甲", XF: "2" }])],
  ]) {
    await assert.rejects(ug.invoke(capability, {}, { routes: { [CURRENT]: current, [START]: dates, [url]: response } }),
      { code: "source_response_invalid" });
  }
  await assert.rejects(ug.invoke("schedule.week", { term: "../bad" }), { code: "input_invalid_request" });
  await assert.rejects(ug.invoke("grades.list", { term: TERM }, { routes: { [GRADES]: { status: 503 } } }),
    { code: "source_unavailable" });
});

const SELECT = `<select id="drpxq">
  <option value="autumn" selected>2026秋</option><option value="spring">2027春</option>
  <option value="old">2026春</option></select>`;
const TEXT = "课程：合成课程<br>班级：示例班<br>教师：示例讲师<br>教室：测试楼<br>节次：1-2<br>周次：第1-2，4、6周";
const CELL = `td = document.getElementById("td_2_1");td.innerHTML+="<br><br>";td.innerHTML+="${TEXT}";`;
const PAGE = SELECT + `<script>throw Error("must not run");${CELL}${CELL}</script>`;
const storage = { schedule_prefs: { term_start: TERM + " 2026-09-07" } };

test("xjt: graduate term selector, literal course data, deduplication and configured term start", async () => {
  const routes = { [PG + "xskbcx"]: { body: PAGE } };
  const terms = await pg.invoke("term.list", { includePast: true }, { routes });
  assert.equal(terms.result.currentTerm, TERM);
  assert.deepEqual(terms.result.items.map((t) => t.id), [TERM, SPRING, "2025-2026-2"]);
  const { result, ctx } = await pg.invoke("schedule.week", {}, { routes, storage });
  assert.equal(result.week, 2);
  assert.equal(ctx.fetchCalls.length, 1);
  assert.equal(result.days[1].slots.length, 1);
  assert.deepEqual(result.days[1].slots[0].weeks, [1, 2, 4, 6]);
  assert.equal(result.days[1].slots[0].date, "2026-09-15");
});

test("xjt: explicit graduate week requires no setting and validates the selected term", async () => {
  const spring = PAGE.replace(" selected", "").replace('value="spring"', 'value="spring" selected');
  const routes = { [PG + "xskbcx"]: { body: PAGE }, [PG + "xskbcx/index/spring"]: { body: spring } };
  const { result, ctx } = await pg.invoke("schedule.week", { term: SPRING, week: 2 }, { routes });
  assert.equal(ctx.fetchCalls.length, 2);
  assert.equal(result.term, SPRING);
  assert.equal(result.days[1].slots[0].date, undefined);
  assert.equal(result.days[1].slots[0].timeStart, undefined);
  for (const term_start of ["", SPRING + " 2027-02-26", TERM + " 2026-02-30", TERM + " 2027-09-01"]) {
    await assert.rejects(pg.invoke("schedule.week", {}, { routes, storage: { schedule_prefs: { term_start } } }),
      { code: "configuration_required", settingId: "term_start" });
  }
  for (const body of [PAGE.replace("autumn", "../invalid"), SELECT, PAGE.replaceAll(TEXT, "改版")]) {
    await assert.rejects(pg.invoke("schedule.week", { week: 2 }, { routes: { [PG + "xskbcx"]: { body } } }),
      { code: "source_response_invalid" });
  }
});

test("xjt: graduate scores keep all three categories and never label them as the requested semester", async () => {
  function table(name, grade, short = false) {
    const header = short ? ["环节", "学分", "成绩", "考核日期", "状态"] : ["课程", "学分", "学期", "成绩", "考核日期", "班", "状态"];
    const row = short ? [name, "1", grade, "", ""] : [name, "2", "", grade, "", "", ""];
    return `<table id="sample-table-1"><tr><th>${header.join("</th><th>")}</th></tr>
      <tr><td>${row.join("</td><td>")}</td></tr></table>`;
  }
  const body = table("甲", "0") + table("乙", "优秀") + table("丙", "", true);
  const routes = { [PG + "xscjcx/index"]: { body } };
  const { result } = await pg.invoke("grades.list", {}, { routes });
  assert.equal(result.term, "all");
  assert.deepEqual(result.items.map((item) => item.score.value), [0, "优秀", null]);
  assert.deepEqual(result.items.map((item) => item.category), ["unknown", "elective", "required"]);
  await assert.rejects(pg.invoke("grades.list", { term: TERM }, { routes }), { code: "input_invalid_request" });
  await assert.rejects(pg.invoke("grades.list", {}, {
    routes: { [PG + "xscjcx/index"]: { body: table("甲", "0") } },
  }), { code: "source_response_invalid" });
});

test("xjt: verifying an undergraduate session needs a successful personal timetable response", async () => {
  const params = { account: "academic", operation: "status" };
  const empty = data("xskcb", []).json;
  const routes = { [CURRENT]: current, [SCHEDULE]: { json: { ...empty, code: "0" } } };
  const { result, ctx } = await ug.invoke("account.session", params, { routes });
  assert.equal(result.status, "authenticated");
  assert.deepEqual(ctx.fetchCalls.map((call) => call.url), [CURRENT, SCHEDULE]);
  for (const json of [empty, { ...empty, code: "-1" }, { code: "0", datas: { ...empty.datas, code: "-1" } }]) {
    await assert.rejects(ug.invoke("account.session", params, {
      routes: { ...routes, [SCHEDULE]: { json } },
    }), { code: "source_response_invalid" });
  }
  const expired = await ug.invoke("account.session", params, { routes: { ...routes, [SCHEDULE]: { status: 401 } } });
  assert.equal(expired.result.status, "expired");
});

test("xjt: graduate session checks require a selected GMIS term and handle login redirects", async () => {
  const params = { account: "academic", operation: "status" };
  const invoke = (response) => pg.invoke("account.session", params, { routes: { [PG + "xskbcx"]: response } });
  const ok = await invoke({ body: PAGE });
  assert.equal(ok.result.status, "authenticated");
  const expired = await invoke({ status: 302, headers: { Location: "https://org.xjtu.edu.cn/" } });
  assert.equal(expired.result.status, "expired");
  await assert.rejects(invoke({ body: SELECT.replace("selected", "") }), { code: "source_response_invalid" });
});

test("xjt: a week crossing the seasonal switch uses the actual day of each lesson", async () => {
  const rows = ["1", "5"].map((day) => ({ ...lesson, SKXQ: day, SKZC: "0001" }));
  const routes = { [START]: dates, [SCHEDULE]: data("xskcb", rows) };
  const { result } = await ug.invoke("schedule.week", { term: TERM, week: 4 }, { routes });
  assert.equal(result.timeSegments, undefined);
  assert.equal(result.days[0].slots[0].timeStart, "14:30");
  assert.equal(result.days[4].slots[0].timeStart, "14:00");
});
