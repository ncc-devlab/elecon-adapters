import { defineDataset, defineSetting, errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";
import { calendar, termCode, termList, validateWeek } from "./academic.js";
import { graduateGrades } from "./grades.js";
import { graduateLessons, graduateTerms } from "./graduate-schedule.js";
import { weeklySchedule } from "./schedule.js";

export const GRADUATE_ENTRY = "https://gmis.xjtu.edu.cn/pyxx/pygl/xskbcx";
export const GRADUATE_GRADES = "https://gmis.xjtu.edu.cn/pyxx/pygl/xscjcx/index";

export const preferences = defineDataset({ id: "schedule_prefs", kind: "storage", maxEntries: 1, maxBytes: 1024 });
export const termStart = defineSetting({
  id: "term_start",
  dataset: preferences,
  kind: "text",
  label: { zh: "研究生学期和开学日期" },
  description: { zh: "按教务处校历填写学期代码和第一周起始日，例如 2026-2027-1 2026-09-07。指定周次查询时可以留空。" },
  maxBytes: 64,
});

async function currentSchedule(client) {
  const doc = loadHtml(await client.text(GRADUATE_ENTRY));
  return { doc, ...graduateTerms(doc) };
}

// The former public calendar endpoint no longer provides term dates. A
// date entered for a previous semester must never affect the current one.
async function graduateDates(ctx, term, week) {
  const value = (await termStart.get(ctx))?.trim() ?? "";
  const match = /^(\d{4}-\d{4}-[12])\s+(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (match?.[1] === term) {
    const expectedYear = term.endsWith("-1") ? term.slice(0, 4) : term.slice(5, 9);
    const date = new Date(match[2] + "T00:00:00Z");
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === match[2]
        && match[2].startsWith(expectedYear)) {
      return calendar(ctx, term, match[2]);
    }
  }
  if (week !== undefined) return { term };
  throw errors.configRequired({ setting: termStart });
}

export async function verifyGraduate(client) {
  await currentSchedule(client);
  return true;
}

export const graduateReads = {
  async "term.list"(client, params) {
    const { currentTerm, terms } = await currentSchedule(client);
    return termList(currentTerm, terms, params.includePast);
  },

  async "schedule.week"(client, params, ctx) {
    validateWeek(params.week);
    if (params.term !== undefined) termCode(params.term);
    const current = await currentSchedule(client);
    const term = params.term ?? current.currentTerm;
    const option = current.terms.find((item) => item.id === term);
    if (!option) throw errors.invalidInput("graduate_term_unsupported");
    const dates = await graduateDates(ctx, term, params.week);
    let doc = current.doc;
    if (term !== current.currentTerm) {
      doc = loadHtml(await client.text(GRADUATE_ENTRY + "/index/" + encodeURIComponent(option.value)));
      if (graduateTerms(doc).currentTerm !== term) throw errors.invalidResponse("graduate_term_mismatch");
    }
    return weeklySchedule(dates, params.week, graduateLessons(doc));
  },

  async "grades.list"(client, params) {
    if ((params.term !== undefined && params.term !== "all") || (params.filters && Object.keys(params.filters).length)) {
      throw errors.invalidInput("graduate_grades_all_terms_only");
    }
    return graduateGrades(await client.text(GRADUATE_GRADES));
  },
};
