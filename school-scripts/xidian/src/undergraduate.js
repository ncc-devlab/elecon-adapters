/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { createCapabilities, createHandlers } from "./index.js";

const loadClimate = () => import("./climate.js");
const loadEnergy = () => import("./energy.js");

export const handlers = createHandlers("undergraduate");

const undergraduate =
  (loader, pick) =>
  async (ctx, params = {}) => {
    if (params.role != null && params.role !== "undergraduate")
      throw new Error("xidian_school_role_mismatch");
    return (await loader())[pick](ctx, params);
  };
export const capabilities = {
  ...createCapabilities("undergraduate"),
  "energy.meters": undergraduate(loadEnergy, "energyMeters"),
  "energy.usage": undergraduate(loadEnergy, "energyUsage"),
  "climate.devices": undergraduate(loadClimate, "climateDevices"),
  "climate.status": undergraduate(loadClimate, "climateStatus"),
  "climate.command": undergraduate(loadClimate, "climateCommand"),
};
