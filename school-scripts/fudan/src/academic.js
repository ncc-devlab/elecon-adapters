import { errors } from "@elecon/sdk";
import { getText, loadHtml } from "elecon:html";
import { termKey } from "./term-id.js";

const DAY = 86400000;

function isoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw errors.invalidResponse("semester_date_invalid");
  }
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw errors.invalidResponse("semester_date_invalid");
  }
  return date;
}

function shift(date, days) {
  return new Date(date.getTime() + days * DAY).toISOString().slice(0, 10);
}

// The course-table page supplies a semester array and a separate default
// option. The array order alone does not establish which term is current.
export function mapTerms(semesters, currentId) {
  if (!Array.isArray(semesters) || !semesters.length) throw errors.invalidResponse("semester_list_missing");
  const ids = new Set();
  const items = semesters.map(row => {
    if (!Number.isSafeInteger(row?.id) || row.id <= 0 || typeof row.name !== "string" || !row.name.trim()) {
      throw errors.invalidResponse("semester_invalid");
    }
    const id = String(row.id);
    if (ids.has(id)) throw errors.invalidResponse("semester_duplicate");
    ids.add(id);
    const item = { id, name: row.name.trim() };
    const year = /\b\d{4}-\d{4}\b/.exec(item.name);
    if (year) item.academicYear = year[0];
    for (const key of ["startDate", "endDate"]) {
      if (row[key] == null || row[key] === "") continue;
      isoDate(row[key]);
      item[key] = row[key];
    }
    if (item.startDate && item.endDate && item.startDate > item.endDate) {
      throw errors.invalidResponse("semester_range_invalid");
    }
    return item;
  });
  if (currentId == null) return { items };
  if (!["number", "string"].includes(typeof currentId) || !ids.has(String(currentId))) {
    throw errors.invalidResponse("semester_default_invalid");
  }
  return { currentTerm: String(currentId), items };
}

function courseSlot(activity, week, sundayStart = true) {
  const { startUnit, endUnit, courseName, weekday, weekIndexes, teachers, room, lessonCode } = activity ?? {};
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 ||
      !Number.isSafeInteger(startUnit) || startUnit < 1 || !Number.isSafeInteger(endUnit) || endUnit < startUnit ||
      typeof courseName !== "string" || !courseName.trim() ||
      !Array.isArray(weekIndexes) || !weekIndexes.length ||
      weekIndexes.some(w => !Number.isSafeInteger(w) || w < 1)) {
    throw errors.invalidResponse("course_activity_invalid");
  }
  // JWGL's week begins on Sunday. That day ends the PREVIOUS Monday-based
  // week. The first Sunday precedes Elecon week 1 and is never relabelled.
  const weeks = [...new Set(weekIndexes.map(w => sundayStart && weekday === 7 ? w - 1 : w))]
    .filter(w => w > 0).sort((a, b) => a - b);
  if (!weeks.includes(week)) return null;
  const slot = { start: String(startUnit), end: String(endUnit), courseName: courseName.trim(), weeks };
  if (typeof lessonCode === "string" && lessonCode.trim()) slot.courseId = lessonCode.trim();
  if (typeof room === "string" && room.trim()) slot.room = room.trim();
  if (teachers != null) {
    if (!Array.isArray(teachers) || teachers.some(t => typeof t !== "string")) {
      throw errors.invalidResponse("course_teachers_invalid");
    }
    const names = teachers.map(t => t.trim()).filter(Boolean);
    if (names.length) slot.teacher = names.join("、");
  }
  return slot;
}

// term is a single item from mapTerms. This layer never chooses a term or
// week from the device clock and never infers a bell schedule.
export function mapScheduleWeek(payload, term, week) {
  if (typeof term?.id !== "string" || !term.id.trim() || !Number.isInteger(week) || week < 1 || week > 100) {
    throw errors.invalidInput("schedule_selection_invalid");
  }
  const tables = payload?.studentTableVms;
  if (!Array.isArray(tables) || tables.length !== 1 || !Array.isArray(tables[0]?.activities)) {
    throw errors.invalidResponse("course_table_invalid");
  }
  const result = { term: term.id, week, days: [] };
  if (term.academicYear) result.academicYear = term.academicYear;
  if (term.endDate) result.termEndDate = term.endDate;
  let monday;
  if (term.startDate) {
    const start = isoDate(term.startDate);
    result.termStartDate = term.startDate;
    if (start.getUTCDay() === 0) {
      monday = new Date(start.getTime() + (1 + (week - 1) * 7) * DAY);
      result.teachingWeekStart = shift(monday, 0);
      result.teachingWeekEnd = shift(monday, 6);
      if (term.endDate && result.teachingWeekStart > term.endDate) {
        throw errors.invalidInput("schedule_week_outside_term");
      }
    }
  }
  const days = Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i + 1, slots: [] }));
  for (const activity of tables[0].activities) {
    const slot = courseSlot(activity, week);
    if (!slot) continue;
    const index = activity.weekday - 1;
    if (monday) slot.date = shift(monday, index);
    days[index].slots.push(slot);
  }
  for (const day of days) {
    if (!day.slots.length) continue;
    day.slots.sort((a, b) => Number(a.start) - Number(b.start));
    result.days.push(day);
  }
  return result;
}

