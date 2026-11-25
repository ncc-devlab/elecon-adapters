import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parsePayload, signingMessage } from "../vendor/tools/src/script/sign.ts";

test("mirrored /4 signing agrees with the core's public cross-language vector", () => {
  const vector = JSON.parse(readFileSync(new URL("../vendor/contract/golden/signed-script-v4.json", import.meta.url)));
  const payload = Buffer.from(vector.payload, "utf8");
  const descriptor = parsePayload(payload);
  const keyBytes = Buffer.from(vector.publicKey.value, "base64");
  const publicKey = createPublicKey({
    format: "jwk", key: { kty: "OKP", crv: "Ed25519", x: keyBytes.toString("base64url") },
  });
  assert.equal(createHash("sha256").update(payload).digest("hex"), vector.digest);
  assert.equal(createHash("sha256").update(keyBytes).digest("hex"), vector.fingerprint);
  assert.equal(descriptor.manifest.id, vector.packageId);
  assert.deepEqual(descriptor.files, vector.files);
  assert.ok(verify(null, signingMessage(payload), publicKey, Buffer.from(vector.signatureBase64, "base64")));
  assert.equal(verify(null, signingMessage(Buffer.concat([payload, Buffer.from(" ")])), publicKey,
    Buffer.from(vector.signatureBase64, "base64")), false);
});
