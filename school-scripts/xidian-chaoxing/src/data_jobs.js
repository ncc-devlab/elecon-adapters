/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

// Only the normalized source declaration supplies weeks. A missing declaration
// does not become a guessed 16/20/24 week semester, even with a known current week.
export function queryPrefetch(_ctx, request) {
  const data = request?.seed?.data;
  if (
    request?.target !== "schedule.week" ||
    !Number.isInteger(request.maxQueries) ||
    request.maxQueries < 1 ||
    request.maxQueries > 24
  )
    throw new Error("data_job_invalid");
  const term = data?.term;
  if (typeof term !== "string" || !/^xyt:20\d{2}:[1-3]$/.test(term)) throw new Error("data_job_seed_invalid");
  const declared = data.queryableWeeks;
  if (
    declared !== undefined &&
    (!Array.isArray(declared) ||
      declared.length > 60 ||
      declared.some((week) => !Number.isInteger(week) || week < 1 || week > 60) ||
      new Set(declared).size !== declared.length)
  )
    throw new Error("data_job_seed_invalid");
  const weeks = [...(declared ?? [])].sort((a, b) => a - b);
  // Bind continuation to the exact declaration. A changed school response must
  // start a new plan, never silently reuse the position in the previous list.
  const range = `${term}:${weeks.join(".")}`;
  let offset = 0;
  if (request.cursor !== undefined) {
    if (typeof request.cursor !== "string") throw new Error("data_job_cursor_invalid");
    const split = request.cursor.lastIndexOf(":");
    if (
      split < 0 ||
      request.cursor.slice(0, split) !== range ||
      !/^\d+$/.test(request.cursor.slice(split + 1))
    )
      throw new Error("data_job_cursor_invalid");
    offset = Number(request.cursor.slice(split + 1));
    if (!Number.isSafeInteger(offset) || offset < 1 || offset >= weeks.length)
      throw new Error("data_job_cursor_invalid");
  }
  const selected = weeks.slice(offset, offset + request.maxQueries);
  const next = offset + selected.length;
  return {
    target: "schedule.week",
    planId: `schedule:${term}`,
    queries: selected.map((week) => ({
      id: `week:${week}`,
      params: { term, week },
      identity: { term, week },
    })),
    ...(next < weeks.length ? { nextCursor: `${range}:${next}` } : {}),
  };
}
