/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// ADR-107: only this school knows which complete queries can be reused by date.
import { classroomDirectory } from "./classroom_directory.js";
import { validateQueryFilters } from "./query_filters.js";
import { serviceError } from "./service_session.js";

const DAY = 86400000;
const object = (value) => value && typeof value === "object" && !Array.isArray(value);
const date = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const stamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value ? stamp : NaN;
};

export async function queryPrefetch(_ctx, params = {}) {
  if (
    !object(params) ||
    Object.keys(params).length !== 4 ||
    params.target !== "classroom.available" ||
    !object(params.seed) ||
    !Number.isInteger(params.days) ||
    params.days < 1 ||
    params.days > 3
  )
    throw serviceError("input_invalid_request");
  const output = { target: params.target, queries: [] };
  const seed = params.seed,
    original = seed.params;
  const start = date(seed.date),
    today = date(params.todayDate);
  if (
    seed.timeZone !== "Asia/Shanghai" ||
    !object(original) ||
    !Number.isFinite(start) ||
    !Number.isFinite(today) ||
    start < today ||
    start > today + 3 * DAY
  )
    return output;
  const directory = classroomDirectory();
  let replaceDate;
  if (Object.hasOwn(original, "filters")) {
    if (Object.keys(original).length !== 1) return output;
    let filters;
    try {
      filters = validateQueryFilters(params.target, original.filters);
    } catch {
      return output;
    }
    if (filters.date !== seed.date || !directory.some((item) => item.buildingId === filters.building))
      return output;
    // Options were discovered for a particular date/building. The unchanged
    // code is not evidence that the type remains valid for another date.
    if (filters.roomTypes?.length) return output;
    replaceDate = (next) => ({ filters: { ...filters, date: next } });
  } else {
    const allowed = [
      "date",
      "buildingId",
      "building",
      "zone",
      "room",
      "start",
      "end",
      "timeZone",
      "sectionStart",
      "sectionEnd",
      "onlyAvailable",
      "term",
    ];
    if (original.date !== seed.date || Object.keys(original).some((key) => !allowed.includes(key)))
      return output;
    const buildings = directory.filter(
      (item) =>
        (original.buildingId
          ? item.buildingId === original.buildingId
          : item.building === original.building) &&
        (!original.zone || item.zone === original.zone),
    );
    if (
      buildings.length !== 1 ||
      (original.building && buildings[0].building !== original.building) ||
      (original.timeZone && original.timeZone !== seed.timeZone)
    )
      return output;
    replaceDate = (next) => ({ ...original, date: next });
  }
  for (let offset = 1; offset <= params.days; offset++) {
    const stamp = start + offset * DAY;
    if (stamp > today + 3 * DAY) break;
    const next = new Date(stamp).toISOString().slice(0, 10);
    output.queries.push({ date: next, params: replaceDate(next) });
  }
  return output;
}
