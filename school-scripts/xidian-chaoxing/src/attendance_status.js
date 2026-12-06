/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { remoteId, serviceError } from "../../xidian/src/service_session.js";
import { MOBILE } from "./account.js";

// Both QR submission verification and IM cards read the current account's
// record for this activity. A checkout has its own independent record.
export async function attended(client, id) {
  const raw = await client.text(`${MOBILE}/v2/apis/sign/getAttendInfo?activeId=${id}`, { redirect: "error" });
  let value;
  try {
    value = JSON.parse(raw.replace(/("(?:activeId|uid)"\s*:\s*)([0-9]+)(?=\s*[,}])/g, '$1"$2"'));
  } catch {
    throw serviceError();
  }
  const data = value?.data;
  if (
    (value?.result !== undefined && ![1, "1", true].includes(value.result)) ||
    (data?.activeId != null && remoteId(data.activeId) !== id) ||
    (data?.uid != null && remoteId(data.uid) !== client.accountId) ||
    ![0, 1, 2, 9, "0", "1", "2", "9"].includes(data?.status)
  )
    throw serviceError();
  return String(data.status) !== "0";
}
