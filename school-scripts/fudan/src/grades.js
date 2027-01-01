import { errors } from "@elecon/sdk";
import { encodeForm } from "elecon:net";
import { termKey } from "./term-id.js";

const DATA_CENTER = "/data_tables/bks_xx_cj.json";
const GRADUATE = "/gsapp/sys/wdcjapp/modules/xscjcx/jdjscjcx.do";
const PAGE_SIZE = 100;
const LOGIN_ORIGINS = ["https://uis.fudan.edu.cn", "https://id.fudan.edu.cn"];

function decimal(value, reason) {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value);
  if (!Number.isFinite(value) || value < 0) throw errors.invalidResponse(reason);
  return value;
}

function scoreOf(value) {
  if (value != null && typeof value !== "string" && !Number.isFinite(value)) {
    throw errors.invalidResponse("grade_score_invalid");
  }
  const raw = String(value ?? "").trim();
  if (!raw || /^(未出分|未发布|待发布)$/.test(raw)) {
    return { kind: "unknown", value: null, status: "notReleased", ...(raw ? { raw } : {}) };
  }
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    return { kind: "numeric", value: decimal(raw, "grade_score_invalid"), status: "known", raw };
  }
  if (raw === "缺考") return { kind: "unknown", value: null, raw, status: "absent" };
  if (raw === "免修" || raw === "免考") return { kind: "unknown", value: null, raw, status: "exempt" };
  const kind = /^(?:P|NP|通过|未通过|合格|不合格)$/.test(raw) ? "passfail"
    : /^(?:[A-F][+-]?|优秀|良好|中等|及格|不及格)$/.test(raw) ? "letter" : "unknown";
  return { kind, value: raw, raw, status: kind === "unknown" ? "unknown" : "known" };
}

function grade(id, name, credit, score, gp, category) {
  if (typeof id !== "string" || !id.trim() || typeof name !== "string" || !name.trim()) {
    throw errors.invalidResponse("grade_course_missing");
  }
  const item = {
    courseId: id.trim(), courseName: name.trim(), credit: decimal(credit, "grade_credit_invalid"),
    score: scoreOf(score), category: "unknown", status: "unknown",
  };
  if (typeof category === "string" && category.trim()) {
    item.courseCategory = category.trim();
    if (category.includes("必修")) item.category = "required";
    else if (category.includes("选修")) item.category = "elective";
  }
  if (gp != null && gp !== "" && item.score.status === "known") {
    item.gradePoint = decimal(gp, "grade_point_invalid");
    item.gradePointSource = "source";
  }
  return item;
}

function scope({ term = "all", filters } = {}, allOnly = false) {
  if (filters && Object.keys(filters).length) throw errors.invalidInput("grade_filters_unsupported");
  if (term !== "all" && (allOnly || typeof term !== "string" || !/^\d{4}-\d{4}-[1-4]$/.test(term))) {
    throw errors.invalidInput("grade_term_unsupported");
  }
  return term;
}

async function dataPage(client, start) {
  const payload = await client.json(DATA_CENTER, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: encodeForm({ start, length: PAGE_SIZE }),
  });
  const rows = payload?.data;
  if (!Array.isArray(rows) || rows.length > PAGE_SIZE) throw errors.invalidResponse("grade_page_invalid");
  const total = payload.recordsFiltered ?? payload.recordsTotal;
  if (total !== undefined && (!Number.isSafeInteger(total) || total < start + rows.length)) {
    throw errors.invalidResponse("grade_total_invalid");
  }
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) throw errors.invalidResponse("grade_columns_invalid");
  }
  return { rows, total };
}

async function undergraduateGrades(client, params) {
  const term = scope(params);
  const result = { term, termName: term === "all" ? "全部学期" : term, items: [] };
  let start = 0;
  let previous;
  for (let page = 0; page < 20; page++) {
    const { rows, total } = await dataPage(client, start);
    const fingerprint = JSON.stringify(rows);
    if (fingerprint === previous) throw errors.invalidResponse("grade_page_repeated");
    previous = fingerprint;
    for (const [id, , label, name, credit, score, gp] of rows) {
      if (term !== "all") {
        const key = typeof label === "string" && termKey(label);
        if (!key) throw errors.invalidResponse("grade_term_label_invalid");
        if (key !== term) continue;
        result.termName = label;
      }
      result.items.push(grade(id, name, credit, score, gp));
    }
    start += rows.length;
    if (total === undefined ? rows.length < PAGE_SIZE : start === total) return result;
    if (!rows.length) throw errors.invalidResponse("grade_page_incomplete");
  }
  throw errors.invalidResponse("grade_page_limit");
}

async function graduateGrades(client, params) {
  const term = scope(params, true);
  const payload = await client.json(GRADUATE);
  if (payload?.code == null) throw errors.invalidResponse("graduate_grade_code_missing");
  if (String(payload.code) !== "0") throw errors.unavailable({ reason: "graduate_grades_unavailable" });
  const block = payload.datas?.jdjscjcx;
  const rows = block?.rows;
  if (!Array.isArray(rows)) throw errors.invalidResponse("graduate_grade_rows_missing");
  if (block.totalSize != null && decimal(block.totalSize, "grade_total_invalid") !== rows.length) {
    throw errors.invalidResponse("graduate_grade_page_incomplete");
  }
  const items = rows.map(row => grade(row?.KCDM, row?.KCMC, row?.XF, row?.CJ, row?.JDZ, row?.KCLBMC));
  return { term, termName: "全部学期", items };
}

export const undergraduateGradePortal = {
  id: "grades",
  namespace: "fudan.auth",
  name: "本科成绩（数据中心）",
  entry: "https://my.fudan.edu.cn/simple_list/stqk",
  loginOrigins: LOGIN_ORIGINS,
  cookieUrls: ["https://my.fudan.edu.cn" + DATA_CENTER],
  async verify(client) {
    await dataPage(client, 0);
    return true;
  },
  read: { "grades.list": undergraduateGrades },
};

export const graduateGradePortal = {
  id: "grades",
  namespace: "fudan.auth",
  name: "研究生成绩",
  entry: "https://yzsfwapp.fudan.edu.cn/gsapp/sys/wdcjapp/*default/index.do",
  loginOrigins: LOGIN_ORIGINS,
  cookieUrls: ["https://yzsfwapp.fudan.edu.cn" + GRADUATE],
  async verify(client) {
    await graduateGrades(client, {});
    return true;
  },
  read: { "grades.list": graduateGrades },
};
