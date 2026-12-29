// Example 2 Academic Capabilities: Extreme Schedule, Grades, Exams, Calendar, Profile & Cascading Classrooms
import { errors } from "@elecon/sdk";
import { createCookieJar } from "elecon:net";
import { jwxtCred, jwxtSession, ORIGIN } from "./auth.js";

const MAX_GRADE_PAGES = 10;

async function jwxtGetJson(ctx, pathWithQuery) {
  const saved = await jwxtCred.getJSON(ctx);
  if (!saved?.cookies?.length) {
    throw jwxtSession.authRequired({ reason: "jwxt_not_logged_in" });
  }
  const url = `${ORIGIN}${pathWithQuery}`;
  const cookie = createCookieJar(saved.cookies).headerFor(url);
  const res = await ctx.fetch(url, { redirect: "manual", headers: { cookie } });

  if (res.status >= 500) {
    const retryAfter = Number.parseInt(res.headers?.get?.("retry-after") ?? "", 10);
    throw errors.unavailable({ retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined });
  }
  if (res.status === 302 || res.status === 401) {
    // Child session expired -> host auto-runs jwxt `exchange` session using root CAS cookie!
    throw jwxtSession.authRequired({ reason: "jwxt_session_expired" });
  }
  if (res.status === 403) {
    // Business/permission 403 MUST NOT be misclassified as authRequired!
    let msg = "当前教务接口暂不开放查询";
    try {
      const body = await res.json();
      if (typeof body?.message === "string" && body.message.trim()) msg = body.message.trim();
    } catch {
      // Ignore parse error on non-JSON 403
    }
    throw errors.business("jwxt_access_forbidden", msg);
  }
  if (!res.ok) {
    throw errors.unavailable({ reason: `jwxt_http_${res.status}` });
  }
  try {
    return await res.json();
  } catch {
    throw errors.invalidResponse(`jwxt_invalid_json:${pathWithQuery}`);
  }
}

function appendScenario(searchParams, params) {
  if (typeof params?.scenario === "string" && params.scenario) {
    searchParams.set("scenario", params.scenario);
  }
}

async function termList(ctx, params = {}) {
  const sp = new URLSearchParams();
  appendScenario(sp, params);
  const q = sp.toString();
  const data = await jwxtGetJson(ctx, `/jwxt/api/terms${q ? `?${q}` : ""}`);
  if (!Array.isArray(data?.terms)) throw errors.invalidResponse("terms_missing_array");
  const items = data.terms
    .filter((t) => params.includePast !== false || t.current || t.id >= data.currentTerm)
    .map((t) => ({
      id: String(t.id),
      name: String(t.name),
      ...(t.startDate ? { startDate: String(t.startDate) } : {}),
      ...(Number.isInteger(t.totalWeeks) ? { teachingWeeks: t.totalWeeks } : {}),
    }));
  return {
    ...(data.currentTerm ? { currentTerm: String(data.currentTerm) } : {}),
    items,
  };
}

async function calendarAcademic(ctx, params = {}) {
  const sp = new URLSearchParams();
  if (params.term) sp.set("term", String(params.term));
  appendScenario(sp, params);
  const q = sp.toString();
  const data = await jwxtGetJson(ctx, `/jwxt/api/calendar${q ? `?${q}` : ""}`);
  if (!data?.termStartDate) throw errors.invalidResponse("calendar_missing_start_date");

  const holidays = [];
  for (const h of data.holidays ?? []) {
    if (h?.startDate && h?.name) {
      holidays.push({ date: String(h.startDate), name: String(h.name), isTeachingDay: false });
    }
  }
  for (const adj of data.adjustments ?? []) {
    if (adj?.date && adj?.note) {
      holidays.push({ date: String(adj.date), name: String(adj.note), isTeachingDay: true });
    }
  }

  return {
    term: String(data.term || "2026-2027-1"),
    startDate: String(data.termStartDate), // Preserves non-Monday start date (2026-09-02)!
    currentWeek: 1,
    ...(holidays.length > 0 ? { holidays } : {}),
  };
}

async function scheduleWeek(ctx, params = {}) {
  const term = String(params.term || "2026-2027-1");
  const week = params.week === undefined ? 1 : Number(params.week);
  if (!Number.isInteger(week) || week < 1 || week > 100) {
    throw errors.invalidInput("week must be an integer between 1 and 100");
  }
  const sp = new URLSearchParams({ term, week: String(week) });
  appendScenario(sp, params);
  const data = await jwxtGetJson(ctx, `/jwxt/api/schedule?${sp.toString()}`);
  if (!Array.isArray(data?.courses)) throw errors.invalidResponse("schedule_missing_courses");

  const byDay = new Map();
  for (const c of data.courses) {
    const day = Number(c.dayOfWeek);
    if (!Number.isInteger(day) || day < 1 || day > 7) continue;
    const list = byDay.get(day) ?? [];
    const slot = {
      start: `第${c.startSection}节`,
      end: `第${c.endSection}节`,
      courseName: String(c.courseName),
      ...(c.courseId ? { courseId: String(c.courseId) } : {}),
      // Preserve distinct teacherId when two teachers share the same name
      ...(c.teacher ? { teacher: c.teacherId ? `${c.teacher} (${c.teacherId})` : String(c.teacher) } : {}),
      ...(c.location ? { location: String(c.location) } : {}),
      ...(c.status && c.status !== "normal" ? { changeType: String(c.status) } : {}),
      ...(c.note ? { changeReason: String(c.note) } : {}),
    };
    list.push(slot);
    byDay.set(day, list);
  }

  const days = [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([dayOfWeek, slots]) => ({ dayOfWeek, slots }));

  return {
    term,
    week,
    timeZone: "Asia/Shanghai",
    sourceSystem: "示例理工大学教务系统",
    queryableWeeks: Array.from({ length: 20 }, (_, i) => i + 1),
    days,
  };
}

