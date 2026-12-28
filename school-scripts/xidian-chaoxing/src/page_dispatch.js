/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Unified `page.action` dispatcher for Chaoxing package pages (`checkin` & `clouddisk`).

import { definePageRouter } from "@elecon/sdk";
import { runCheckinPageAction } from "./checkin.js";
import { runCloudDiskPageAction } from "./clouddisk.js";

const router = definePageRouter({
  json: false,
  actions: {
    checkin: (ctx, _input, params) => runCheckinPageAction(ctx, params),
  },
  pages: {
    clouddisk: {
      onAction: (ctx, params) => runCloudDiskPageAction(ctx, params),
    },
  },
  defaultAction: async () => ({ status: "unsupported", reason: "unknown_action" }),
});

export const chaoxingPageAction = router.action;
