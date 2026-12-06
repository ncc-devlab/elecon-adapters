/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { createCapabilities, createHandlers } from "./index.js";

const loadDataJobs = () => import("./data_jobs.js");
const loadSchedule = () => import("./schedule.js");

export const handlers = createHandlers();

export const capabilities = {
  "query.prefetch": async (ctx, request) => (await loadDataJobs()).queryPrefetch(ctx, request),
  "schedule.week": async (ctx, params = {}) => (await loadSchedule()).scheduleWeek(ctx, params),
  ...createCapabilities(),
};
