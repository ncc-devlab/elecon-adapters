import assert from "node:assert/strict";
import test from "node:test";
import { createAdapterHarness } from "@elecon/sdk/testing";
import { errors } from "@elecon/sdk";
import { validatorFor } from "../../test-support.mjs";
import undergraduate from "../src/undergraduate.js";
import postgraduate from "../src/postgraduate.js";

const JW = "https://fdjwgl.fudan.edu.cn";
const MY = "https://my.fudan.edu.cn";
const GS = "https://yzsfwapp.fudan.edu.cn";
const COURSES = JW + "/student/for-std/course-table";
const TABLE = COURSES + "/semester/25/print-data";
const EXAM = JW + "/student/for-std/exam-arrange/info/7";
const GRADES = MY + "/data_tables/bks_xx_cj.json";
const PG_GRADES = GS + "/gsapp/sys/wdcjapp/modules/xscjcx/jdjscjcx.do";

function harness(adapter, account, origin) {
  const key = "fudan.auth/" + account;
  return createAdapterHarness(adapter, {
    validatorFor: name => name === "params.calendar.academic" ? undefined : validatorFor(name),
    defaults: {
      now: Date.parse("2024-09-08T16:30:00Z"),
      allowedCredentials: [key],
      credentials: {
        [key]: { cookies: [{
          name: "demo", value: "test", domain: new URL(origin).hostname, path: "/",
          hostOnly: true, isSecure: true, isHttpOnly: true,
        }] },
      },
    },
  });
}

const jw = harness(undergraduate, "academic", JW);
const my = harness(undergraduate, "grades", MY);
const gs = harness(postgraduate, "grades", GS);
const inputError = { code: "input_invalid_request" };
const sourceError = { code: "source_response_invalid" };

const semesters = [
  { id: 24, name: "2023-2024学年春季学期", startDate: "2024-02-18", endDate: "2024-07-06" },
  { id: 25, name: "2024-2025学年1学期", startDate: "2024-09-01", endDate: "2025-01-11" },
];
const termPage = literal => `<select id="allSemesters">
  <option value="25">Current</option><option value="24">Past</option>
  </select><script>var semesters = JSON.parse(${literal});</script>`;
const currentPage = termPage("'" + JSON.stringify(semesters) + "'");
const lesson = {
  courseName: "示例", weekday: 7, weekIndexes: [3], startUnit: 4, endUnit: 5,
};
const routes = {
  [COURSES]: { body: currentPage },
  [TABLE]: { json: { studentTableVms: [{ id: 7, activities: [lesson] }] } },
};

