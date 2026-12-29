/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { defineDataset, errors } from "@elecon/sdk";

export const IDS_CREDENTIALS = [
  "xidian.auth/ids",
  "xidian.auth/ehall",
  "xidian.auth/yjspt",
  "xidian.auth/card",
  "xidian.auth/library",
  "xidian.auth/energy",
];

export const idsHttpDeviceDataset = defineDataset({
  id: "ids-http-device",
  kind: "storage",
  maxEntries: 1,
  maxBytes: 4096,
});

const LOGIN_SYSTEM_BY_REASON = new Map([
  ["xidian_login_required_ehall", "ehall"],
  ["xidian_login_required_yjspt", "yjspt"],
  ["xidian_login_required_card", "card"],
  ["xidian_login_required_library", "library"],
]);

const IDS_AUTH_REASONS = new Set([
  "xidian_ids_password_rejected",
  "xidian_ids_login_rejected",
  "xidian_ids_captcha_rejected",
  "xidian_ids_global_session_missing",
]);

const HOST_PROTOCOL_CODES = new Map([
  ["xidian_login_timeout", "authentication_timeout"],
  ["xidian_redirect_origin_denied", "network_denied"],
]);

const SOURCE_INVALID_REASONS = new Set([
  "academic_response_invalid",
  "card_balance_missing",
  "card_money_invalid",
  "card_transactions_invalid",
  "card_transactions_incomplete",
]);

export function hostProtocolError(code, reason = code) {
  return Object.assign(new Error(reason), { code });
}

export function loginSystemOf(error) {
  return error?.authSystem ?? LOGIN_SYSTEM_BY_REASON.get(error?.message);
}

// ADR-034 §6: diagnostic reasons stay in sanitized logs; only the host's 5+1
// structured error categories and protocol codes cross the result channel.
export function failure(message) {
  if (message === "configuration_required") return errors.configRequired();
  const hostCode = HOST_PROTOCOL_CODES.get(message);
  if (hostCode) return hostProtocolError(hostCode, message);
  const authSystem = LOGIN_SYSTEM_BY_REASON.get(message);
  if (authSystem) {
    return Object.assign(errors.authRequired({ account: "school", reason: message }), { authSystem });
  }
  if (IDS_AUTH_REASONS.has(message) || message.startsWith("xidian_ids_mfa_")) {
    return errors.authRequired({ account: "school", reason: message });
  }
  if (
    SOURCE_INVALID_REASONS.has(message) ||
    message.startsWith("xidian_ids_") ||
    message.startsWith("xidian_pda_")
  ) {
    return errors.invalidResponse(message);
  }
  return new Error(message);
}
