/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { errors } from "@elecon/sdk";
import { hostProtocolError } from "./errors.js";

export function serviceError(code = "source_response_invalid") {
  if (code === "source_response_invalid") return errors.invalidResponse();
  if (code === "authentication_required") return errors.authRequired({ account: "school" });
  if (code === "source_unavailable") return errors.unavailable();
  if (code === "configuration_required") return errors.configRequired();
  if (code === "input_cancelled") return errors.cancelled();
  return hostProtocolError(code);
}

export function requireParams(params, allowed = []) {
  if (
    !params ||
    typeof params !== "object" ||
    Array.isArray(params) ||
    Object.keys(params).some((k) => !allowed.includes(k))
  )
    throw serviceError("input_invalid_request");
}
