import { errors } from "@elecon/sdk";

// KSSJMS uses local campus time. Do not use the device's timezone.
function examTimes(raw) {
  if (typeof raw !== "string") throw errors.invalidResponse("exam_time_missing");
  const value = raw.normalize("NFKC").trim().replace(/\s*\([^()]*\)$/, "");
  const date = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(value);
  if (!date) throw errors.invalidResponse("exam_time_invalid");
  const midnight = new Date(`${date[1]}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date[1]) {
    throw errors.invalidResponse("exam_date_invalid");
  }

  const times = date[2].split(/[至~—–-]/).map((clock) => {
    const parts = /^([01]?\d|2[0-3]):\s*([0-5]\d)$/.exec(clock.trim());
    if (!parts) throw errors.invalidResponse("exam_time_invalid");
    const minutes = Number(parts[1]) * 60 + Number(parts[2]);
    return midnight.getTime() + (minutes - 8 * 60) * 60000;
  });
  if (times.length !== 2 || times[0] >= times[1]) throw errors.invalidResponse("exam_range_invalid");
  return { examAt: new Date(times[0]).toISOString(), examEndAt: new Date(times[1]).toISOString() };
}

function examItem(row) {
  const courseName = typeof row?.KCM === "string" ? row.KCM.trim() : "";
  if (!courseName) throw errors.invalidResponse("exam_course_missing");
  if (row.JASMC != null && typeof row.JASMC !== "string") throw errors.invalidResponse("exam_room_invalid");
  if (row.ZWH != null && typeof row.ZWH !== "string" && !Number.isSafeInteger(row.ZWH)) {
    throw errors.invalidResponse("exam_seat_invalid");
  }
  const room = row.JASMC?.trim();
  const seat = String(row.ZWH ?? "").trim();
  return {
    courseName,
    ...examTimes(row.KSSJMS),
    ...(room ? { room } : {}),
    ...(seat ? { seat } : {}),
  };
}

// The request supplies the term separately from the returned rows.
export function parseUndergraduateExams(payload, term) {
  const rows = payload?.datas?.wdksap?.rows;
  if (!Array.isArray(rows)) throw errors.invalidResponse("exam_rows_missing");
  if (term !== undefined && (typeof term !== "string" || !term.trim())) {
    throw errors.invalidInput("exam_term_invalid");
  }
  return { ...(term === undefined ? {} : { term: term.trim() }), items: rows.map(examItem) };
}

export function requiredText(value, reason) {
  if (typeof value !== "string" || !value.trim()) throw errors.invalidResponse(reason);
  return value.trim();
}

export function termCode(value, fromSource = false) {
  const match = typeof value === "string" && /^(\d{4})-(\d{4})-(\d+)$/.exec(value);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    if (fromSource) throw errors.invalidResponse("term_code_invalid");
    throw errors.invalidInput("term_code_invalid");
  }
  return value;
}

export function termList(currentTerm, terms, includePast) {
  if (includePast !== undefined && typeof includePast !== "boolean") throw errors.invalidInput("include_past_invalid");
  const all = new Map();
  for (const { id, name } of terms) {
    if (includePast !== false || id >= currentTerm) {
      all.set(id, { id, name, academicYear: id.slice(0, 9) });
    }
  }
  if (!all.has(currentTerm)) throw errors.invalidResponse("current_term_missing");
  return { currentTerm, items: [...all.values()] };
}

const DAY = 86400000;

export function calendar(ctx, term, value) {
  const startDate = requiredText(value, "term_date_missing").split(/\s+/)[0];
  const start = Date.parse(startDate + "T00:00:00Z");
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== startDate) {
    throw errors.invalidResponse("term_date_invalid");
  }
  const today = Math.floor((ctx.now() + 8 * 3600000) / DAY);
  const week = Math.floor((today - start / DAY) / 7) + 1;
  return { term, startDate, ...(week > 0 && week <= 100 ? { currentWeek: week } : {}) };
}

export function validateWeek(week) {
  if (week !== undefined && (!Number.isInteger(week) || week < 1 || week > 100)) {
    throw errors.invalidInput("week_invalid");
  }
}
