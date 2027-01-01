import { errors } from "@elecon/sdk";
import { sha256Hex } from "elecon:crypto";
import { loadHtml } from "elecon:html";
import { requiredText } from "./academic.js";

function number(value) {
  const raw = typeof value === "number" ? String(value) : requiredText(value, "grade_number_missing");
  if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) {
    throw errors.invalidResponse("grade_number_invalid");
  }
  return Number(raw);
}

function scoreOf(value) {
  if (value !== null && typeof value !== "string" && typeof value !== "number") {
    throw errors.invalidResponse("grade_value_invalid");
  }
  const raw = String(value ?? "").trim();
  if (!raw || /^(?:未出分|未发布|待定)$/.test(raw)) {
    return { raw, kind: "unknown", value: null, status: "notReleased" };
  }
  if (raw === "缺考") return { raw, kind: "unknown", value: null, status: "absent" };
  if (raw === "免考" || raw === "免修") return { raw, kind: "unknown", value: null, status: "exempt" };
  if (/^\d+(?:\.\d+)?$/.test(raw)) return { raw, kind: "numeric", value: number(raw), status: "known" };
  if (/^(?:通过|未通过|不通过|合格|不合格)$/.test(raw)) return { raw, kind: "passfail", value: raw, status: "known" };
  if (/^(?:[A-F][+-]?|优[秀]?|良[好]?|中[等]?|及格|不及格)$/.test(raw)) {
    return { raw, kind: "letter", value: raw, status: "known" };
  }
  return { raw, kind: "unknown", value: null, status: "unknown" };
}

function grade(course, credits, value, nature, scope) {
  const courseName = requiredText(course, "grade_course_missing");
  const credit = number(credits);
  const courseNature = typeof nature === "string" ? nature.trim() : "";
  const category = courseNature.includes("必修") ? "required" : courseNature.includes("选修") ? "elective" : "unknown";
  // No catalogue ID in the referenced score records. Use a stable local
  // identity independent of the grade, never present it as a registrar code.
  const key = JSON.stringify([scope, courseName, credit, courseNature]);
  return {
    courseId: "derived-" + sha256Hex(key).slice(0, 24),
    courseName, credit, category, status: "unknown",
    score: scoreOf(value),
    ...(courseNature ? { courseNature } : {}),
  };
}

export function undergraduateGrades(rows, term) {
  const items = rows.map((row) => {
    if (!row || !Object.hasOwn(row, "ZCJ")) throw errors.invalidResponse("grade_total_missing");
    const item = grade(row.KCM, row.XF, row.ZCJ, row.KCXZDM_DISPLAY, term);
    if (item.score.status === "known" && row.XFJD != null && String(row.XFJD).trim()) {
      item.gradePoint = number(row.XFJD);
      item.gradePointSource = "source";
    }
    return item;
  });
  return { term, academicYear: term.slice(0, 9), gradePointScale: "unknown", items };
}

export function graduateGrades(html) {
  const tables = loadHtml(html).all('table[id="sample-table-1"]');
  const groups = ["学位课程", "选修课程", "必修环节"];
  if (tables.length !== groups.length) throw errors.invalidResponse("grade_tables_changed");
  const items = [];
  for (const [index, table] of tables.entries()) {
    const [heading, ...rows] = table.all("tr");
    const scoreColumn = index === 2 ? 2 : 3;
    const width = index === 2 ? 5 : 7;
    const columns = heading?.children("th, td").map((cell) => cell.text().trim());
    if (columns?.length !== width || !columns[1].includes("学分") || !columns[scoreColumn].includes("成绩")) {
      throw errors.invalidResponse("grade_columns_changed");
    }
    for (const row of rows) {
      const cells = row.children("td").map((cell) => cell.readableText());
      if (cells.length !== width) throw errors.invalidResponse("grade_row_changed");
      const date = cells[scoreColumn + 1];
      items.push(grade(cells[0], cells[1], cells[scoreColumn], groups[index], ["gmis", date]));
    }
  }
  return { term: "all", termName: "全部学期", items };
}
