/** ADR-052: deterministic enhancement packages and offline protocol fixtures. */
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scanFile } from "../scanner/index.js";
import { buildChaoxingPackages, writeChaoxingPackages } from "./chaoxing.js";
import { unzip, zipIndex } from "./package-zip.js";
import { inspectSignedPackage, verifyPackage } from "./sign.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const first = await buildChaoxingPackages();
assert.ok(!readdirSync(`${root}/client/assets/school-scripts`).some((name) => /chaoxing/i.test(name)));
assert.equal(first.size, 2);
assert.deepEqual([...first], [...(await buildChaoxingPackages())]);
for (const [name, content] of first) {
  inspectSignedPackage(content);
  const { desc, source } = verifyPackage(content);
  const p = { manifest: JSON.parse(JSON.stringify(desc.manifest)), source };
  assert.equal(p.manifest.sdkVersion, 1);
  assert.equal(p.manifest.version, "1.0.0");
  const undergraduate = p.manifest.schoolId === "xidian_undergraduate";
  const role = undergraduate ? "undergraduate" : "postgraduate";
  const base = readFileSync(`${root}/client/assets/school-scripts/school-xidian-${role}.eleconpkg`);
  assert.deepEqual(p.manifest.dependencies, [
    {
      packageId: `school-xidian-${role}`,
      publicKey: inspectSignedPackage(base).publicKey,
      minVersion: "1.0.0",
      maxVersionExclusive: "2.0.0",
    },
  ]);
  assert.deepEqual(p.manifest.accounts[0].sessions[0].acquisition.requires, [
    {
      packageId: `school-xidian-${role}`,
      accountId: "school",
      sessionId: "ids",
    },
  ]);
  assert.equal(
    p.manifest.capabilities.find((c: { id: string }) => c.id === "attendance.checkin").schemaVersion,
    "1.0",
  );
  assert.equal(p.manifest.checkinPage, "assets/checkin.html");
  assert.ok(desc.files.some((file) => file.path === p.manifest.checkinPage));
  assert.equal(p.manifest.settings.fields[0].dataset, "checkin-preferences");
  assert.equal(p.manifest.scanner, true);
  assert.deepEqual(
    p.manifest.capabilities.map((c: { id: string }) => c.id),
    [
      ...(undergraduate ? ["query.prefetch"] : []),
      "messages.session",
      "messages.list",
      "messages.conversations",
      "messages.history",
      "messages.open",
      "messages.image",
      "messages.send",
      "attendance.checkin",
      "notice.list",
      "account.session",
      "messages.enrich",
      ...(undergraduate ? ["schedule.week"] : []),
    ],
  );
  assert.deepEqual(p.manifest.websocketOrigins, ["wss://im-api-wechat-vip6.easemob.com"]);
  assert.deepEqual(p.manifest.home, [
    { capability: "notice.list", ttlSeconds: 300, preload: true },
    ...(undergraduate ? [{ capability: "schedule.week", ttlSeconds: 300, preload: false }] : []),
  ]);
  assert.deepEqual(p.manifest.cards, [
    {
      id: "learning-notices",
      type: "notice",
      title: "学习通知",
      defaultVariant: "regular",
    },
    ...(undergraduate
      ? [
          {
            id: "xyt-schedule",
            type: "schedule",
            title: "学在西电课表（试用）",
            defaultVariant: "regular",
            pageId: "xyt-schedule",
          },
        ]
      : []),
  ]);
  assert.deepEqual(p.manifest.pages, [
    ...(undergraduate
      ? [{ id: "xyt-schedule", title: "学在西电课表（试用）", template: "schedule", tab: false }]
      : []),
    { id: "messages", title: "消息", template: "messages", tab: true },
  ]);
  assert.equal(p.manifest.network.origins.includes("https://kb.chaoxing.com"), undergraduate);
  for (const origin of [
    "https://api.map.baidu.com",
    "https://captcha-b.chaoxing.com",
    ...[0, 1, 2, 3].map((i) => `https://apimaponline${i}.bdimg.com`),
  ]) {
    assert.ok(p.manifest.network.origins.includes(origin), `missing origin in ${name}: ${origin}`);
  }
  if (undergraduate) {
    assert.equal(
      p.manifest.capabilities.find((c: { id: string }) => c.id === "schedule.week").schemaVersion,
      "1.0",
    );
    assert.equal(p.manifest.accounts[0].capabilities.includes("schedule.week"), true);
  }
  assert.ok(p.source.includes("MPL-2.0"));
  const zipEntries = zipIndex(content);
  const chunkFiles = desc.files.filter(
    (file) => file.path.startsWith("dist/chunks/") && file.path.endsWith(".mjs"),
  );
  assert.ok(chunkFiles.length >= 6, `expected lazy capability chunks, got ${chunkFiles.length}`);
  assert.ok(
    Buffer.byteLength(p.source, "utf8") < 8 * 1024,
    "entry adapter.mjs should stay compact via dynamic import()",
  );
  const allCode = [
    p.source,
    ...chunkFiles.map((file) => unzip(zipEntries.get(`blobs/${file.sha256}`), file.size).toString("utf8")),
  ].join("\n");
  assert.equal(allCode.includes("curriculum/getMyLessons"), undergraduate);
  assert.ok(!/^import .*from ["']\.\.?\//m.test(p.source));
  assert.equal(p.manifest.id, `enhancement-${p.manifest.schoolId.replaceAll("_", "-")}-chaoxing`);
  assert.equal(
    Buffer.compare(readFileSync(`${root}/school-scripts/xidian-chaoxing/signed/${name}`), content),
    0,
    `stale signed chaoxing package: ${name}`,
  );
}
const out = mkdtempSync(join(tmpdir(), "elecon-chaoxing-build-"));
try {
  for (const role of ["undergraduate", "postgraduate"]) {
    writeFileSync(join(out, `enhancement-xidian-${role}-chaoxing.elecon.json`), "obsolete_package");
  }
  await writeChaoxingPackages(out);
  for (const [name, content] of first)
    assert.equal(Buffer.compare(readFileSync(join(out, name)), content), 0);
  assert.equal(
    readFileSync(join(out, "CHAOXING-LICENSE.txt"), "utf8"),
    readFileSync(join(root, "school-scripts/xidian-chaoxing/LICENSE"), "utf8"),
  );
  for (const role of ["undergraduate", "postgraduate"]) {
    assert.equal(existsSync(join(out, `enhancement-xidian-${role}-chaoxing.elecon.json`)), false);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
const testDir = join(root, "school-scripts/xidian-chaoxing/tests");
for (const file of readdirSync(testDir).filter((name) => name.endsWith(".mjs"))) {
  assert.deepEqual(
    scanFile(join(testDir, file)).filter((finding) => finding.level === "error"),
    [],
    `PII fixture check: ${file}`,
  );
}
execFileSync(
  process.execPath,
  [
    "--test",
    ...readdirSync(testDir)
      .filter((name) => name.endsWith(".test.mjs"))
      .sort()
      .map((name) => join(testDir, name)),
  ],
  { stdio: "pipe" },
);
console.log("chaoxing packages and synthetic protocol fixtures passed");
