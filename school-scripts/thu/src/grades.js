import { errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";

// The transcript uses calendar-year labels (e.g. YYYY-春) while the teaching
// calendar uses the academic year and a semester number.
export function isGradeTerm(label) {
  const code = /^(\d{4})-(\d{4})-([123])$/.exec(label);
  return !!code && Number(code[1]) + 1 === Number(code[2]);
}

function reportTerm(label) {
  if (isGradeTerm(label)) return label;
  const seasonal = /^(\d{4})-([春夏秋])$/.exec(label);
  if (!seasonal) throw errors.invalidResponse("thu_grade_term_invalid");
  const number = { 秋: 1, 春: 2, 夏: 3 }[seasonal[2]];
  const year = Number(seasonal[1]) - (number === 1 ? 0 : 1);
  return `${year}-${year + 1}-${number}`;
}

function decimal(value) {
  return /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value));
}

function score(raw) {
  if (!raw) return { kind: "unknown", value: null, status: "notReleased" };
  if (raw === "EX") return { kind: "unknown", value: null, raw, status: "exempt" };
  if (raw === "W" || raw === "I") return { kind: "unknown", value: null, raw, status: "unknown" };
  if (decimal(raw)) return { kind: "numeric", value: Number(raw), raw, status: "known" };
  if (raw === "P") return { kind: "passfail", value: raw, status: "known" };
  if (/^(?:[A-D][+-]?|F)$/.test(raw)) return { kind: "letter", value: raw, status: "known" };
  return { kind: "unknown", value: raw, status: "unknown" };
}

export function parseTranscript(html, graduate) {
  const doc = loadHtml(html);
  const table = doc.one('table#table1[cellspacing="1"]') ?? doc.one('table[cellspacing="1"]');
  const rows = table?.all("tr");
  if (!rows?.length || (rows.length === 1 && !doc.has("#table1, [name=table1]"))) {
    throw errors.invalidResponse("thu_grade_table_missing");
  }
  const gradeIndex = graduate ? 4 : 3;
  return rows.slice(1).map(row => {
    const columns = row.children("td").map(cell => cell.readableText().trim());
    const [courseId, courseName, credit] = columns;
    const [raw, point, label] = columns.slice(gradeIndex);
    if (!courseId || !courseName || !decimal(credit) || !label) {
      throw errors.invalidResponse("thu_grade_row_invalid");
    }
    const item = {
      courseId, courseName, credit: Number(credit), score: score(raw),
      category: "unknown", status: "unknown",
    };
    if (raw === "W") item.sourceStatus = "withdrawn";
    if (raw === "EX") item.sourceStatus = "exempt";
    if (item.score.status === "known" && decimal(point)) {
      item.gradePoint = Number(point);
      item.gradePointSource = "source";
    }
    return { term: reportTerm(label), label, item };
  });
}
