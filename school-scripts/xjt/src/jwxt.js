import { errors } from "@elecon/sdk";
import { calendar, parseUndergraduateExams, termCode, termList, validateWeek } from "./academic.js";
import { undergraduateGrades } from "./grades.js";
import { undergraduateLessons, weeklySchedule } from "./schedule.js";

const BASE = "https://jwxt.xjtu.edu.cn/jwapp/sys/";
const CATALOG = BASE + "kcbcx/*default/index.do";
const PATHS = {
  dqxnxq: "wdkb/modules/jshkcb/dqxnxq.do",
  cxjcs: "wdkb/modules/jshkcb/cxjcs.do",
  xskcb: "wdkb/modules/xskcb/xskcb.do",
  xnxqcx: "kcbcx/modules/bjkcb/xnxqcx.do",
  wdksap: "studentWdksapApp/modules/wdksap/wdksap.do",
  xscjcx: "cjcx/modules/cjcx/xscjcx.do",
};
export const UNDERGRADUATE_ENTRY = BASE + "homeapp/home/index.html?av=&contextPath=/jwapp";
export const UNDERGRADUATE_URLS = [UNDERGRADUATE_ENTRY, CATALOG, ...Object.values(PATHS).map((path) => BASE + path)];

function rowsOf(payload, name) {
  const rows = payload?.datas?.[name]?.rows;
  if (!Array.isArray(rows)) throw errors.invalidResponse("jwxt_rows_missing");
  return rows;
}

// EMAP uses form POSTs even for read-only data queries.
async function query(client, name, fields, headers = {}) {
  const result = await client.json(BASE + PATHS[name], {
    method: "POST",
    headers: {
      Accept: "application/json, text/javascript, */*; q=0.01",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });
  const code = result?.code;
  if (String(code) === "401") throw client.authRequired();
  if (String(code) === "403") throw errors.business("academic_forbidden", "当前账号无权访问此教务服务");
  if ((code != null && String(code) !== "0") ||
      (result?.datas?.code != null && String(result.datas.code) !== "0")) {
    throw errors.invalidResponse("jwxt_query_rejected");
  }
  return result;
}

async function resolveTerm(client, term) {
  if (term !== undefined) return termCode(term);
  return termCode(rowsOf(await query(client, "dqxnxq", {}), "dqxnxq")[0]?.DM, true);
}

async function academicCalendar(client, ctx, term) {
  const data = await query(client, "cxjcs", {
    XN: term.slice(0, 9), XQ: term.slice(10),
  });
  return calendar(ctx, term, rowsOf(data, "cxjcs")[0]?.XQKSRQ);
}

async function readLessons(client, term) {
  const data = await query(client, "xskcb", { XNXQDM: term });
  const rows = rowsOf(data, "xskcb");
  if (!rows.length && String(data.code) !== "0") throw errors.invalidResponse("schedule_empty_unconfirmed");
  return undergraduateLessons(rows, term);
}

export async function verifyUndergraduate(client) {
  await readLessons(client, await resolveTerm(client));
  return true;
}

export const undergraduateReads = {
  async "term.list"(client, params) {
    const current = await resolveTerm(client);
    if (params.includePast === false) return termList(current, [{ id: current, name: current }], false);
    await client.text(CATALOG, { headers: { Accept: "text/html" } });
    const result = await query(client, "xnxqcx", { "*order": "-DM" }, {
      Referer: CATALOG, "X-Requested-With": "XMLHttpRequest",
    });
    const terms = rowsOf(result, "xnxqcx").map((row) => {
      const id = termCode(row?.DM, true);
      return { id, name: (typeof row.MC === "string" && row.MC.trim()) || id };
    });
    return termList(current, terms, params.includePast);
  },

  async "calendar.academic"(client, _params, ctx) {
    return academicCalendar(client, ctx, await resolveTerm(client));
  },

  async "schedule.week"(client, params, ctx) {
    validateWeek(params.week);
    const term = await resolveTerm(client, params.term);
    const dates = await academicCalendar(client, ctx, term);
    return weeklySchedule(dates, params.week, await readLessons(client, term));
  },

  async "exam.list"(client, params) {
    const term = await resolveTerm(client, params.term);
    const data = await query(client, "wdksap", {
      XNXQDM: term, "*order": "-KSRQ,-KSSJMS",
    });
    return parseUndergraduateExams(data, term);
  },

  async "grades.list"(client, params) {
    if (params.filters && Object.keys(params.filters).length) throw errors.invalidInput("grade_filters_unsupported");
    const term = await resolveTerm(client, params.term);
    const querySetting = JSON.stringify([
      {
        name: "SFYX", value: "1", value_display: "是", caption: "是否有效",
        builder: "m_value_equal", builderList: "cbl_m_List", linkOpt: "AND",
      },
      [{ name: "XNXQDM", value: term, builder: "equal", linkOpt: "and" }],
    ]);
    const data = await query(client, "xscjcx", {
      pageSize: "1000", pageNumber: "1", querySetting,
    });
    const rows = rowsOf(data, "xscjcx");
    if (rows.length >= 1000) throw errors.invalidResponse("grade_page_limit");
    return undergraduateGrades(rows, term);
  },
};
