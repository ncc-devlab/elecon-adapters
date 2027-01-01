import assert from "node:assert/strict";
import test from "node:test";
import { errors } from "@elecon/sdk";
import { createAdapterHarness } from "@elecon/sdk/testing";
import { validatorFor } from "../../test-support.mjs";
import undergraduate from "../src/undergraduate.js";
import postgraduate from "../src/postgraduate.js";
import { verifyAcademic } from "../src/portal.js";

const CURRENT = "2029-2030-2";
const NOW = Date.parse("2030-01-15T02:00:00Z");
const CALENDAR = {
  message: "success",
  result: { id: CURRENT, xnxqmc: "测试春季学期", kssj: "2030-01-08", jssj: "2030-02-01" },
  resultList: [{ id: "2029-2030-3", xnxqmc: "测试夏季学期", kssj: "2030-07-01", jssj: "2030-07-31" }],
};
const HOST = "webvpn.tsinghua.edu.cn";
const credentials = {
  "thu.auth/academic": { cookies: [{
    name: "demo", value: "test", domain: HOST, path: "/", hostOnly: true, isSecure: true, isHttpOnly: true,
  }] },
};

function mock(adapter, respond, calendar = CALENDAR, storage = {}) {
  const requests = [];
  const harness = createAdapterHarness(adapter, {
    validatorFor: name => name === "params.calendar.academic" ? undefined : validatorFor(name),
    defaults: {
      now: NOW, credentials, storage,
      fetch(url, options) {
        const request = new URL(url);
        requests.push(request);
        assert.equal(request.origin, "https://" + HOST);
        assert.equal(options.method ?? "GET", "GET");
        assert.equal(options.redirect, "manual");
        if (request.pathname.endsWith("/f/wlxt/index/course/student/index")) {
          return { body: '<a href="/example?_csrf=example-form">合成入口</a>' };
        }
        if (request.pathname.endsWith("/getCurrentAndNextSemester")) {
          assert.equal(request.searchParams.get("_csrf"), "example-form");
          return { json: calendar };
        }
        if (!respond) throw new Error("unexpected_request");
        return respond(request);
      },
    },
  });
  return {
    requests,
    run: async (name, params) => (await harness.invoke(name, params)).result,
  };
}

function transcript(graduate, rows) {
  const cells = rows.map(([id, grade, point, term, credit = "2.5"]) => {
    const columns = [id, "课程 " + id, credit, ...(graduate ? ["额外列"] : []), grade, point, term];
    return "<tr>" + columns.map(value => "<td>" + value + "</td>").join("") + "</tr>";
  });
  return '<table cellspacing="1" id="table1"><tr><th>合成表头</th></tr>' + cells.join("") + "</table>";
}

const EVENT = { nq: "2030-01-14", nr: "合成课", dd: "测试教室", fl: "课程", kssj: "08：00", jssj: "08：45" };
const callback = rows => ({ body: "m(" + JSON.stringify(rows) + ");" });

