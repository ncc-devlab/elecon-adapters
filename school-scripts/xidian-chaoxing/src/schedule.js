// biome-ignore-all lint/suspicious/noControlCharactersInRegex: Reject control characters in remote text.
/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// xyt.learning's schedule card uses this Chaoxing endpoint. Independent
// implementation of documented protocol facts; no portal/GPL code is bundled.

import { md5 } from "../../xidian/src/md5.js";
import { remoteId, requireParams, serviceClient, serviceError } from "../../xidian/src/service_session.js";
import { ORIGINS } from "./account.js";

const ORIGIN = "https://kb.chaoxing.com";
const DAY = 86400000;
const OFFSET = 8 * 3600000;
const invalid = () => {
  throw serviceError();
};
const integer = (value, min, max) => {
  if (!/^[0-9]+$/.test(String(value))) return invalid();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) return invalid();
  return number;
};
function text(value, required = false) {
  if (value == null || value === "") {
    if (required) return invalid();
    return undefined;
  }
  if (typeof value !== "string" || value.length > 512 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    return invalid();
  const result = value.trim().replace(/\s+/g, " ");
  if (required && !result) return invalid();
  return result || undefined;
}
const date = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const weekday = (day) => ((day + 3) % 7) + 1;
function dateDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return invalid();
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || date(time / DAY) !== value) return invalid();
  return time / DAY;
}

// Opaque source-local term, not an ehall semester number or season mapping.
function query(params) {
  requireParams(params, ["term", "week", "configure"]);
  if (params.configure !== undefined && params.configure !== true)
    throw serviceError("input_invalid_request");
  let year, semester;
  if (params.term !== undefined) {
    const match = typeof params.term === "string" && /^xyt:(20\d{2}):([123])$/.exec(params.term);
    if (!match || params.week === undefined) throw serviceError("input_invalid_request");
    [, year, semester] = match;
  }
  if (params.week !== undefined && (!Number.isInteger(params.week) || params.week < 1 || params.week > 60))
    throw serviceError("input_invalid_request");
  return { year, semester, week: params.week };
}

function teachingWeeks(value) {
  if (value == null || value === "") return undefined;
  if (Array.isArray(value)) {
    if (!value.length || value.length > 60) return invalid();
    return [...new Set(value.map((item) => integer(item, 1, 60)))].sort((a, b) => a - b);
  }
  if (typeof value !== "string" && typeof value !== "number") return invalid();
  const source = String(value);
  if (source.length > 512 || !/^\d+(?:-\d+)?(?:[,，]\d+(?:-\d+)?)*$/.test(source)) return invalid();
  const values = new Set();
  for (const part of source.split(/[,，]/)) {
    const [begin, last = begin] = part.split("-");
    const start = integer(begin, 1, 60),
      end = integer(last, start, 60);
    for (let week = start; week <= end; week++) values.add(week);
  }
  return [...values].sort((a, b) => a - b);
}

