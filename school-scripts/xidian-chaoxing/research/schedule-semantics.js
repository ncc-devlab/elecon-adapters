/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Research-only in-memory comparison. Every output key is fixed and every leaf
// is a count/0-or-1 flag; no record value, identifier, date or hash leaves here.
const DAY = 86400000;
const normalized = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const integer = (value, max) => {
  if (!/^[0-9]+$/.test(String(value))) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= max ? number : null;
};
function dateDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date.getTime() / DAY
    : null;
}
function timestampDay(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 8640000000000000
    ? Math.floor((value + 8 * 3600000) / DAY)
    : null;
}
const weekday = (day) => ((day + 3) % 7) + 1;

export function includesWeek(value, week, bitmap = false) {
  if (Array.isArray(value)) {
    if (!value.every((item) => integer(item, 60) != null)) return null;
    return value.some((item) => Number(item) === week);
  }
  if (typeof value !== "string" && typeof value !== "number") return null;
  const input = String(value);
  if (bitmap && /^[01]+$/.test(input)) return input.length <= 100 ? input[week - 1] === "1" : null;
  const odd = input.includes("单"),
    even = input.includes("双");
  const clean = input.replace(/第|周|[()（）]|单|双|\s/g, "");
  if (!/^\d+(?:[-~～]\d+)?(?:[,，、;；]\d+(?:[-~～]\d+)?)*$/.test(clean)) return null;
  let found = false;
  for (const piece of clean.split(/[,，、;；]/)) {
    const range = piece.split(/[-~～]/);
    const start = integer(range[0], 60),
      end = integer(range[1] ?? range[0], 60);
    if (start == null || end == null || end < start) return null;
    if (week >= start && week <= end && (!odd || week % 2 === 1) && (!even || week % 2 === 0)) found = true;
  }
  return found;
}

function statusCounts(rows) {
  const result = { none: 0, canceled: 0, modified: 0, rescheduled: 0, makeup: 0, unknown: 0 };
  for (const row of rows) {
    if (row.status === "none") result.none++;
    else if (["canceled", "cancelled"].includes(row.status)) result.canceled++;
    else if (["rescheduled", "makeup"].includes(row.status)) {
      result.modified++;
      result[row.status]++;
    } else result.unknown++;
  }
  return result;
}
function normalize(row, kind, day) {
  const start = integer(kind === "current" ? row.start : row.beginNumber, 24);
  const length = integer(row.length, 24);
  const end =
    kind === "current" ? integer(row.end, 24) : start != null && length != null ? start + length - 1 : null;
  return {
    name: normalized(kind === "current" ? row.courseName : row.name),
    courseId: normalized(kind === "current" ? row.courseId : row.courseNo),
    classNo: normalized(row.classNo),
    teacher: normalized(kind === "current" ? row.teacher : row.teacherName),
    room: normalized(kind === "current" ? row.room : row.location),
    day: integer(day ?? row.dayOfWeek, 7),
    start,
    end: end != null && end >= start && end <= 24 ? end : null,
    date: dateDay(kind === "current" ? row.date : row.wholeDay),
    weeks: row.weeks,
    status: kind === "current" ? row.changeType : undefined,
  };
}
function rowQuality(rows, firstDay, week) {
  const start = firstDay == null ? null : firstDay + (week - 1) * 7;
  const result = {
    rows: rows.length,
    validPeriods: 0,
    validDates: 0,
    inRequestedWindow: 0,
    dateMatchesWeekday: 0,
    dateMatchesExpectedDay: 0,
    includesRequestedWeek: 0,
    excludesRequestedWeek: 0,
    unknownWeekEncoding: 0,
  };
  for (const row of rows) {
    if (row.start != null && row.end != null) result.validPeriods++;
    if (row.date != null) {
      result.validDates++;
      if (start != null && row.date >= start && row.date < start + 7) result.inRequestedWindow++;
      if (row.day != null && weekday(row.date) === row.day) result.dateMatchesWeekday++;
      if (start != null && row.day != null && row.date === start + ((row.day - weekday(start) + 7) % 7))
        result.dateMatchesExpectedDay++;
    }
    const included = includesWeek(row.weeks, week);
    if (included == null) result.unknownWeekEncoding++;
    else if (included) result.includesRequestedWeek++;
    else result.excludesRequestedWeek++;
  }
  return result;
}
const sameCourse = (a, b) =>
  (a.courseId !== "" && a.courseId === b.courseId) || (a.name !== "" && a.name === b.name);
const samePeriods = (a, b) => a.start != null && a.end != null && a.start === b.start && a.end === b.end;

