/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Research-only metrics shared by Node and the authorized device probe.
import { scheduleWeek } from "../../xidian/src/academic.js";
import { serviceClient } from "../../xidian/src/service_session.js";
import { countAcademicChanges, emptyAcademicChanges } from "./schedule-semantics.js";

export async function chaoxingWeek(ctx, { year, semester, week }) {
  const client = await serviceClient(ctx, {
    id: "chaoxing",
    name: "Chaoxing",
    origins: ["https://kb.chaoxing.com"],
  });
  const url = `https://kb.chaoxing.com/curriculum/getMyLessons?role=4&schoolYear=${encodeURIComponent(year)}&semester=${encodeURIComponent(semester)}&week=${week}`;
  const value = await client.json(url);
  const data = value?.data;
  const curriculum = data?.curriculum;
  if (
    value?.result !== 1 ||
    !curriculum ||
    !Array.isArray(data.lessonArray) ||
    data.lessonArray.length > 2000 ||
    String(curriculum.schoolYear) !== String(year) ||
    String(curriculum.semester) !== String(semester) ||
    !Number.isSafeInteger(curriculum.firstWeekDate)
  )
    throw new Error("candidate_response_invalid");
  return data;
}

// Labels are a fixed allowlist. Never emit a URL, query, path, header or error
// supplied by the server, even when an unexpected redirect fails.
export function endpointLabel(value) {
  const match = /^(https?:\/\/[^/?#]+)([^?#]*)/.exec(String(value));
  const origin = match?.[1],
    path = match?.[2];
  if (["https://ehall.xidian.edu.cn", "http://ehall.xidian.edu.cn"].includes(origin)) {
    if (path === "/jwapp/sys/wdkb/*default/index.do") return "ehall.scheduleLanding";
    return (
      {
        "/appShow": "ehall.openApp",
        "/jwapp/sys/wdkb/modules/jshkcb/cxjcs.do": "ehall.termStart",
        "/jwapp/sys/wdkb/modules/xskcb/xskcb.do": "ehall.baseSchedule",
        "/jwapp/sys/wdkb/modules/xskcb/xsdkkc.do": "ehall.academicChanges",
      }[path] ?? "ehall.other"
    );
  }
  if (origin === "https://kb.chaoxing.com" && path === "/curriculum/getMyLessons") return "xyt.weekSchedule";
  if (origin === "https://ids.xidian.edu.cn") return "ids.authentication";
  return "other";
}

const FIELD_PATHS = {
  current: {
    courseName: "courseName",
    courseId: "courseId",
    classNo: "classNo",
    teacher: "teacher",
    room: "room",
    dayOfWeek: "dayOfWeek",
    startPeriod: "start",
    endPeriod: "end",
    weeks: "weeks",
    date: "date",
    timeStart: "timeStart",
    timeEnd: "timeEnd",
    changeType: "changeType",
  },
  candidate: {
    courseName: "name",
    courseId: "courseNo",
    classNo: "classNo",
    teacher: "teacherName",
    room: "location",
    dayOfWeek: "dayOfWeek",
    startPeriod: "beginNumber",
    periodCount: "length",
    weeks: "weeks",
    date: "wholeDay",
    sourceCourseId: "courseId",
    sourceEntryId: "uuid",
  },
};

export function fieldCoverage(kind, data) {
  const rows =
    kind === "current"
      ? data.days.flatMap((day) => day.slots.map((slot) => ({ ...slot, dayOfWeek: day.dayOfWeek })))
      : data.lessonArray;
  const fields = {};
  for (const [name, key] of Object.entries(FIELD_PATHS[kind])) {
    fields[name] = {
      sourceField: key,
      present: rows.filter((row) => row != null && Object.hasOwn(row, key)).length,
      nonEmpty: rows.filter((row) => {
        const value = row?.[key];
        return (
          value != null &&
          (typeof value !== "string" || value.trim() !== "") &&
          (!Array.isArray(value) || value.length > 0)
        );
      }).length,
    };
  }
  return {
    scope: "requested-week",
    stage: kind === "current" ? "normalized-script-output" : "raw-candidate-response",
    rows: rows.length,
    fields,
    timeZoneProvided: typeof data.timeZone === "string" && data.timeZone.length > 0,
    interpretation: "presence only; not semantic equivalence or upstream completeness",
  };
}

function safeFailure(error) {
  const code = error?.code ?? error?.message;
  return new Set([
    "candidate_response_invalid",
    "source_response_invalid",
    "authentication_required",
    "xidian_login_required_ehall",
    "fetch_failed",
    "request_timeout",
    "network_denied",
    "request_limit",
    "budget_exceeded",
    "probe_request_limit",
    "cancelled",
  ]).has(code)
    ? code
    : "probe_failed";
}

/** Network + full response-body availability, not DNS/TLS/TTFB decomposition.
 * ctx.fetch on the device already buffers the body before resolving. Reading
 * bytes here adds probe overhead; the returned response remains unconsumed.
 */
export async function measureScheduleRun(ctx, kind, params, clock = Date.now) {
  if (!Object.hasOwn(FIELD_PATHS, kind)) throw new Error("probe_channel_invalid");
  const requestRows = [];
  const academicChanges = emptyAcademicChanges();
  const start = clock();
  const measured = {
    ...ctx,
    fetch: async (...args) => {
      const row = { endpoint: endpointLabel(args[0]), ms: 0, status: null, bytes: 0, outcome: "failed" };
      requestRows.push(row);
      const before = clock();
      try {
        const response = await ctx.fetch(...args);
        row.status =
          Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
            ? response.status
            : null;
        // Web Response clones avoid consuming Node streams. The SDK legacy
        // response has repeatable byte readers backed by host-buffered bytes.
        const body = await (typeof response.clone === "function" ? response.clone() : response).arrayBuffer();
        row.bytes = body.byteLength;
        row.outcome = "response";
        if (row.endpoint === "ehall.academicChanges") {
          try {
            const payload = await (typeof response.clone === "function" ? response.clone() : response).json();
            countAcademicChanges(academicChanges, payload, params.week);
          } catch {
            academicChanges.unreadableResponses++;
          }
        }
        return response;
      } catch (error) {
        row.outcome = safeFailure(error);
        throw error;
      } finally {
        row.ms = +Math.max(0, clock() - before).toFixed(2);
      }
    },
  };
  let data, error;
  try {
    data =
      kind === "current"
        ? await scheduleWeek(measured, { term: params.term, week: params.week })
        : await chaoxingWeek(measured, { year: params.year, semester: params.semester, week: params.week });
  } catch (caught) {
    error = safeFailure(caught);
  }
  const elapsedMs = +Math.max(0, clock() - start).toFixed(2);
  return {
    data,
    summary: {
      ok: error == null,
      ...(error == null ? { fieldCoverage: fieldCoverage(kind, data) } : { error }),
      ...(kind === "current" ? { academicChanges } : {}),
      ms: elapsedMs,
      requests: requestRows.length,
      bytes: requestRows.reduce((sum, row) => sum + row.bytes, 0),
      requestRows,
    },
  };
}