// The source supplies school-local wall clocks. Missing/invalid configuration
// remains unknown: do not borrow ehall's timetable or infer from a start time.
function timeSegments(value) {
  if (!Array.isArray(value) || !value.length || value.length > 24) return undefined;
  const result = [];
  let previousEnd = "00:00";
  // The H5 response can end with unused empty periods. Remove only that tail:
  // filtering interior holes would move all later section numbers.
  let count = value.length;
  while (count > 0 && value[count - 1] === "") count--;
  for (const [index, item] of value.slice(0, count).entries()) {
    const match =
      typeof item === "string" && /^((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(item);
    if (!match || match[1] >= match[2] || match[1] < previousEnd) return undefined;
    result.push({ label: String(index + 1), timeStart: match[1], timeEnd: match[2] });
    previousEnd = match[2];
  }
  return result.length ? result : undefined;
}

function scheduleTimes(curriculum, week) {
  // Protocol selection verified against the public H5 on 2026-11-11. Select
  // the requested week, not currentWeek (which is not a query echo).
  let config = curriculum;
  const weekly = curriculum.weeksLessonTimeConfigArray;
  const campuses = curriculum.campusLessonTimeConfigArray;
  if ((weekly != null && !Array.isArray(weekly)) || (campuses != null && !Array.isArray(campuses)))
    return undefined;
  if (weekly?.length) {
    if (weekly.length > 60) return undefined;
    const matches = weekly.filter(
      (item) => typeof item?.weeks === "string" && item.weeks.split(",").includes(String(week)),
    );
    if (matches.length !== 1) return undefined;
    config = { ...matches[0], lessonTimeConfigArray: matches[0].timeConfig };
  } else if (campuses?.length) {
    if (campuses.length > 32) return undefined;
    let selected;
    try {
      const extend =
        typeof curriculum.extend === "string" && curriculum.extend.length <= 4096
          ? JSON.parse(curriculum.extend)
          : null;
      selected = extend?.currentCampusId;
    } catch {
      return undefined;
    }
    const matches =
      selected == null
        ? campuses.length === 1
          ? campuses
          : []
        : campuses.filter(
            (item) =>
              typeof item?.name === "string" && item.name.length <= 512 && md5(item.name) === selected,
          );
    if (matches.length !== 1) return undefined;
    config = { ...matches[0], lessonTimeConfigArray: matches[0].timeConfig };
  } else if (curriculum.opType != null && ![0, 1, "0", "1"].includes(curriculum.opType)) {
    return undefined;
  }
  // Nonzero morning offset has conflicting H5 branches; preserve unknown.
  if (config.earlyMorningSection != null && ![0, "0"].includes(config.earlyMorningSection)) return undefined;
  return timeSegments(config.lessonTimeConfigArray);
}

export function normalizeSchedule(value, requested, accountId, now) {
  const data = value?.data,
    curriculum = data?.curriculum;
  if (
    value?.result !== 1 ||
    !curriculum ||
    !Array.isArray(data.lessonArray) ||
    data.lessonArray.length > 2000
  )
    return invalid();
  // This is the authenticated schedule owner's PUID, never a school student ID.
  if (remoteId(curriculum.puid) !== accountId) throw serviceError("authentication_required");
  const year = String(integer(curriculum.schoolYear, 2000, 2099));
  const semester = String(integer(curriculum.semester, 1, 3));
  // Device evidence: currentWeek/realCurrentWeek remain the school's current
  // week when getMyLessons?week selects another week. They are not query echoes.
  const currentWeek = integer(curriculum.currentWeek, 1, 60);
  const week = requested.week ?? currentWeek;
  if (requested.year && (year !== requested.year || semester !== requested.semester)) return invalid();
  if (curriculum.maxWeek !== undefined && week > integer(curriculum.maxWeek, 1, 60)) return invalid();
  const timestamp = curriculum.firstWeekDate;
  if (
    !Number.isSafeInteger(timestamp) ||
    timestamp < Date.UTC(2000, 0, 1) ||
    timestamp > Date.UTC(2100, 0, 1)
  )
    return invalid();
  // The documented timestamp denotes midnight in Asia/Shanghai and Monday.
  if ((timestamp + OFFSET) % DAY !== 0) return invalid();
  const firstDay = (timestamp + OFFSET) / DAY;
  if (weekday(firstDay) !== 1) return invalid();
  const startDay = firstDay + (week - 1) * 7;
  const today = Math.floor((now + OFFSET) / DAY);
  if (requested.week === undefined && (today < startDay || today >= startDay + 7)) return invalid();
  const segments = scheduleTimes(curriculum, week);
  const days = Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i + 1, slots: [] }));
  for (const row of data.lessonArray) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return invalid();
    if (row.role !== undefined && row.role !== 4 && row.role !== "4") return invalid();
    const day = integer(row.dayOfWeek, 1, 7);
    const start = integer(row.beginNumber, 1, 24),
      end = start + integer(row.length, 1, 24) - 1;
    if (end > 24) return invalid();
    const slotDay = startDay + day - 1;
    if (row.wholeDay !== undefined && dateDay(row.wholeDay) !== slotDay) return invalid();
    const weeks = teachingWeeks(row.weeks);
    if (weeks && !weeks.includes(week)) return invalid();
    // An explicit week may not relocate a record with no source date/week
    // evidence. The successful endpoint may legitimately return an empty week.
    if (requested.week !== undefined && row.wholeDay === undefined && !weeks) return invalid();
    const slot = {
      start: String(start),
      end: String(end),
      courseName: text(row.name, true),
      date: date(slotDay),
    };
    // courseNo is the academic course number; courseId/classId are separate
    // Chaoxing learning entities and must not substitute for it.
    for (const [key, field] of [
      ["courseId", "courseNo"],
      ["classNo", "classNo"],
      ["group", "className"],
      ["teacher", "teacherName"],
      ["location", "location"],
    ]) {
      const content = text(row[field]);
      if (content !== undefined) slot[key] = content;
    }
    if (weeks) slot.weeks = weeks;
    if (segments?.[start - 1] && segments?.[end - 1]) {
      slot.timeStart = segments[start - 1].timeStart;
      slot.timeEnd = segments[end - 1].timeEnd;
    }
    // No changeType=none: this endpoint does not prove change/cancellation
    // completeness. No merging, deduplication, or cross-source ID reconciliation.
    days[day - 1].slots.push(slot);
  }
  for (const day of days) day.slots.sort((a, b) => Number(a.start) - Number(b.start));
  return {
    term: `xyt:${year}:${semester}`,
    academicYear: year,
    week,
    // Query candidates come from this school's response, never a host default.
    // Missing maxWeek gives no automatic candidates and no completeness claim.
    ...(curriculum.maxWeek !== undefined
      ? { queryableWeeks: Array.from({ length: integer(curriculum.maxWeek, 1, 60) }, (_, i) => i + 1) }
      : {}),
    termStartDate: date(firstDay),
    teachingWeekStart: date(startDay),
    teachingWeekEnd: date(startDay + 6),
    timeZone: "Asia/Shanghai",
    sourceSystem: "学在西电 · 超星周课表（试用；调停补课同步未核验）",
    days,
    ...(segments ? { timeSegments: segments } : {}),
  };
}

export async function scheduleWeek(ctx, params = {}) {
  const requested = query(params);
  const client = await serviceClient(
    {
      ...ctx,
      fetch: async (url, init) => {
        const response = await ctx.fetch(url, init);
        if (response.status === 401) throw serviceError("authentication_required");
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get("location") || "";
          if (/^https:\/\/passport2\.chaoxing\.com\/(?:login|fanyalogin)(?:[/?#]|$)/.test(location))
            throw serviceError("authentication_required");
          throw serviceError();
        }
        return response;
      },
    },
    { id: "chaoxing", name: "学习通", origins: [...ORIGINS, ORIGIN] },
  );
  if (!client.accountId) throw serviceError("authentication_required");
  const url =
    `${ORIGIN}/curriculum/getMyLessons?role=4` +
    (requested.year ? `&schoolYear=${requested.year}&semester=${requested.semester}` : "") +
    (requested.week !== undefined ? `&week=${requested.week}` : "");
  const response = await client.request(url, { headers: { Referer: `${ORIGIN}/` }, redirect: "error" });
  if (!response.ok) throw serviceError();
  let value;
  try {
    value = JSON.parse(await response.text());
  } catch {
    throw serviceError();
  }
  return normalizeSchedule(value, requested, client.accountId, ctx.now());
}