const COURSES = "/student/for-std/course-table";

function decodeSemesterArray(literal) {
  // Parse only the JSON literal; no page code is evaluated. Single-quoted JS
  // may contain either bare JSON quotes or escaped double quotes.
  const encoded = literal[0] === '"' ? literal
    : '"' + literal.slice(1, -1).replace(/\\.|"/g, token => {
      if (token === "\\'") return "'";
      return token === '"' ? '\\"' : token;
    }) + '"';
  try {
    return JSON.parse(JSON.parse(encoded));
  } catch (err) {
    if (errors.isHostError(err)) throw err;
    throw errors.invalidResponse("semester_json_invalid");
  }
}

async function loadTerms(client) {
  const doc = loadHtml(await client.text(COURSES));
  const select = doc.one("#allSemesters");
  const current = (select?.one("option[selected]") ?? select?.one("option"))?.attr("value");
  let data;
  for (const script of doc.all("script")) {
    const literal = /\bvar\s+semesters\s*=\s*JSON\.parse\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")\s*\)/.exec(getText(script.raw));
    if (!literal) continue;
    if (data !== undefined) throw errors.invalidResponse("semester_data_ambiguous");
    data = decodeSemesterArray(literal[1]);
  }
  if (!current) throw errors.invalidResponse("semester_default_missing");
  const terms = mapTerms(data, current);
  const sourceIds = new Map();
  for (const item of terms.items) {
    const numericId = item.id;
    const key = termKey(item.name) ?? numericId;
    if (sourceIds.has(key)) throw errors.invalidResponse("semester_key_duplicate");
    sourceIds.set(key, numericId);
    item.id = key;
    if (numericId === current) terms.currentTerm = key;
  }
  return { terms, sourceIds };
}

function selectTerm(terms, term = terms.currentTerm) {
  const item = terms.items.find(t => t.id === term);
  if (!item) throw errors.invalidInput("semester_not_found");
  return item;
}

function currentWeek(term, now) {
  if (!term.startDate || !term.endDate) return undefined;
  const start = isoDate(term.startDate);
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  if (start.getUTCDay() !== 0 || today <= term.startDate || today > term.endDate) return undefined;
  return Math.ceil((isoDate(today) - start) / (7 * DAY));
}

async function termsList(client, { includePast } = {}) {
  const { terms } = await loadTerms(client);
  if (includePast === false) {
    const selected = selectTerm(terms);
    terms.items = terms.items.filter(t => t === selected ||
      (selected.startDate && t.startDate && t.startDate > selected.startDate));
  }
  return terms;
}

async function calendar(client, { term } = {}, ctx) {
  const selected = selectTerm((await loadTerms(client)).terms, term);
  const { id, startDate, endDate } = selected;
  const week = currentWeek(selected, ctx.now());
  return {
    term: id,
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(week ? { currentWeek: week } : {}),
  };
}

function loadCourseTable(client, numericId) {
  return client.json(`${COURSES}/semester/${numericId}/print-data`);
}

async function schedule(client, { term, week } = {}, ctx) {
  if (week !== undefined && (!Number.isInteger(week) || week < 1 || week > 100)) {
    throw errors.invalidInput("schedule_week_invalid");
  }
  const { terms, sourceIds } = await loadTerms(client);
  const selected = selectTerm(terms, term);
  const target = week ?? currentWeek(selected, ctx.now());
  if (!target) throw errors.inputUnavailable("schedule_week_required");
  const table = await loadCourseTable(client, sourceIds.get(selected.id));
  return { ...mapScheduleWeek(table, selected, target), timeZone: "Asia/Shanghai" };
}

function examTime(date, time) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw errors.invalidResponse("exam_time_invalid");
  return new Date(`${date}T${time}:00+08:00`).toISOString().replace(".000Z", "Z");
}