for (const [graduate, adapter] of [[false, undergraduate], [true, postgraduate]]) {
  const role = graduate ? "yjs" : "bks";
  test(`thu ${role}: read current and next terms, including history only when requested`, async () => {
    const h = mock(adapter, () => ({ body: transcript(graduate, [
      ["X1", "A", "4", "2029-秋"], ["X2", "A", "4", "2029-秋"], ["X3", "A", "4", "2030-春"],
    ]) }));
    assert.deepEqual((await h.run("term.list")).items.map(item => item.id), [CURRENT, "2029-2030-3"]);
    assert.deepEqual(await h.run("calendar.academic"), {
      term: CURRENT, currentWeek: 2, startDate: "2030-01-07", endDate: "2030-02-01",
    });
    assert.equal(h.requests.length, 4);
    const history = await h.run("term.list", { includePast: true });
    assert.deepEqual(history.items.map(item => item.id), [CURRENT, "2029-2030-3", "2029-2030-1"]);
    assert.equal(h.requests.length, 7);
  });

  test(`thu ${role}: grade columns, current term, zero, unreleased, exact points and transcript labels`, async () => {
    const h = mock(adapter, url => {
      assert.ok(url.pathname.endsWith("/cj.cjCjbAll.do"));
      assert.equal(url.searchParams.get("m"), role + "_cjdcx");
      assert.equal(url.searchParams.get("flag"), graduate ? null : "di1");
      assert.equal(url.searchParams.get("cjdlx"), "zw");
      return { body: transcript(graduate, [
        ["X1", "A-", "3.6", "2030-春"], ["X2", "0", "0", "2030-春"], ["X3", "", "", "2030-春"],
        ["X4", "P", "-", CURRENT], ["X5", "EX", "-", "2029-秋"], ["X6", "W", "-", "2029-夏"],
      ]) };
    });
    const result = await h.run("grades.list");
    assert.equal(result.term, CURRENT);
    assert.deepEqual(result.items.map(item => item.courseId), ["X1", "X2", "X3", "X4"]);
    assert.equal(result.items[0].credit, 2.5);
    assert.equal(result.items[0].gradePoint, 3.6);
    assert.equal(result.items[1].score.value, 0);
    assert.equal(result.items[1].gradePoint, 0);
    assert.equal(result.items[2].score.value, null);
    assert.equal(result.items[2].score.status, "notReleased");
    assert.equal(Object.hasOwn(result.items[2], "gradePoint"), false);
    assert.equal(result.items[3].score.kind, "passfail");
    assert.equal((await h.run("grades.list", { term: "2029-2030-1" })).items[0].score.status, "exempt");
    assert.equal((await h.run("grades.list", { term: "2028-2029-3" })).items[0].sourceStatus, "withdrawn");
    assert.equal(h.requests.length, 5);
  });

  test(`thu ${role}: three-week reads, ordering, adjacent lessons, exact times and partial final week`, async () => {
    const windows = [];
    const h = mock(adapter, url => {
      assert.ok(url.pathname.endsWith("/jxmh_out.do"));
      assert.equal(url.searchParams.get("m"), role + "_jxrl_all");
      assert.equal(url.searchParams.get("jsoncallback"), "m");
      windows.push([url.searchParams.get("p_start_date"), url.searchParams.get("p_end_date")]);
      if (windows.length === 2) return callback([{ ...EVENT, nq: "2030-02-01", nr: "末周课程" }]);
      return callback([
        { ...EVENT, nr: "另一课程", kssj: "10:10", jssj: "11:22" },
        { ...EVENT, kssj: "8:50", jssj: "09:35" }, EVENT, EVENT,
        { ...EVENT, kssj: "08:50", jssj: "09:35" },
        { ...EVENT, dd: "其他教室" }, { ...EVENT, fl: "个人日历", nr: "个人事项" },
      ]);
    });
    const result = await h.run("schedule.week");
    assert.deepEqual(windows, [["20300107", "20300127"], ["20300128", "20300201"]]);
    assert.equal(result.week, 2);
    assert.equal(result.termWeeks.length, 4);
    assert.equal(result.timeSegments.length, 14);
    assert.equal(result.termWeeks[0].days[0].slots.length, 0);
    const slots = result.days[0].slots;
    assert.equal(slots.length, 3);
    assert.deepEqual([slots[0].start, slots[0].end, slots[0].timeEnd], ["1", "2", "09:35"]);
    assert.equal(slots[1].location, "其他教室");
    assert.equal(slots[2].timeStart, "10:10");
    assert.equal(result.termWeeks[3].days[4].slots[0].date, "2030-02-01");
  });
}

test("thu: validated empty transcript and callback remain distinguishable from a changed source", async () => {
  const empty = mock(undergraduate, () => ({ body: transcript(false, []) }));
  assert.deepEqual((await empty.run("grades.list")).items, []);
  const blank = mock(undergraduate, () => callback([]));
  const result = await blank.run("schedule.week", { term: CURRENT, week: 3 });
  assert.equal(result.week, 3);
  assert.ok(result.days.every(day => !day.slots.length));
  for (const body of [
    "<html>changed</html>", transcript(false, [["X", "A", "4", "invalid"]]),
    transcript(false, [["X", "A", "4", "2030-春", ""]]),
  ]) {
    await assert.rejects(mock(undergraduate, () => ({ body })).run("grades.list"), { code: "source_response_invalid" });
  }
});