test("fudan: authorized course-table semester options and serialized array support escaped JSON", async () => {
  const raw = JSON.stringify(semesters);
  for (const literal of ["'" + raw + "'", "'" + raw.replace(/"/g, '\\"') + "'", JSON.stringify(raw)]) {
    const { result } = await jw.invoke("term.list", {}, { routes: { [COURSES]: { body: termPage(literal) } } });
    assert.equal(result.currentTerm, "2024-2025-1");
    assert.deepEqual(result.items.map(t => t.id), ["2023-2024-2", "2024-2025-1"]);
  }
  const current = await jw.invoke("term.list", { includePast: false }, { routes });
  assert.equal(current.result.items.length, 1);
});

test("fudan: reject executable expressions, malformed semester data and unsupported selections", async () => {
  for (const body of [termPage("readTerms()"), termPage("'wrong'"), "<select></select>"]) {
    await assert.rejects(jw.invoke("term.list", {}, { routes: { [COURSES]: { body } } }), sourceError);
  }
  await assert.rejects(jw.invoke("schedule.week", { term: "other", week: 1 }, { routes }), inputError);
  await assert.rejects(jw.invoke("schedule.week", {}, { routes, now: Date.parse("2025-02-02") }),
    { code: "input_unavailable" });
});

test("fudan: school-local Monday selects the correct week and source semester number", async () => {
  const calendar = await jw.invoke("calendar.academic", {}, { routes });
  assert.deepEqual(calendar.result, {
    term: "2024-2025-1", currentWeek: 2, startDate: "2024-09-01", endDate: "2025-01-11",
  });
  const { ctx, result } = await jw.invoke("schedule.week", {}, { routes });
  assert.deepEqual(ctx.fetchCalls.map(c => c.url), [COURSES, TABLE]);
  assert.equal(result.week, 2);
  assert.equal(result.days[0].slots[0].date, "2024-09-15");
  assert.equal(result.timeZone, "Asia/Shanghai");
  assert.equal(ctx.fetchCalls.every(c => c.init.redirect === "manual"), true);
});

function examPage(time = "2024-09-02 09:00~11:00") {
  return `<table class="exam-table"><tbody>
    <tr><td><span>示例课</span><span>TEST</span><span class="tag-span">期末</span></td>
      <td><div class="time">${time}</div></td>
      <td><span>东区</span><span>教学楼</span><span>A</span><span>5</span></td><td></td></tr>
    <tr><td><span>旧课程</span></td><td><div class="time">2024-07-06 16:00</div></td>
      <td></td><td></td></tr>
    </tbody></table>`;
}

test("fudan: exams are scoped by inclusive semester dates and times convert to UTC", async () => {
  const all = { ...routes, [EXAM]: { body: examPage() } };
  const { ctx, result } = await jw.invoke("exam.list", {}, { routes: all });
  assert.deepEqual(ctx.fetchCalls.map(c => c.url), [COURSES, TABLE, EXAM]);
  assert.deepEqual(result.items, [{
    courseName: "示例课", courseId: "TEST", examType: "期末", campus: "东区", building: "教学楼",
    room: "A", seat: "5", examAt: "2024-09-02T01:00:00Z", examEndAt: "2024-09-02T03:00:00Z",
  }]);
  const earlier = await jw.invoke("exam.list", { term: "2023-2024-2" }, { routes: all });
  assert.deepEqual(earlier.result.items, [{ courseName: "旧课程", examAt: "2024-07-06T08:00:00Z" }]);
});

test("fudan: empty exams differ from malformed rows, invalid times or absent user binding", async () => {
  const empty = '<table class="exam-table"><tbody><tr class="tr-empty"><td>无</td></tr></tbody></table>';
  const exam = body => jw.invoke("exam.list", {}, { routes: { ...routes, [EXAM]: { body } } });
  assert.deepEqual((await exam(empty)).result.items, []);
  for (const body of ["<table></table>", examPage("2024-09-02 29:10"), examPage("2024-09-02 10:00~08:00")]) {
    await assert.rejects(exam(body), sourceError);
  }
  await assert.rejects(jw.invoke("exam.list", {}, {
    routes: { ...routes, [TABLE]: { json: { studentTableVms: [{ id: "../bad" }] } } },
  }), sourceError);
});

const firstGrade = ["TEST", "2024-2025", "2024-2025学年1学期", "示例", 1.5, 0, 0];
const secondGrade = ["OTHER", "2023-2024", "2023-2024 2", "示例乙", 2, "P", null];

test("fudan: independent data-center grade reads paginate, retain zero and filter by term label", async () => {
  const pages = {
    [GRADES]: (_, init) => {
      assert.equal(init.method, "POST");
      const fields = new URLSearchParams(init.body);
      assert.equal(fields.get("length"), "100");
      return { json: { data: [fields.get("start") === "0" ? firstGrade : secondGrade], recordsFiltered: 2 } };
    },
  };
  const { ctx, result } = await my.invoke("grades.list", {}, { routes: pages });
  assert.deepEqual(ctx.fetchCalls.map(c => c.url), [GRADES, GRADES]);
  assert.equal(result.term, "all");
  assert.equal(result.items[0].gradePoint, 0);
  assert.equal(result.items[0].score.value, 0);
  assert.equal(result.items[1].score.kind, "passfail");
  assert.equal(Object.hasOwn(result.items[1], "gradePoint"), false);
  const selected = await my.invoke("grades.list", { term: "2023-2024-2" }, { routes: pages });
  assert.deepEqual(selected.result.items.map(g => g.courseId), ["OTHER"]);
});

test("fudan: malformed data-center rows, missing credits and non-advancing pages fail", async () => {
  for (const json of [
    {}, { data: [["A"]] }, { data: [[...firstGrade.slice(0, 4), null, "A", 4]] },
    { data: [firstGrade], recordsTotal: 3 }, { data: [], recordsTotal: 1 },
  ]) {
    await assert.rejects(my.invoke("grades.list", {}, { routes: { [GRADES]: { json } } }), sourceError);
  }
  const empty = await my.invoke("grades.list", {}, { routes: { [GRADES]: { json: { data: [] } } } });
  assert.deepEqual(empty.result.items, []);
});

function graduate(rows, totalSize = rows.length) {
  return { code: "0", datas: { jdjscjcx: { rows, totalSize } } };
}

test("fudan: an absent, exempt or unreleased result never receives a placeholder GPA", async () => {
  const json = graduate(["缺考", "免修", "未出分", "待核查"].map((CJ, index) => ({
    KCDM: "example-" + index, KCMC: "示例课程", CJ, JDZ: 0, XF: 2,
  })));
  const { result } = await gs.invoke("grades.list", {}, { routes: { [PG_GRADES]: { json } } });
  assert.deepEqual(result.items.map(item => item.score.status), ["absent", "exempt", "notReleased", "unknown"]);
  assert.ok(result.items.every(item => !Object.hasOwn(item, "gradePoint")));
});

test("fudan: graduate grades have a separate origin, all-term scope and explicit credit", async () => {
  const json = graduate([
    { KCDM: "A", KCMC: "示例", KCLBMC: "必修", CJ: "A-", JDZ: 3.7, XF: 2 },
    { KCDM: "B", KCMC: "示例乙", CJ: null, JDZ: null, XF: "0.5" },
  ]);
  const { result, ctx } = await gs.invoke("grades.list", {}, { routes: { [PG_GRADES]: { json } } });
  assert.deepEqual(ctx.fetchCalls.map(c => c.url), [PG_GRADES]);
  assert.equal(result.term, "all");
  assert.equal(result.items[0].category, "required");
  assert.equal(result.items[0].score.kind, "letter");
  assert.equal(result.items[1].credit, 0.5);
  assert.equal(result.items[1].score.status, "notReleased");
  assert.equal(result.items[1].score.value, null);
  await assert.rejects(gs.invoke("grades.list", { term: "2024-2025-1" }), inputError);
});

test("fudan: malformed graduate grade payloads and incomplete results are rejected", async () => {
  for (const json of [{}, { code: "0" }, graduate([], 1), graduate([{ KCDM: "A", KCMC: "示例" }])]) {
    await assert.rejects(gs.invoke("grades.list", {}, { routes: { [PG_GRADES]: { json } } }), sourceError);
  }
  const empty = await gs.invoke("grades.list", {}, { routes: { [PG_GRADES]: { json: graduate([]) } } });
  assert.deepEqual(empty.result.items, []);
});

test("fudan: missing authorization is explicit, host errors propagate unchanged", async () => {
  await assert.rejects(jw.invoke("term.list", {}, { credentials: {} }), { code: "authentication_required" });
  const failure = errors.cancelled();
  await assert.rejects(my.invoke("grades.list", {}, { fetch: () => { throw failure; } }), err => err === failure);
});

test("fudan: a different service's session never authorizes a grade query", async () => {
  await assert.rejects(jw.invoke("grades.list", {}, { allowedCredentials: ["fudan.auth/grades"] }),
    { code: "authentication_required" });
  await assert.rejects(my.invoke("term.list", {}, { allowedCredentials: ["fudan.auth/academic"] }),
    { code: "authentication_required" });
});

test("fudan: redirecting grade queries never forwards the POST to a login origin", async () => {
  let calls = 0;
  const fetch = async url => {
    assert.equal(url, GRADES);
    calls++;
    return { status: 302, headers: { location: "https://uis.fudan.edu.cn/authserver/login" } };
  };
  await assert.rejects(my.invoke("grades.list", {}, { fetch }), { code: "authentication_required" });
  assert.equal(calls, 1);
});
