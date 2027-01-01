import { errors } from "@elecon/sdk";
import { requiredText } from "./academic.js";

// Campus period starts, in minutes after midnight. Summer afternoon/evening
// classes start half an hour later. A week can straddle the seasonal change.
const PERIODS = [480, 540, 610, 670, 840, 900, 970, 1030, 1150, 1210, 1270];

function clock(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

function segments(date) {
  const month = Number(date.slice(5, 7));
  return PERIODS.map((start, index) => {
    const time = start + (index >= 4 && month >= 5 && month <= 9 ? 30 : 0);
    return { label: String(index + 1), timeStart: clock(time), timeEnd: clock(time + 50) };
  });
}

function shift(date, days) {
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

function period(value, max) {
  if ((typeof value !== "number" && typeof value !== "string") ||
      !/^\d{1,2}$/.test(String(value)) || Number(value) < 1 || Number(value) > max) {
    throw errors.invalidResponse("schedule_period_invalid");
  }
  return Number(value);
}

function validateLesson(lesson) {
  const day = period(lesson.day, 7);
  const start = period(lesson.start, PERIODS.length);
  const end = period(lesson.end, PERIODS.length);
  if (end < start) throw errors.invalidResponse("schedule_period_reversed");
  const courseName = requiredText(lesson.courseName, "schedule_course_missing");
  return { day, start, end, courseName };
}

export function undergraduateLessons(rows, term) {
  return rows.map((row) => {
    if (row?.XNXQDM !== term) throw errors.invalidResponse("schedule_term_mismatch");
    const mask = row.SKZC;
    if (typeof mask !== "string" || !/^[01]{1,100}$/.test(mask)) {
      throw errors.invalidResponse("schedule_week_mask_invalid");
    }
    const weeks = [];
    for (let i = 0; i < mask.length; i++) if (mask[i] === "1") weeks.push(i + 1);
    const checked = validateLesson({ day: row.SKXQ, start: row.KSJC, end: row.JSJC, courseName: row.KCM });
    return { ...checked, weeks, teacher: row.SKJS, location: row.JASMC };
  });
}

export function weeklySchedule({ term, startDate, currentWeek }, requestedWeek, lessons) {
  const week = requestedWeek ?? currentWeek;
  if (!week) throw errors.unavailable({ reason: "current_week_unavailable" });
  const days = Array.from({ length: 7 }, (_, index) => ({ dayOfWeek: index + 1, slots: [] }));
  const output = { term, academicYear: term.slice(0, 9), week, days, timeZone: "Asia/Shanghai" };
  if (startDate) {
    output.termStartDate = startDate;
    output.teachingWeekStart = shift(startDate, 7 * (week - 1));
    output.teachingWeekEnd = shift(output.teachingWeekStart, 6);
    const first = segments(output.teachingWeekStart);
    if (first[4].timeStart === segments(output.teachingWeekEnd)[4].timeStart) output.timeSegments = first;
  }
  for (const lesson of lessons) {
    const { day, start, end, courseName } = validateLesson(lesson);
    if (!lesson.weeks.includes(week)) continue;
    const slot = { courseName, start: String(start), end: String(end), weeks: lesson.weeks };
    for (const key of ["teacher", "location"]) {
      if (lesson[key] != null && typeof lesson[key] !== "string") throw errors.invalidResponse("schedule_field_invalid");
      if (lesson[key]?.trim()) slot[key] = lesson[key].trim();
    }
    if (startDate) {
      const first = output.teachingWeekStart;
      const weekday = new Date(first + "T00:00:00Z").getUTCDay() || 7;
      slot.date = shift(first, (day - weekday + 7) % 7);
      const times = output.timeSegments ?? segments(slot.date);
      slot.timeStart = times[start - 1].timeStart;
      slot.timeEnd = times[end - 1].timeEnd;
    }
    days[day - 1].slots.push(slot);
  }
  for (const day of days) day.slots.sort((a, b) => Number(a.start) - Number(b.start));
  return output;
}
