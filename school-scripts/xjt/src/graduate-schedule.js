import { errors } from "@elecon/sdk";
import { getText, loadHtml } from "elecon:html";
import { requiredText } from "./academic.js";

export function graduateTerms(doc) {
  const terms = [];
  let currentTerm;
  for (const option of doc.all("select#drpxq option")) {
    const value = option.attr("value")?.trim();
    if (!value) continue;
    const name = option.text().trim();
    const match = /^(\d{4})(春|秋)$/.exec(name);
    if (!match || !/^[A-Za-z0-9_春秋-]+$/.test(value)) throw errors.invalidResponse("graduate_term_invalid");
    const spring = match[2] === "春";
    const year = Number(match[1]) - Number(spring);
    const id = `${year}-${year + 1}-${spring ? 2 : 1}`;
    if (option.hasAttr("selected")) {
      if (currentTerm) throw errors.invalidResponse("graduate_multiple_terms");
      currentTerm = id;
    }
    terms.push({ id, name, value });
  }
  if (!currentTerm) throw errors.invalidResponse("graduate_term_missing");
  return { terms, currentTerm };
}

function parseWeeks(value) {
  const weeks = new Set();
  const parts = value.replace(/^第/, "").replace(/周$/, "").split(/[，、,;；\s]+/);
  for (const part of parts) {
    const interval = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!interval) throw errors.invalidResponse("graduate_weeks_invalid");
    const from = Number(interval[1]);
    const to = Number(interval[2] ?? interval[1]);
    if (from < 1 || to < from || to > 100) throw errors.invalidResponse("graduate_weeks_invalid");
    for (let i = from; i <= to; i++) weeks.add(i);
  }
  return [...weeks].sort((a, b) => a - b);
}

function course(text, day) {
  const fields = new Map();
  for (const line of text.split("\n")) {
    const match = /^(课程|教师|教室|节次|周次)\s*[:：]\s*(.*)$/.exec(line.trim());
    if (match) fields.set(match[1], match[2].trim());
  }
  const span = /^(\d{1,2})(?:\s*-\s*(\d{1,2}))?$/.exec(fields.get("节次"));
  if (!span) throw errors.invalidResponse("graduate_period_invalid");
  return {
    day, start: span[1], end: span[2] ?? span[1],
    courseName: requiredText(fields.get("课程"), "graduate_course_missing"),
    location: fields.get("教室"), teacher: fields.get("教师"),
    weeks: parseWeeks(requiredText(fields.get("周次"), "graduate_weeks_missing")),
  };
}

// GMIS emits timetable cells as quoted data inside scripts. Read only string
// literals. Do not evaluate statements, expressions or interpolations.
export function graduateLessons(doc) {
  const unique = new Map();
  for (const script of doc.all("script")) {
    const source = getText(script.raw);
    const cells = [...source.matchAll(/\bgetElementById\(\s*"td_(\d+)_(\d+)"\s*\)/g)];
    for (const [index, cell] of cells.entries()) {
      const block = source.slice(cell.index + cell[0].length, cells[index + 1]?.index);
      const writes = block.matchAll(/\btd\.innerHTML\s*\+=\s*("(?:[^"\\]|\\.)*")\s*;/g);
      let found = false;
      for (const write of writes) {
        let fragment;
        try {
          fragment = JSON.parse(write[1]);
        } catch (err) {
          if (errors.isHostError(err) || errors.isCancelled(err)) throw err;
          throw errors.invalidResponse("graduate_text_invalid");
        }
        const text = loadHtml(fragment).readableText();
        if (!text) continue;
        const lesson = course(text, cell[1]);
        unique.set(JSON.stringify(lesson), lesson);
        found = true;
      }
      if (!found) throw errors.invalidResponse("graduate_cell_changed");
    }
  }
  if (!unique.size) throw errors.invalidResponse("graduate_timetable_missing");
  return [...unique.values()];
}