function parseExams(html, term) {
  const bodies = loadHtml(html).all("table.exam-table tbody");
  if (!bodies.length) throw errors.invalidResponse("exam_table_missing");
  const items = [];
  for (const body of bodies) {
    for (const row of body.children("tr:not(.tr-empty)")) {
      const cells = row.children("td");
      if (cells.length < 4) throw errors.invalidResponse("exam_columns_invalid");
      const course = cells[0].all("span:not(.tag-span)").map(span => span.text().trim());
      const raw = cells[1].one("div.time")?.text().trim() ?? "";
      const match = /^(\d{4}-\d\d-\d\d)(?:\s+(\d\d:\d\d)(?:\s*~\s*(\d\d:\d\d))?)?$/.exec(raw);
      if (!course[0] || !match) throw errors.invalidResponse("exam_row_invalid");
      const [, date, start, end] = match;
      isoDate(date);
      if (date < term.startDate || date > term.endDate) continue;
      const item = { courseName: course[0] };
      if (course[1]) item.courseId = course[1];
      const type = cells[0].one(".tag-span")?.text().trim();
      if (type) item.examType = type;
      if (start) item.examAt = examTime(date, start);
      if (end) {
        item.examEndAt = examTime(date, end);
        if (item.examEndAt <= item.examAt) throw errors.invalidResponse("exam_time_order");
      }
      const venue = cells[2].all("span");
      for (const [i, key] of ["campus", "building", "room", "seat"].entries()) {
        const value = venue[i]?.text().trim();
        if (value) item[key] = value;
      }
      items.push(item);
    }
  }
  return { term: term.id, items };
}

async function exams(client, { term } = {}) {
  const { terms, sourceIds } = await loadTerms(client);
  const selected = selectTerm(terms, term);
  if (!selected.startDate || !selected.endDate) throw errors.invalidResponse("exam_term_dates_missing");
  // Only the current account's own table determines the endpoint. Neither
  // the learner key nor the request URL is persisted or included in output.
  const data = await loadCourseTable(client, sourceIds.get(terms.currentTerm));
  const tables = data?.studentTableVms;
  if (!Array.isArray(tables) || tables.length !== 1 ||
      !Number.isSafeInteger(tables[0]?.id) || tables[0].id <= 0) {
    throw errors.invalidResponse("exam_table_owner_missing");
  }
  const html = await client.text(`/student/for-std/exam-arrange/info/${tables[0].id}`);
  return parseExams(html, selected);
}

export const academicPortal = {
  id: "academic",
  namespace: "fudan.auth",
  name: "本科教务",
  entry: "https://fdjwgl.fudan.edu.cn" + COURSES,
  loginOrigins: ["https://uis.fudan.edu.cn", "https://id.fudan.edu.cn"],
  async verify(client) {
    await loadTerms(client);
    return true;
  },
  read: {
    "term.list": termsList,
    "calendar.academic": calendar,
    "schedule.week": schedule,
    "exam.list": exams,
  },
};

// DanXi's graduate timetable transport is HTTP-only. Keep this conversion
// offline until an HTTPS entry and a reliable academic calendar are known.
export function mapGraduateSchedule(payload, term, week) {
  if (typeof term !== "string" || !term.trim() || !Number.isInteger(week) || week < 1 || week > 100) {
    throw errors.invalidInput("schedule_selection_invalid");
  }
  if (!Array.isArray(payload?.results)) throw errors.invalidResponse("graduate_courses_missing");
  const days = Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i + 1, slots: [] }));
  for (const row of payload.results) {
    if (typeof row?.ZCBH !== "string" || !/^[01]+$/.test(row.ZCBH)) {
      throw errors.invalidResponse("graduate_week_mask_invalid");
    }
    const weeks = [];
    for (let i = 0; i < row.ZCBH.length; i++) if (row.ZCBH[i] === "1") weeks.push(i + 1);
    const slot = courseSlot({
      weekday: row.XQ, startUnit: row.KSJCDM, endUnit: row.KSJCDM, weekIndexes: weeks,
      courseName: row.KCMC, room: row.JASMC, teachers: row.JSXM == null ? [] : [row.JSXM],
    }, week, false);
    if (slot) days[row.XQ - 1].slots.push(slot);
  }
  for (const day of days) day.slots.sort((a, b) => Number(a.start) - Number(b.start));
  return { term, week, days: days.filter(day => day.slots.length) };
}
