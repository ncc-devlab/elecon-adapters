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

function allowsSubdomain(origins, targetUrl) {
  const { protocol, hostname } = new URL(targetUrl);
  return origins.some((rule) => {
    if (rule === `${protocol}//${hostname}`) return true;
    const prefix = `${protocol}//*.`;
    return rule.startsWith(prefix) && hostname.endsWith(`.${rule.slice(prefix.length)}`);
  });
}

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
    assert.ok(manifest.network.origins.includes("https://*.xidian.edu.cn"));
    assert.equal(manifest.network.origins.includes("https://pids.xidian.one"), false);
    assert.equal(manifest.network.origins.includes("https://rateprofessors.xidian.one"), false);
    assert.equal(manifest.network.origins.includes("https://gxkt.juhaolian.cn"), role === "undergraduate");
    assert.ok(allowsSubdomain(manifest.network.origins, "https://faculty.xidian.edu.cn/"));
    assert.ok(allowsSubdomain(manifest.network.origins, "https://ignypt.xidian.edu.cn/"));
    assert.ok(allowsSubdomain(manifest.network.origins, "https://xxcapp.xidian.edu.cn/"));
    assert.ok(allowsSubdomain(manifest.network.origins, "https://yjspt.xidian.edu.cn/"));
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
