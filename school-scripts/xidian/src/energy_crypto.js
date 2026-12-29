/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
 * ADR-040 §2: school wire encoding backed by host built-in `elecon:crypto`.
 */
import { aesCbcEncrypt, base64Encode, utf8ToBytes } from "elecon:crypto";

export function aes128Cbc(bytes, key, iv) {
  if (key.length !== 16 || iv.length !== 16) throw new Error("energy_crypto_key_invalid");
  return aesCbcEncrypt(bytes, key, iv);
}

export function utf8(value) {
  return utf8ToBytes(value);
}

export function encryptEnergy(data) {
  // Public constants used by the school's protocol, not account secrets.
  return base64Encode(aesCbcEncrypt(JSON.stringify(data), "1234567812345678", "1234567812345678"));
}