export function compareScheduleSemantics(current, candidate, week) {
  const a = current.days.flatMap((day) => day.slots.map((slot) => normalize(slot, "current", day.dayOfWeek)));
  const b = candidate.lessonArray.map((row) => normalize(row, "candidate"));
  const firstA = dateDay(current.termStartDate),
    firstB = timestampDay(candidate.curriculum.firstWeekDate);
  const comparable =
    firstA != null &&
    firstB != null &&
    firstA === firstB &&
    current.week === week &&
    current.timeZone === "Asia/Shanghai";
  const result = {
    computed: 1,
    calendar: {
      currentStartValid: +(firstA != null),
      candidateStartValid: +(firstB != null),
      termStartsMatch: +(firstA != null && firstB != null && firstA === firstB),
      currentRequestedWeekMatches: +(current.week === week),
      currentTimeZoneMatches: +(current.timeZone === "Asia/Shanghai"),
      comparableWindow: +comparable,
    },
    currentQuality: rowQuality(a, firstA, week),
    candidateQuality: rowQuality(b, firstB, week),
    currentStatus: statusCounts(a),
    matched: { exactSlot: 0, sameDay: 0, courseOnly: 0, byCourseId: 0, byName: 0 },
    unmatched: {
      current: 0,
      candidate: 0,
      currentWithPotentialPeer: 0,
      candidateWithPotentialPeer: 0,
      currentCourseAbsent: 0,
      candidateCourseAbsent: 0,
    },
    currentOnlyStatus: statusCounts([]),
    fields: {},
    // The source module merges adjacent slots. Compare occupied periods too,
    // only for uniquely identified names (same nonempty course ID if present).
    periodCoverage: {
      comparableCourses: 0,
      current: 0,
      candidate: 0,
      shared: 0,
      currentOnly: 0,
      candidateOnly: 0,
    },
  };
  const remainingA = new Set(a.keys()),
    remainingB = new Set(b.keys()),
    pairs = [];
  if (comparable) {
    const stages = [
      ["exactSlot", (x, y) => x.day != null && x.day === y.day && samePeriods(x, y)],
      ["sameDay", (x, y) => x.day != null && x.day === y.day],
      ["courseOnly", () => true],
    ];
    for (const [label, match] of stages) {
      const edges = [...remainingA].map((i) => [
        i,
        [...remainingB].filter((j) => sameCourse(a[i], b[j]) && match(a[i], b[j])),
      ]);
      for (const [i, peers] of edges) {
        if (peers.length !== 1 || edges.filter(([, values]) => values.includes(peers[0])).length !== 1)
          continue;
        const j = peers[0];
        pairs.push([a[i], b[j]]);
        remainingA.delete(i);
        remainingB.delete(j);
        result.matched[label]++;
        result.matched[a[i].courseId !== "" && a[i].courseId === b[j].courseId ? "byCourseId" : "byName"]++;
      }
    }
    for (const name of new Set(a.map((row) => row.name).filter(Boolean))) {
      const left = a.filter((row) => row.name === name),
        right = b.filter((row) => row.name === name);
      if (!right.length || new Set([...left, ...right].map((row) => row.courseId).filter(Boolean)).size > 1)
        continue;
      if (new Set([...left, ...right].map((row) => row.classNo).filter(Boolean)).size > 1) continue;
      if ([...left, ...right].some((row) => row.day == null || row.start == null || row.end == null))
        continue;
      const occupied = (rows) =>
        new Set(
          rows.flatMap((row) =>
            Array.from({ length: row.end - row.start + 1 }, (_, i) => `${row.day}:${row.start + i}`),
          ),
        );
      const l = occupied(left),
        r = occupied(right),
        shared = [...l].filter((value) => r.has(value)).length;
      result.periodCoverage.comparableCourses++;
      result.periodCoverage.current += l.size;
      result.periodCoverage.candidate += r.size;
      result.periodCoverage.shared += shared;
      result.periodCoverage.currentOnly += l.size - shared;
      result.periodCoverage.candidateOnly += r.size - shared;
    }
  }
  result.unmatched.current = remainingA.size;
  result.unmatched.candidate = remainingB.size;
  result.unmatched.currentCourseAbsent = comparable
    ? [...remainingA].filter((i) => !b.some((row) => sameCourse(a[i], row))).length
    : 0;
  result.unmatched.candidateCourseAbsent = comparable
    ? [...remainingB].filter((j) => !a.some((row) => sameCourse(row, b[j]))).length
    : 0;
  result.unmatched.currentWithPotentialPeer = comparable
    ? [...remainingA].filter((i) => [...remainingB].some((j) => sameCourse(a[i], b[j]))).length
    : 0;
  result.unmatched.candidateWithPotentialPeer = comparable
    ? [...remainingB].filter((j) => [...remainingA].some((i) => sameCourse(a[i], b[j]))).length
    : 0;
  result.currentOnlyStatus = statusCounts([...remainingA].map((i) => a[i]));
  for (const key of ["name", "courseId", "classNo", "teacher", "room", "day", "start", "end", "date"]) {
    const counts = { equal: 0, different: 0, currentMissing: 0, candidateMissing: 0, bothMissing: 0 };
    for (const [left, right] of pairs) {
      const x = left[key],
        y = right[key],
        missingX = x === "" || x == null,
        missingY = y === "" || y == null;
      if (missingX && missingY) counts.bothMissing++;
      else if (missingX) counts.currentMissing++;
      else if (missingY) counts.candidateMissing++;
      else if (x === y) counts.equal++;
      else counts.different++;
    }
    result.fields[key] = counts;
  }
  return result;
}

export function emptyAcademicChanges() {
  return {
    rows: 0,
    canceled: 0,
    rescheduled: 0,
    other: 0,
    canceledRequestedWeek: 0,
    rescheduledFromRequestedWeek: 0,
    rescheduledToRequestedWeek: 0,
    unknownWeekEncoding: 0,
    unreadableResponses: 0,
  };
}
export function countAcademicChanges(summary, payload, week) {
  const rows = payload?.datas?.xsdkkc?.rows;
  if (!Array.isArray(rows)) {
    summary.unreadableResponses++;
    return;
  }
  for (const row of rows) {
    summary.rows++;
    const type = String(row.TKLXDM);
    summary[type === "02" ? "canceled" : type === "01" ? "rescheduled" : "other"]++;
    const from = includesWeek(row.SKZC, week, true),
      to = includesWeek(row.XSKZC ?? row.SKZC, week, true);
    if (from == null || to == null) summary.unknownWeekEncoding++;
    if (type === "02" && from) summary.canceledRequestedWeek++;
    if (type === "01" && from) summary.rescheduledFromRequestedWeek++;
    if (type === "01" && to) summary.rescheduledToRequestedWeek++;
  }
}