function mapGradeScore(raw) {
  // CRITICAL: literal 0 MUST NOT be treated as falsy/missing!
  if (typeof raw.score === "number" && Number.isFinite(raw.score)) {
    return {
      kind: "numeric",
      value: raw.score,
      raw: String(raw.score),
      status: "known",
      max: 100,
    };
  }
  if (typeof raw.gradeText === "string" && raw.gradeText.trim()) {
    const text = raw.gradeText.trim();
    return {
      kind: "letter",
      value: text,
      raw: text,
      status: raw.examKind === "deferred" ? "unknown" : "known",
    };
  }
  // Ungraded / pending score — NEVER fabricate 0!
  return {
    kind: "unknown",
    value: null,
    status: "notReleased",
  };
}

async function gradesList(ctx, params = {}) {
  const term = String(params.term || "2026-2027-1");
  const allItems = [];
  const seenKeys = new Set();
  let page = 1;
  let hasNext = false;

  // Bounded pagination loop prevents infinite cycling on broken upstream pagination (`pagination-loop`)
  while (page <= MAX_GRADE_PAGES) {
    const sp = new URLSearchParams({ page: String(page) });
    if (params.term) sp.set("term", term);
    appendScenario(sp, params);
    const data = await jwxtGetJson(ctx, `/jwxt/api/grades?${sp.toString()}`);
    if (!Array.isArray(data?.items)) throw errors.invalidResponse("grades_missing_items");

    let addedOnPage = 0;
    for (const raw of data.items) {
      const dedupeKey = `${raw.term ?? term}:${raw.courseId}:${raw.examKind ?? "normal"}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      addedOnPage += 1;

      const score = mapGradeScore(raw);
      const sourceStatus =
        raw.examKind === "retake" ? "retake" : raw.examKind === "deferred" ? "deferred" : "normal";
      const item = {
        courseId: String(raw.courseId),
        courseName: String(raw.courseName),
        credit: typeof raw.credit === "number" ? raw.credit : 0,
        score,
        category: "required",
        status: score.status === "notReleased" ? "provisional" : "final",
        sourceStatus,
        ...(raw.examKind === "retake" ? { retake: true } : {}),
        ...(typeof raw.gpa === "number" ? { gradePoint: raw.gpa, gradePointSource: "source" } : {}),
      };
      allItems.push(item);
    }

    if (!data.hasMore) {
      hasNext = false;
      break;
    }
    // Loop-guard: stop cleanly if a subsequent page yielded zero new unique rows!
    if (page > 1 && addedOnPage === 0) {
      ctx.log("warn", "grades_pagination_loop_guarded");
      hasNext = false;
      break;
    }
    hasNext = true;
    page += 1;
  }

  return {
    term,
    gradePointScale: "4.0",
    hasNext,
    items: allItems,
  };
}

async function examList(ctx, params = {}) {
  const term = String(params.term || "2026-2027-1");
  const sp = new URLSearchParams({ term });
  appendScenario(sp, params);
  const data = await jwxtGetJson(ctx, `/jwxt/api/exams?${sp.toString()}`);
  if (!Array.isArray(data?.items)) throw errors.invalidResponse("exams_missing_items");

  const items = data.items.map((ex) => {
    const scheduled = Boolean(ex.startAt);
    return {
      courseId: String(ex.id),
      courseName: String(ex.courseName),
      ...(ex.startAt ? { examAt: String(ex.startAt) } : {}),
      ...(ex.endAt ? { examEndAt: String(ex.endAt) } : {}),
      ...(ex.location ? { room: String(ex.location) } : {}),
      ...(ex.seat ? { seat: String(ex.seat) } : {}),
      examType: ex.kind === "final" ? "期末考试" : String(ex.kind || "考试"),
      status: scheduled ? "scheduled" : "unknown",
    };
  });

  return { term, items };
}

async function profileMe(ctx, params = {}) {
  const sp = new URLSearchParams();
  appendScenario(sp, params);
  const q = sp.toString();
  const data = await jwxtGetJson(ctx, `/jwxt/api/profile${q ? `?${q}` : ""}`);
  if (!data?.uid) throw errors.invalidResponse("profile_missing_uid");
  const uid = String(data.uid);
  const masked = uid.length >= 6 ? `${uid.slice(0, 4)}****${uid.slice(-2)}` : uid;
  return {
    name: String(data.name || ""),
    studentId: uid,
    studentIdMasked: masked,
    department: String(data.department || ""),
    major: String(data.major || ""),
    grade: String(data.grade || ""),
    identityType: data.role === "undergraduate" ? "undergraduate" : "unknown",
  };
}

async function classroomBuildings(ctx, params = {}) {
  const data = await jwxtGetJson(ctx, "/jwxt/api/classrooms/buildings");
  if (!Array.isArray(data?.campuses)) throw errors.invalidResponse("buildings_missing_campuses");
  const items = [];
  for (const campus of data.campuses) {
    if (params.zone && campus.id !== params.zone) continue;
    for (const b of campus.buildings ?? []) {
      items.push({
        zone: String(campus.id),
        zoneLabel: String(campus.name),
        building: String(b.name),
        buildingId: String(b.id),
      });
    }
  }
  return {
    ...(params.zone ? { zone: String(params.zone) } : {}),
    items,
  };
}

async function classroomAvailable(ctx, params = {}) {
  const filters = params.filters ?? {};
  const building = String(filters.building || params.building || "B");
  const date = String(params.date || "2026-09-10");
  const type = String(filters.roomType || "all");
  const sp = new URLSearchParams({ building, date, type });
  appendScenario(sp, params);

  const data = await jwxtGetJson(ctx, `/jwxt/api/classrooms/available?${sp.toString()}`);
  if (!Array.isArray(data?.rooms)) throw errors.invalidResponse("classrooms_missing_rooms");

  const items = data.rooms.map((r) => {
    const sections = (r.sections ?? []).map((s) => ({
      index: Number(s.section),
      occupied: s.status === "occupied",
      state: s.status === "occupied" ? "occupied" : s.status === "free" ? "free" : "unknown",
      label: `第${s.section}节`,
    }));
    const hasFree = sections.some((s) => s.state === "free");
    const hasBusy = sections.some((s) => s.occupied);
    const status = hasFree && hasBusy ? "partial" : hasBusy ? "occupied" : hasFree ? "available" : "unknown";
    return {
      building: `${r.buildingId || building} 教学楼`,
      buildingId: String(r.buildingId || building),
      room: String(r.name),
      roomId: String(r.id),
      ...(typeof r.capacity === "number" ? { capacity: r.capacity } : {}),
      occupied: hasBusy,
      status,
      sections,
    };
  });

  return {
    date,
    timeZone: "Asia/Shanghai",
    sourceSystem: "示例理工大学空教室查询",
    appliedFilters: { building, roomType: type },
    coverage: { complete: true },
    items,
  };
}

export async function classroomControls(ctx, params = {}) {
  const bData = await jwxtGetJson(ctx, "/jwxt/api/classrooms/buildings");
  const campuses = bData.campuses ?? [];
  const selectedCampus = String(params.current?.campus || campuses[0]?.id || "north");
  const campusObj = campuses.find((c) => c.id === selectedCampus) ?? campuses[0];
  const buildingOptions = (campusObj?.buildings ?? []).map((b) => ({
    value: String(b.id),
    label: String(b.name),
  }));

  const wantsDeferred = Array.isArray(params.load) && params.load.includes("roomType");
  let roomTypeControl;
  if (wantsDeferred) {
    const tData = await jwxtGetJson(ctx, "/jwxt/api/classrooms/types");
    roomTypeControl = {
      id: "roomType",
      kind: "select",
      label: "教室类型",
      options: (tData.types ?? []).map((t) => ({ value: String(t.id), label: String(t.name) })),
    };
  } else {
    roomTypeControl = {
      id: "roomType",
      kind: "select",
      label: "教室类型",
      options: [],
      deferred: true,
    };
  }

  return {
    title: "空教室筛选",
    submitLabel: "查询空教室",
    controls: [
      {
        id: "campus",
        kind: "select",
        label: "校区",
        required: true,
        initialValue: selectedCampus,
        options: campuses.map((c) => ({ value: String(c.id), label: String(c.name) })),
      },
      {
        id: "building",
        kind: "select",
        label: "教学楼",
        required: true,
        dependsOn: ["campus"],
        initialValue: buildingOptions[0]?.value,
        options: buildingOptions,
      },
      roomTypeControl,
    ],
  };
}

export async function schedulePrefetch(_ctx, params = {}) {
  const term = String(params?.seed?.params?.term || "2026-2027-1");
  const baseWeek = Number.isInteger(params?.seed?.params?.week) ? params.seed.params.week : 1;
  const nextWeek = Math.min(20, baseWeek + 1);
  return {
    target: "schedule.week",
    planId: `sandbox-schedule-${term}-w${baseWeek}`,
    queries: [
      { id: `week-${nextWeek}`, params: { term, week: nextWeek }, identity: { term, week: nextWeek } },
    ],
  };
}

export const academicCapabilities = {
  "term.list": termList,
  "calendar.academic": calendarAcademic,
  "schedule.week": scheduleWeek,
  "grades.list": gradesList,
  "exam.list": examList,
  "profile.me": profileMe,
  "classroom.buildings": classroomBuildings,
  "classroom.available": classroomAvailable,
};
