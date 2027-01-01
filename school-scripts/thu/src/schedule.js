import { errors } from "@elecon/sdk";
import { DAY, midnight } from "./academic.js";
import { gridEvents } from "./course-grid.js";

// THU's fourteen 45-minute periods. Non-standard event times stay as wall times.
const STARTS = [
  "08:00", "08:50", "09:50", "10:40", "11:30", "13:30", "14:20",
  "15:20", "16:10", "17:05", "17:55", "19:20", "20:10", "21:00",
];
const SEGMENTS = STARTS.map((timeStart, i) => ({
  label: String(i + 1), timeStart,
  timeEnd: new Date(Date.parse(`2000-01-01T${timeStart}:00Z`) + 45 * 60000).toISOString().slice(11, 16),
}));

function date(day) {
  return new Date(day).toISOString().slice(0, 10);
}

function clock(value) {
  const match = typeof value === "string" && /^([01]?\d|2[0-3])[:：]([0-5]\d)(?:[:：]00)?$/.exec(value.trim());
  if (!match) throw errors.invalidResponse("thu_schedule_time_invalid");
  return match[1].padStart(2, "0") + ":" + match[2];
}

function minutes(time) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

function primaryRows(body) {
  // Strictly decode the JSON callback argument. Never evaluate the response.
  const callback = /^m\s*\(([\s\S]*)\)\s*;?$/.exec(body.trim());
  if (!callback) throw errors.invalidResponse("thu_schedule_callback_invalid");
  let rows;
  try {
    rows = JSON.parse(callback[1]);
  } catch {
    throw errors.invalidResponse("thu_schedule_json_invalid");
  }
  if (!Array.isArray(rows)) throw errors.invalidResponse("thu_schedule_rows_invalid");
  return rows;
}

function collect(groups, row, from, to) {
  const day = midnight(row?.nq);
  const courseName = typeof row.nr === "string" ? row.nr.trim() : "";
  const location = typeof row.dd === "string" ? row.dd.trim() : "";
  const category = typeof row.fl === "string" ? row.fl.trim() : "";
  if (!courseName || day < from || day > to) throw errors.invalidResponse("thu_schedule_row_invalid");
  if (category === "个人日历") return;
  const timeStart = clock(row.kssj);
  const timeEnd = clock(row.jssj);
  if (timeStart >= timeEnd) throw errors.invalidResponse("thu_schedule_time_invalid");
  const slot = { date: row.nq, courseName, timeStart, timeEnd };
  if (location) slot.location = location;
  if (category) slot.courseNature = category;
  const key = JSON.stringify([row.nq, courseName, location, category]);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(slot);
}

function merge(slots) {
  const merged = [];
  const seen = new Set();
  slots.sort((a, b) => minutes(a.timeStart) - minutes(b.timeStart));
  for (const slot of slots) {
    const key = slot.timeStart + "-" + slot.timeEnd;
    if (seen.has(key)) continue;
    seen.add(key);
    const last = merged.at(-1);
    const gap = last ? minutes(slot.timeStart) - minutes(last.timeEnd) : Infinity;
    if (gap >= 0 && gap <= 15) last.timeEnd = slot.timeEnd;
    else merged.push(slot);
  }
  return merged;
}

export async function readSchedule({ primary, grid }, term, graduate, requestedWeek, nowMs) {
  const first = midnight(term.startDate);
  const end = midnight(term.endDate);
  const count = term.teachingWeeks;
  // At most twelve three-week reads per invocation, plus calendar retrieval.
  if (count > 36) throw errors.invalidResponse("thu_schedule_span_invalid");
  const today = Math.floor((nowMs + 8 * 3600000) / DAY) * DAY;
  const current = Math.floor((today - first) / (7 * DAY)) + 1;
  const week = requestedWeek ?? Math.max(1, Math.min(count, current));
  if (!Number.isInteger(week) || week < 1 || week > count) throw errors.invalidInput("thu_week_invalid");
  const groups = new Map();
  const mode = graduate ? "yjs_jxrl_all" : "bks_jxrl_all";
  const summer = term.id.endsWith("-3");
  for (let from = first; !summer && from <= end; from += 21 * DAY) {
    const to = Math.min(end, from + 20 * DAY);
    const query = new URLSearchParams({
      m: mode, p_start_date: date(from).replaceAll("-", ""),
      p_end_date: date(to).replaceAll("-", ""), jsoncallback: "m",
    });
    const body = await primary(query.toString());
    for (const row of primaryRows(body)) collect(groups, row, from, to);
  }
  if (summer || grid) {
    const html = await grid();
    if (html.includes("needCaptcha")) {
      throw errors.business("thu_course_verification", "请在校方网页完成选课系统验证后重试");
    }
    for (const row of gridEvents(html, term, summer)) collect(groups, row, first, end);
  }

  const termWeeks = Array.from({ length: count }, (_, index) => ({
    week: index + 1,
    teachingWeekStart: date(first + index * 7 * DAY),
    teachingWeekEnd: date(first + (index * 7 + 6) * DAY),
    days: Array.from({ length: 7 }, (_, day) => ({ dayOfWeek: day + 1, slots: [] })),
  }));
  for (const group of groups.values()) {
    const offset = (midnight(group[0].date) - first) / DAY;
    const block = termWeeks[Math.floor(offset / 7)];
    for (const slot of merge(group)) {
      slot.start = SEGMENTS.find(period => period.timeStart === slot.timeStart)?.label ?? slot.timeStart;
      slot.end = SEGMENTS.find(period => period.timeEnd === slot.timeEnd)?.label ?? slot.timeEnd;
      slot.weeks = [block.week];
      block.days[offset % 7].slots.push(slot);
    }
  }
  for (const block of termWeeks) {
    for (const day of block.days) {
      day.slots.sort((a, b) => minutes(a.timeStart) - minutes(b.timeStart));
    }
  }
  return {
    term: term.id, termStartDate: term.startDate, termEndDate: term.endDate,
    timeZone: "Asia/Shanghai",
    sourceSystem: summer ? "清华大学选课系统（一级课表）" :
      grid ? "清华大学教学日历（含二级课表）" : "清华大学教学日历（主课表）",
    ...termWeeks[week - 1], termWeeks, timeSegments: SEGMENTS,
  };
}