test("thu: reject unknown terms and out-of-range weeks before accessing the timetable", async () => {
  const h = mock(undergraduate);
  for (const params of [{ week: 5 }, { term: "bad" }]) {
    await assert.rejects(h.run("schedule.week", params), { code: "input_invalid_request" });
  }
  const invalid = mock(undergraduate);
  await assert.rejects(invalid.run("grades.list", { term: "https://example.invalid" }), { code: "input_invalid_request" });
  await assert.rejects(invalid.run("grades.list", { term: "2030-2032-1" }), { code: "input_invalid_request" });
  assert.equal(invalid.requests.length, 0);
});

test("thu: invalid JSONP, unexpected script content, incorrect dates and time ranges fail closed", async () => {
  for (const response of [
    { body: "m([]);malicious()" }, { body: "m({})" }, { body: "m([bad])" }, { body: "other([])" },
    callback([{ ...EVENT, nq: "2030-01-06" }]), callback([{ ...EVENT, jssj: "07:00" }]),
    callback([{ ...EVENT, kssj: "bad" }]), callback([{}]),
  ]) {
    await assert.rejects(mock(undergraduate, () => response).run("schedule.week"), { code: "source_response_invalid" });
  }
});

test("thu: portal verification requires a private calendar and propagates cancellation unchanged", async () => {
  const auth = errors.authRequired();
  const cancelled = errors.cancelled();
  const client = (...pages) => ({ authRequired: () => auth, text: async () => pages.shift() });
  const home = '<a href="/test?_csrf=example">课程</a>';
  assert.equal(await verifyAcademic(client(home, JSON.stringify(CALENDAR))), true);
  await assert.rejects(verifyAcademic(client("<title>清华大学WebVPN</title>")), err => err === auth);
  await assert.rejects(verifyAcademic(client(home, "not json")), { code: "source_response_invalid" });
  await assert.rejects(verifyAcademic(client(home, '{"message":"error"}')), { code: "source_response_invalid" });
  await assert.rejects(verifyAcademic({ text: async () => { throw cancelled; } }), err => err === cancelled);
});

test("thu: official browser requires manual confirmation before checking the private calendar", async () => {
  let reads = 0;
  const harness = createAdapterHarness(undergraduate, { validatorFor });
  const { result } = await harness.invoke("account.session", { account: "academic", operation: "login" }, {
    browser: {
      async interact({ url, cookieUrls, onCheck }) {
        assert.equal(url, "https://" + HOST + "/login?oauth_login=true");
        assert.deepEqual(cookieUrls.map(url => new URL(url).pathname.split("/").at(-1)).sort(),
          ["cj.cjCjbAll.do", "getCurrentAndNextSemester", "index", "jxmh_out.do", "portal3rd.do", "xkBks.vxkBksXkbBs.do"]);
        assert.ok(cookieUrls.every(url => new URL(url).hostname === HOST));
        const cookies = cookieUrls.map(url => ({ url, cookies: credentials["thu.auth/academic"].cookies }));
        assert.equal((await onCheck({ trigger: "navigation", cookies })).done, false);
        assert.equal(reads, 0);
        assert.equal((await onCheck({ trigger: "manual", cookies })).done, true);
        return { status: "completed" };
      },
    },
    fetch(url) {
      assert.equal(new URL(url).hostname, HOST);
      reads++;
      return reads === 1 ? { body: '<a href="/course?_csrf=example">进入</a>' } : { json: CALENDAR };
    },
  });
  assert.equal(result.status, "authenticated");
  assert.equal(reads, 2);
});

test("thu: public notices remain available without authorization, academic requests fail closed", async () => {
  const harness = createAdapterHarness(postgraduate, { validatorFor });
  const { result } = await harness.invoke("notice.list", {}, {
    fetch(url, init) {
      assert.equal(new URL(url).hostname, "app.cs.tsinghua.edu.cn");
      assert.equal(init.headers?.cookie, undefined);
      return { json: [] };
    },
  });
  assert.deepEqual(result.items, []);
  await assert.rejects(harness.invoke("term.list"), { code: "authentication_required" });
  for (const [response, code] of [
    [{ status: 302, headers: { location: "/login" } }, "authentication_required"],
    [{ status: 302, headers: { location: "https://example.invalid" } }, "network_denied"],
    [{ status: 503 }, "source_unavailable"],
    [{ body: "<title>系统维护中</title>" }, "source_unavailable"],
  ]) {
    let calls = 0;
    await assert.rejects(harness.invoke("term.list", {}, {
      credentials, fetch() { calls++; return response; },
    }), { code });
    assert.equal(calls, 1);
  }
});

