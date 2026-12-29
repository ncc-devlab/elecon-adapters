/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { defineDataset } from "@elecon/sdk";

export { idsHttpDeviceDataset } from "./errors.js";

export const climateBindingDataset = defineDataset({
  id: "climate-binding",
  kind: "storage",
  maxEntries: 2,
  maxBytes: 16384,
});
