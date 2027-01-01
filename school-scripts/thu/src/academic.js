import { errors } from "@elecon/sdk";

export const DAY = 86400000;
const SHANGHAI_OFFSET = 8 * 3600000;

// Represent school dates by UTC midnights so arithmetic is independent of
// the device time zone. Reject Date's implicit rollover of invalid dates.
export function midnight(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const time = Date.parse(`${value}T00:00:00Z`);
    if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value) return time;
  }
  throw errors.invalidResponse("thu_term_date_invalid");
}

function semester(row) {
  const id = typeof row?.id === "string" ? row.id.trim() : "";
  const name = typeof row?.xnxqmc === "string" ? row.xnxqmc.trim() : "";
  if (!id || !name) throw errors.invalidResponse("thu_term_identity_invalid");
  const start = midnight(row.kssj);
  const end = midnight(row.jssj);
  // THU Info aligns weekday starts to this week's Monday, weekend starts to
  // next Monday. JS weekday 0 is Sunday, already one day before Monday.
  const weekday = new Date(start).getUTCDay();
  const monday = start + (weekday === 6 ? 2 : 1 - weekday) * DAY;
  if (end < start || end < monday) throw errors.invalidResponse("thu_term_range_invalid");
  return {
    id,
    name,
    startDate: new Date(monday).toISOString().slice(0, 10),
    endDate: row.jssj,
    teachingWeeks: Math.floor((end - monday) / (7 * DAY)) + 1,
  };
}

export function termList(payload) {
  if (payload?.message !== "success" || !Array.isArray(payload.resultList)) {
    throw errors.invalidResponse("thu_terms_invalid");
  }
  const items = [payload.result, ...payload.resultList].map(semester);
  const ids = new Set(items.map(item => item.id));
  if (ids.size !== items.length) throw errors.invalidResponse("thu_term_duplicate");
  return { currentTerm: items[0].id, items };
}

export function calendarAcademic(payload, nowMs) {
  const { currentTerm, items } = termList(payload);
  const { startDate, endDate } = items[0];
  const calendar = { term: currentTerm, startDate, endDate };
  if (nowMs === undefined) return calendar;
  if (!Number.isSafeInteger(nowMs)) throw errors.invalidInput("thu_clock_invalid");
  const today = Math.floor((nowMs + SHANGHAI_OFFSET) / DAY) * DAY;
  const start = midnight(startDate);
  if (today >= start && today <= midnight(endDate)) {
    calendar.currentWeek = Math.floor((today - start) / (7 * DAY)) + 1;
  }
  return calendar;
}
