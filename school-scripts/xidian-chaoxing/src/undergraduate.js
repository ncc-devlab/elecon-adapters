/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { createChaoxingAdapter } from "./adapter.js";

export default createChaoxingAdapter("undergraduate", {
  "query.prefetch": {
    run: async (ctx, request) => (await import("./data_jobs.js")).queryPrefetch(ctx, request),
  },
  "schedule.week": {
    session: { accountId: "chaoxing", sessionId: "web" },
    cache: { ttlSeconds: 300, preload: false },
    run: async (ctx, params) => (await import("./schedule.js")).scheduleWeek(ctx, params),
  },
});
