import { defineDataset, defineSetting, errors } from "@elecon/sdk";
import { loadHtml } from "elecon:html";
import { termList, calendarAcademic } from "./academic.js";
import { isGradeTerm, parseTranscript } from "./grades.js";
import { readSchedule } from "./schedule.js";

// Fixed public client routes through the school's HTTPS portal. These paths
// identify services, not users. No user-supplied host, redirect or proxy path.
export const PORTAL = "https://webvpn.tsinghua.edu.cn";
const LEARN = PORTAL + "/https/77726476706e69737468656265737421fcf2408e297e7c4377068ea48d546d30ca8cc97bcc";
const ACADEMIC = PORTAL + "/http/77726476706e69737468656265737421eaff4b8b69336153301c9aa596522b20bc86e6e559a9b290";
const LEARN_HOME = LEARN + "/f/wlxt/index/course/student/index";
const SEMESTERS = LEARN + "/b/kc/zhjw_v_code_xnxq/getCurrentAndNextSemester";
const GRADES = ACADEMIC + "/cj.cjCjbAll.do";
const SCHEDULE = ACADEMIC + "/jxmh_out.do";
const SECONDARY = ACADEMIC + "/portal3rd.do?m=bks_ejkbSearch";
const SELECTION = PORTAL + "/https/77726476706e69737468656265737421eaff4b8b3f3b2653770bc7b88b5c2d320506b1aec738590a49ba";
const summerPage = graduate => SELECTION + (graduate ? "/xkYjs.vxkYjsXkbBs.do" : "/xkBks.vxkBksXkbBs.do");
export function cookieUrls(graduate) {
  return [LEARN_HOME, SEMESTERS, GRADES, SCHEDULE, summerPage(graduate), ...(graduate ? [] : [SECONDARY])];
}

export const preferences = defineDataset({ id: "schedule_prefs", kind: "storage", maxEntries: 1, maxBytes: 1024 });
export const secondaryTerm = defineSetting({
  id: "secondary_term", dataset: preferences, kind: "text", maxBytes: 32,
  label: { zh: "二级课表学期" },
  description: { zh: "需要合并二级课表时填写当前学期代码，例如 2026-2027-1。留空只读取主课表。" },
});

async function readPage(client, url) {
  const body = await client.text(url);
  if (body.trimStart().startsWith("<")) {
    const doc = loadHtml(body);
    if (doc.one("title")?.text().trim() === "清华大学WebVPN" || doc.has('input[type="password"]')) {
      throw client.authRequired();
    }
    if (/系统维护中|安全校验中|under maintenance/i.test(doc.one("title")?.text() ?? "")) {
      throw errors.unavailable({ reason: "thu_academic_maintenance" });
    }
  }
  if (body.includes("用户登陆超时或访问内容不存在")) throw client.authRequired();
  return body;
}

async function readTerms(client) {
  const html = await readPage(client, LEARN_HOME);
  // The course page supplies the parameter for this single same-service GET.
  const formValue = /(?:[?&]|&amp;)_csrf=([\w-]{1,256})(?![\w-])/.exec(html)?.[1];
  if (!formValue) throw errors.invalidResponse("thu_calendar_page_changed");
  const body = await readPage(client, SEMESTERS + "?_csrf=" + encodeURIComponent(formValue));
  try {
    return JSON.parse(body);
  } catch {
    throw errors.invalidResponse("thu_calendar_json_invalid");
  }
}

export async function verifyAcademic(client) {
  termList(await readTerms(client));
  return true;
}

function validateTerm(term) {
  if (term !== undefined && (typeof term !== "string" || !/^[\w-]{1,64}$/.test(term))) {
    throw errors.invalidInput("thu_term_invalid");
  }
}

export function academicReaders(graduate) {
  async function report(client) {
    const query = graduate ? "m=yjs_cjdcx&cjdlx=zw" : "m=bks_cjdcx&cjdlx=zw&flag=di1";
    const html = await readPage(client, GRADES + "?" + query);
    return parseTranscript(html, graduate);
  }

  return {
    async "term.list"(client, params = {}) {
      if (params.includePast !== undefined && typeof params.includePast !== "boolean") {
        throw errors.invalidInput("thu_include_past_invalid");
      }
      const result = termList(await readTerms(client));
      if (params.includePast) {
        const known = new Set(result.items.map(item => item.id));
        for (const { term, label } of await report(client)) {
          if (known.has(term) || term >= result.currentTerm) continue;
          result.items.push({ id: term, name: label });
          known.add(term);
        }
      }
      return result;
    },

    async "calendar.academic"(client, _params, ctx) {
      return calendarAcademic(await readTerms(client), ctx.now());
    },

    async "schedule.week"(client, params = {}, ctx) {
      validateTerm(params.term);
      if (params.week !== undefined && (!Number.isInteger(params.week) || params.week < 1 || params.week > 100)) {
        throw errors.invalidInput("thu_week_invalid");
      }
      const { items, currentTerm } = termList(await readTerms(client));
      const term = items.find(item => item.id === (params.term ?? currentTerm));
      if (!term) throw errors.invalidInput("thu_schedule_term_unavailable");
      const sources = { primary: query => readPage(client, SCHEDULE + "?" + query) };
      if (term.id.endsWith("-3")) {
        const query = new URLSearchParams({ m: "kbSearch", p_xnxq: term.id, pathContent: "一级课表" });
        sources.grid = () => readPage(client, summerPage(graduate) + "?" + query);
      } else if (!graduate && term.id === currentTerm) {
        // The secondary endpoint has no semester argument, so never reuse
        // a previous semester's configuration or combine it with a future one.
        const configured = (await secondaryTerm.get(ctx))?.trim();
        if (configured && !isGradeTerm(configured)) throw errors.configRequired({ setting: secondaryTerm });
        if (configured === term.id) sources.grid = () => readPage(client, SECONDARY);
      }
      return readSchedule(sources, term, graduate, params.week, ctx.now());
    },

    async "grades.list"(client, params = {}) {
      validateTerm(params.term);
      if (params.filters !== undefined && (!params.filters || typeof params.filters !== "object" ||
          Array.isArray(params.filters) || Object.keys(params.filters).length)) {
        throw errors.invalidInput("thu_grade_filters_invalid");
      }
      const term = params.term ?? termList(await readTerms(client)).currentTerm;
      if (!isGradeTerm(term)) {
        if (params.term !== undefined) throw errors.invalidInput("thu_term_invalid");
        throw errors.invalidResponse("thu_grade_term_invalid");
      }
      const rows = await report(client);
      return { term, items: rows.filter(row => row.term === term).map(row => row.item) };
    },
  };
}
