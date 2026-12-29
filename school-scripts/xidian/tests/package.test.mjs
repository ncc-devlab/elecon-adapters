// Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// Deterministic build, manifest boundary, and lazy-chunk regression tests for Xidian base packages.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  compilePackageProject,
  inspectSignedPackage,
  preparePackage,
  publisherKey,
  schoolProject,
  signPrepared,
  verifyPackage,
} from "@elecon/cli";

const projectDir = fileURLToPath(new URL("..", import.meta.url));

test("xidian: undergraduate & postgraduate base packages compile deterministically with strict manifest boundaries", async () => {
  const compiled = await compilePackageProject(projectDir);
  assert.equal(compiled.length, 2);

  const { privateKey } = generateKeyPairSync("ed25519");
  const pubKey = publisherKey(privateKey);

  for (const role of ["undergraduate", "postgraduate"]) {
    const item = compiled.find((entry) => entry.source.manifest.id === `school-xidian-${role}`);
    assert.ok(item, `Missing variant school-xidian-${role}`);

    const project = schoolProject(item.source);
    const payload1 = preparePackage(item.source.manifest, project, pubKey);
    const payload2 = preparePackage(item.source.manifest, project, pubKey);
    assert.ok(payload1.equals(payload2), `Non-deterministic payload for ${role}`);

    const encoded = signPrepared(item.source.manifest, project, privateKey);
    inspectSignedPackage(encoded);
    const { desc, source } = verifyPackage(encoded);
    const manifest = desc.manifest;

    assert.equal(manifest.version, "1.0.0");
    assert.equal(manifest.sdkVersion, 1);
    assert.equal(manifest.schoolId, `xidian_${role}`);
    assert.equal(manifest.id, `school-xidian-${role}`);
    assert.deepEqual(manifest.school, {
      id: "xidian",
      name: "西安电子科技大学",
      type: { id: role, name: role === "undergraduate" ? "本科生" : "研究生" },
    });
    assert.deepEqual(
      manifest.accounts.map((a) => a.id),
      ["school"],
    );
    assert.equal(manifest.browser, true);
    assert.equal(manifest.tlsNotary, undefined);
    assert.equal(manifest.websocketOrigins, undefined);
    assert.equal(manifest.scanner === true, role === "undergraduate");
    assert.equal(manifest.capabilities.length, role === "undergraduate" ? 26 : 21);
    assert.deepEqual(Object.keys(manifest.localization.messages).sort(), ["en", "fa", "ru", "uz", "zh"]);
    assert.equal(
      manifest.network.origins.some((o) => o.includes("*")),
      false,
      "manifest origins must enumerate exact hostnames without wildcards",
    );
    for (const shared of [
      "https://ids.xidian.edu.cn",
      "https://ehall.xidian.edu.cn",
      "http://ehall.xidian.edu.cn",
      "https://v8scan.xidian.edu.cn",
      "https://xxcapp.xidian.edu.cn",
      "https://faculty.xidian.edu.cn",
      "https://jwc.xidian.edu.cn",
      "https://tyrzfw.chaoxing.com",
      "https://mfindxidian.libsp.cn",
    ]) {
      assert.ok(manifest.network.origins.includes(shared), `${role} missing shared origin ${shared}`);
    }
    assert.equal(manifest.network.origins.includes("https://pids.xidian.one"), false);
    assert.equal(manifest.network.origins.includes("https://rateprofessors.xidian.one"), false);
    assert.equal(manifest.network.origins.includes("https://ignypt.xidian.edu.cn"), role === "undergraduate");
    assert.equal(manifest.network.origins.includes("https://gxkt.juhaolian.cn"), role === "undergraduate");
    assert.equal(manifest.network.origins.includes("https://yjspt.xidian.edu.cn"), role === "postgraduate");
    if (role === "undergraduate") {
      for (const capId of ["climate.devices", "climate.status", "climate.command"]) {
        const cap = manifest.capabilities.find((c) => c.id === capId);
        assert.deepEqual(cap?.credentials, ["xidian.climate/device"], `${capId} least-privilege credentials`);
      }
    }
    assert.ok(desc.files.some((file) => file.path === "data/phone_directory.json"));
    assert.ok(desc.files.some((file) => file.path === "licenses/LICENSE.txt"));
    assert.deepEqual(manifest.home, [{ capability: "term.list", params: { includePast: true } }]);
    assert.ok(source.includes("MPL-2.0"));

    const chunkFiles = desc.files.filter(
      (file) => file.path.startsWith("dist/chunks/") && file.path.endsWith(".mjs"),
    );
    assert.ok(chunkFiles.length >= 10, `expected lazy capability chunks, got ${chunkFiles.length}`);
    assert.ok(
      Buffer.byteLength(source, "utf8") < 16 * 1024,
      "entry adapter.mjs should stay compact via dynamic import()",
    );
    assert.ok(!/^import .*from ["']\.\.?\//m.test(source));
  }
});
