/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { createXidianAdapter } from "./adapter.js";
import { climateBindingDataset } from "./datasets.js";

const CLIMATE_CREDENTIALS = ["xidian.climate/device"];

export default createXidianAdapter("undergraduate", {
  origins: ["https://ignypt.xidian.edu.cn", "https://gxkt.juhaolian.cn"],
  permissions: { scanner: true },
  datasets: [climateBindingDataset],
  capabilities: ({ idsSession }) => ({
    "climate.devices": {
      credentials: CLIMATE_CREDENTIALS,
      datasets: [climateBindingDataset],
      run: async (ctx, params) => (await import("./climate.js")).climateDevices(ctx, params),
    },
    "climate.status": {
      credentials: CLIMATE_CREDENTIALS,
      datasets: [climateBindingDataset],
      run: async (ctx, params) => (await import("./climate.js")).climateStatus(ctx, params),
    },
    "climate.command": {
      credentials: CLIMATE_CREDENTIALS,
      datasets: [climateBindingDataset],
      run: async (ctx, params) => (await import("./climate.js")).climateCommand(ctx, params),
    },
    "energy.meters": {
      session: idsSession,
      run: async (ctx, params) => (await import("./energy.js")).energyMeters(ctx, params),
    },
    "energy.usage": {
      session: idsSession,
      run: async (ctx, params) => (await import("./energy.js")).energyUsage(ctx, params),
    },
  }),
});