const summer = { term: "2029-2030-3", week: 2 };

function grid(body = "") {
  return '<div id="a1_1"></div><script>function setInitValue() {' +
    body + '} function initTopLocal() { throw Error("must never run") }</script>';
}

function summerBlock(pattern, cell = "a3_2") {
  return [
    'strHTML = ""; var strHTML1 = "";',
    'strHTML += "<b>夏季合成课</b>";',
    'strHTML1 += "；教师"; strHTML1 += "；限选";',
    'strHTML1 += "；' + pattern + '"; strHTML1 += "；测试地点";',
    'document.getElementById("' + cell + '").innerHTML += strHTML;',
  ].join("\n");
}

for (const [role, adapter] of [["Bks", undergraduate], ["Yjs", postgraduate]]) {
  test("thu " + role + ": summer uses only the role-specific read-only grid", async () => {
    const h = mock(adapter, url => {
      assert.ok(url.pathname.endsWith("/xk" + role + ".vxk" + role + "XkbBs.do"));
      assert.equal(url.searchParams.get("m"), "kbSearch");
      assert.equal(url.searchParams.get("p_xnxq"), summer.term);
      assert.equal(url.searchParams.get("pathContent"), "一级课表");
      return { body: grid(summerBlock("第1,2-3周") + summerBlock("双周", "a1_1")) };
    });
    const result = await h.run("schedule.week", summer);
    assert.equal(h.requests.length, 3);
    assert.deepEqual(result.termWeeks.map(w => w.days.flatMap(d => d.slots).length), [1, 2, 1, 1, 0]);
    const [slot] = result.days[1].slots;
    assert.equal(slot.date, "2030-07-09");
    assert.equal(slot.courseName, "夏季合成课");
    assert.equal(slot.location, "测试地点");
    assert.equal(slot.courseNature, "限选");
    assert.deepEqual([slot.timeStart, slot.timeEnd], ["13:30", "15:05"]);
  });
}

test("thu: only the current undergraduate term can opt in to the secondary timetable", async () => {
  const span = '<span onmouseover="return overlib(\'示例(合成教室，单周)\');">第二课程</span>';
  const body = grid("strHTML = " + JSON.stringify(span) + ";document.getElementById('a5_2').innerHTML += strHTML;");
  const serve = url => {
    if (url.pathname.endsWith("/jxmh_out.do")) return callback([]);
    assert.equal(url.searchParams.get("m"), "bks_ejkbSearch");
    return { body };
  };
  const enabled = { schedule_prefs: { secondary_term: CURRENT } };
  const h = mock(undergraduate, serve, CALENDAR, enabled);
  const result = await h.run("schedule.week", { week: 1 });
  assert.equal(result.days[1].slots[0].courseName, "第二课程");
  assert.equal(result.days[1].slots[0].location, "合成教室");
  assert.equal(result.days[1].slots[0].timeStart, "17:05");
  assert.deepEqual(result.termWeeks.map(w => w.days[1].slots.length), [1, 0, 1, 0]);
  for (const [adapter, prefs] of [
    [postgraduate, enabled], [undergraduate, { schedule_prefs: { secondary_term: "2029-2030-1" } }],
  ]) {
    const skipped = mock(adapter, serve, CALENDAR, prefs);
    await skipped.run("schedule.week", { week: 1 });
    assert.equal(skipped.requests.length, 4);
  }
});

test("thu: distinguish a known empty summer grid, source changes and further school verification", async () => {
  const run = body => mock(undergraduate, () => ({ body })).run("schedule.week", summer);
  assert.ok((await run(grid())).days.every(day => day.slots.length === 0));
  for (const body of [
    "<html>changed</html>", "<script>function setInitValue() {}</script>",
    grid(summerBlock("全周", "a7_2")), grid(summerBlock("第4-2周")),
    grid(summerBlock("全周").replace("夏季合成课", "")), grid(summerBlock("第1,9周")),
  ]) await assert.rejects(run(body), { code: "source_response_invalid" });
  await assert.rejects(run("needCaptcha"), { code: "script_business_error" });
  await assert.rejects(run("用户登陆超时或访问内容不存在。请重试"), { code: "authentication_required" });
});
