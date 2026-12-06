import { strict as assert } from "node:assert";
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sortedJson } from "./package.js";
import { parseJson, projectFiles } from "./package-input.js";
import { ASSET_LIMIT, ENTRY_LIMIT, METADATA_LIMIT, unzip, writeZip, zipIndex } from "./package-zip.js";
import {
  assembleSignedPackage,
  inspectSignedPackage,
  parsePayload,
  preparePackage,
  publisherKey,
  signingCli,
  signingMessage,
  signPrepared,
  verifyPackage,
} from "./sign.js";

const key = createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.alloc(32, 117)]),
  type: "pkcs8",
  format: "der",
});
const root = fileURLToPath(new URL("../../../", import.meta.url));
const example = join(root, "school-scripts/_template/offline-assets");
const manifest = {
  ...JSON.parse(readFileSync(join(example, "manifest.json"), "utf8")),
  id: "synthetic.signed",
  schoolId: "synthetic",
  version: "1.0.0",
  name: "合成学校 🌱",
};
const project = projectFiles(
  join(example, "adapter.mjs"),
  example,
  "dist/adapter.mjs",
  join(example, "asset-map.json"),
);
const bundled = verifyPackage(readFileSync(join(root, "client/assets/trusted-script-example.eleconpkg")));
const bundledManifest = parseJson(readFileSync(join(example, "manifest.json")));
assert.deepEqual(preparePackage(bundledManifest, project, bundled.desc.publicKey), bundled.payload);
const encoded = signPrepared(manifest, project, key);
const { payload, signature, desc } = verifyPackage(encoded);
const info = inspectSignedPackage(encoded);
const golden = join(root, "contract/golden/signed-script-v1");
const fixture = {
  note: "Public synthetic elecon-script/1 test vector",
  ...info,
  payload: payload.toString("utf8"),
  signatureBase64: signature.toString("base64"),
};
if (process.argv.includes("--write-golden")) {
  writeFileSync(golden + ".json", JSON.stringify(fixture, null, 2) + "\n");
  writeFileSync(golden + ".eleconpkg", encoded);
}
assert.deepEqual(JSON.parse(readFileSync(golden + ".json", "utf8")), fixture);
const frozen = readFileSync(golden + ".eleconpkg");
assert.deepEqual(inspectSignedPackage(frozen), info);
assert.deepEqual(verifyPackage(frozen).payload, payload);
assert.deepEqual(encoded, signPrepared(manifest, project, key));
assert.equal(info.packageId, manifest.id);
assert.equal(signingMessage(payload).length, 71);

const digest = createHash("sha256").update(payload).digest();
for (const wrong of [
  digest,
  Buffer.concat([Buffer.from("elecon.script-package/4:ed25519:sha256\0"), digest]),
])
  assert.throws(() => assembleSignedPackage(payload, sign(null, wrong, key), project), /signature_invalid/);
assert.throws(() => assembleSignedPackage(payload, Buffer.alloc(63), project), /signature_invalid/);
assert.throws(
  () =>
    assembleSignedPackage(
      payload,
      sign(null, signingMessage(payload), generateKeyPairSync("ed25519").privateKey),
      project,
    ),
  /signature_invalid/,
);
assert.throws(() => inspectSignedPackage(Buffer.from('{"format":"elecon-script/4"}')));

const physical = new Map([...zipIndex(encoded)].map(([name, entry]) => [name, unzip(entry)]));
assert.equal(inspectSignedPackage(writeZip(new Map([...physical].reverse()), false)).digest, info.digest);
const changed = new Map(physical);
const blob = "blobs/" + desc.files[0]!.sha256;
changed.set(blob, Buffer.alloc(physical.get(blob)!.length));
assert.throws(() => inspectSignedPackage(writeZip(changed)));
assert.throws(() => parseJson(Buffer.from('{"a":{"id":1,"\\u0069d":2}}')), /duplicate/);
assert.throws(() => parsePayload(Buffer.alloc(METADATA_LIMIT + 1, 32)));
assert.equal(sortedJson({ "2": "b", "10": "a" }), '{"10":"a","2":"b"}');

const dep = {
  packageId: "base",
  publicKey: publisherKey(key),
  minVersion: "1.0.0",
  maxVersionExclusive: "2.0.0",
};
assert.ok(preparePackage({ ...manifest, dependencies: [dep] }, project, publisherKey(key)));
for (const invalid of [
  { sdkVersion: 28 },
  { dependencies: [dep, dep] },
  { dependencies: [{ ...dep, packageId: manifest.id }] },
  { dependencies: [{ ...dep, minVersion: "2.0.0" }] },
])
  assert.throws(() => signPrepared({ ...manifest, ...invalid }, project, key));

for (const change of [
  { entry: "missing" },
  { unknown: 0 },
  { files: [...desc.files].reverse() },
  { files: [{ ...desc.files[0], path: "../../model" }, ...desc.files.slice(1)] },
  { files: [{ ...desc.files[0], path: "assets/.hidden" }, ...desc.files.slice(1)] },
  { files: [{ ...desc.files[0], path: "assets/CON.txt" }, ...desc.files.slice(1)] },
  {
    files: [
      { ...desc.files[0], path: "assets/Model.bin" },
      { ...desc.files[1], path: "assets/model.bin" },
      desc.files[2]!,
    ],
  },
  {
    files: [
      { ...desc.files[0], path: "assets/labels" },
      { ...desc.files[1], path: "assets/labels/v1.json" },
      desc.files[2]!,
    ],
  },
  { files: [{ ...desc.files[0], size: ASSET_LIMIT + 1 }, ...desc.files.slice(1)] },
])
  assert.throws(() => parsePayload(Buffer.from(JSON.stringify({ ...desc, ...change }))));

const large = Buffer.alloc(ENTRY_LIMIT, 0x20);
Buffer.from("//学").copy(large);
const onlyEntry = (bytes: Buffer) => ({ entry: "entry.mjs", files: new Map([["entry.mjs", bytes]]) });
assert.equal(
  parsePayload(preparePackage(manifest, onlyEntry(large), publisherKey(key))).files[0]!.size,
  ENTRY_LIMIT,
);
assert.throws(() =>
  preparePackage(manifest, onlyEntry(Buffer.concat([large, Buffer.from(" ")])), publisherKey(key)),
);

const temporary = mkdtempSync(join(tmpdir(), "elecon-v1-"));
const p = (name: string) => join(temporary, name);
try {
  cpSync(example, temporary, { recursive: true });
  writeFileSync(p("manifest.json"), JSON.stringify(manifest));
  const build = [
    "--manifest",
    p("manifest.json"),
    "--source",
    p("adapter.mjs"),
    "--entry",
    project.entry,
    "--assets",
    p("asset-map.json"),
  ];
  const args = ["sign", ...build, "--key", p("publisher.pem"), "--out", p("signed.eleconpkg")];
  signingCli(args);
  assert.equal(statSync(p("publisher.pem")).mode & 0o777, 0o600);
  symlinkSync(p("publisher.pem"), p("alias"));
  assert.throws(() => signingCli([...args.slice(0, -1), p("alias")]));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
console.log("elecon-script/1 signature, ZIP limits, tampering and CLI smoke passed");
