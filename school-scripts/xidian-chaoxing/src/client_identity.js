/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// A platform protocol string, never a claim about physical device identity.
import { aesEcbEncrypt, base64Encode, md5Hex } from "elecon:crypto";

export function clientIdentity(accountId) {
  const clientId = md5Hex(accountId);
  const deviceCode = base64Encode(aesEcbEncrypt(clientId, "QrCbNY@MuK1X8HGw"));
  return { clientId, deviceCode };
}
