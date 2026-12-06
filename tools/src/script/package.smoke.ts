/** Package real files without evaluating source under the unified SDK 1 baseline. */
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ScriptPackageError, validateManifest } from "./package.js";
import { ENTRY_LIMIT } from "./package-zip.js";
import { inspectSignedPackage, loadKey, signScript } from "./sign.js";

const keyDirectory = mkdtempSync(join(tmpdir(), "elecon-package-keys-"));
const keyPath = join(keyDirectory, "fixture.pem");
const fixtureKey = loadKey(keyPath, true);
process.env.ELECON_SCRIPT_KEY = keyPath;

const manifest = {
  sdkVersion: 1,
  id: "school.example",
  version: "1.0.0",
  schoolId: "example",
  name: "Synthetic school",
  network: { origins: ["https://school.example"] },
  browser: false,
  accounts: [],
  capabilities: [{ id: "notice.list", schema: "elecon.notice.list", schemaVersion: "1.0" }],
};
const source = "throw new Error('SYNTHETIC_SOURCE_MUST_NEVER_EXECUTE');\n";
const packaged = signScript(manifest, source, fixtureKey, "index.js");
assert.equal(inspectSignedPackage(packaged).packageId, "school.example");
for (const badSdk of [0, 2, 28, 29, 99]) {
  assert.throws(() => validateManifest({ ...manifest, sdkVersion: badSdk }), ScriptPackageError);
}

const sessionManifest = {
  ...manifest,
  capabilities: [
    ...manifest.capabilities,
    { id: "account.session", schema: "elecon.account.session", schemaVersion: "1.0" },
  ],
  accounts: [
    {
      id: "school",
      name: "School",
      instructions: "Synthetic",
      capabilities: ["notice.list", "account.session"],
      login: { capability: "account.session", params: { account: "school", operation: "login" } },
      sessions: [
        {
          id: "root",
          credentials: ["example/root"],
          verifyHandler: "verifyRoot",
          acquisition: { id: "input", kind: "userInput", handler: "acquireRoot" },
        },
      ],
    },
  ],
};
assert.doesNotThrow(() => validateManifest(sessionManifest));
assert.throws(
  () =>
    validateManifest({
      ...sessionManifest,
      capabilities: [
        { ...manifest.capabilities[0], requiredSessions: [{ accountId: "school", sessionId: "missing" }] },
        sessionManifest.capabilities[1],
      ],
    }),
  ScriptPackageError,
);
const cycleManifest = structuredClone(sessionManifest);
Object.assign(cycleManifest.accounts[0]!.sessions![0]!.acquisition, {
  kind: "exchange",
  requires: [{ accountId: "school", sessionId: "root" }],
});
assert.throws(() => validateManifest(cycleManifest), ScriptPackageError);

const dataManifest = {
  ...manifest,
  datasets: [{ id: "catalog", version: 1, ttlSeconds: 60, maxEntries: 8, maxBytes: 1024 }],
  dataCache: [{ capability: "notice.list", ttlSeconds: 60 }],
};
assert.doesNotThrow(() => validateManifest(dataManifest));
for (const invalid of [
  { ...dataManifest, datasets: [...dataManifest.datasets, ...dataManifest.datasets] },
  { ...dataManifest, datasets: [{ ...dataManifest.datasets[0], maxEntries: 129 }] },
  { ...dataManifest, dataCache: [{ capability: "grades.list", ttlSeconds: 60 }] },
  { ...dataManifest, dataCache: [...dataManifest.dataCache, ...dataManifest.dataCache] },
  { ...dataManifest, home: [{ capability: "notice.list", ttlSeconds: 30 }] },
])
  assert.throws(() => validateManifest(invalid), ScriptPackageError);

for (const invalid of ["", "   \n", "abc\0def"]) {
  assert.throws(() => signScript(manifest, invalid, fixtureKey, "index.js"));
}
for (const invalid of [
  { ...manifest, capabilities: [...manifest.capabilities, { ...manifest.capabilities[0]! }] },
  { ...manifest, version: "01.2.3" },
  { ...manifest, browser: "true" },
  { ...manifest, unknown: true },
  { ...manifest, capabilities: [{ id: "notice.list", schema: "elecon.notice.list", schemaVersion: "2.0" }] },
  { ...manifest, network: { origins: ["https://school.example", "https://school.example:443"] } },
  { ...manifest, network: { origins: ["http://127.1"] } },
  { ...manifest, name: "SYNTHETIC\0NAME" },
]) {
  assert.throws(() => validateManifest(invalid), ScriptPackageError);
}
assert.throws(
  () => signScript(manifest, "学".repeat(Math.floor(ENTRY_LIMIT / 2)), fixtureKey, "index.js"),
  /script_package_too_large/,
);

const temporary = mkdtempSync(join(tmpdir(), "elecon-script-package-"));
const manifestPath = join(temporary, "manifest.json");
const sourcePath = join(temporary, "index.js");
const outputPath = join(temporary, "example.eleconpkg");
const cli = fileURLToPath(new URL("./package.ts", import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", cli, ...args], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    encoding: "utf8",
  });
const expectedSigned = packaged;
const args = ["--manifest", manifestPath, "--source", sourcePath, "--out", outputPath];
try {
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, unknown: true }));
  writeFileSync(sourcePath, source);
  const schemaRejected = run(...args);
  assert.equal(schemaRejected.status, 1);
  assert.match(schemaRejected.stderr.trim(), /^script_package_manifest_invalid: manifest /);

  writeFileSync(manifestPath, JSON.stringify(manifest));
  const hardlinkPath = join(temporary, "hardlink.js");
  linkSync(sourcePath, hardlinkPath);
  const success = run(
    "--manifest",
    manifestPath,
    "--source",
    hardlinkPath,
    "--entry",
    "index.js",
    "--out",
    outputPath,
  );
  rmSync(hardlinkPath, { force: true });
  assert.equal(success.status, 0, success.stderr);
  assert.equal(success.stdout.trim(), "script_package_created");
  assert.deepEqual(readFileSync(outputPath), expectedSigned);

  const repository = fileURLToPath(new URL("../../../", import.meta.url));
  const npmOutput = join(temporary, "npm-browser.eleconpkg");
  const npm = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    [
      "run",
      "scripts:package",
      "-w",
      "tools",
      "--",
      "--manifest",
      "school-scripts/_template/browser/manifest.json",
      "--source",
      "school-scripts/_template/browser/index.js",
      "--out",
      npmOutput,
    ],
    {
      cwd: repository,
      env: { ...process.env, INIT_CWD: undefined },
      encoding: "utf8",
    },
  );
  assert.equal(npm.status, 0, npm.stderr);
  const browserManifest = JSON.parse(
    readFileSync(join(repository, "school-scripts/_template/browser/manifest.json"), "utf8"),
  );
  const browserSource = readFileSync(join(repository, "school-scripts/_template/browser/index.js"), "utf8");
  assert.deepEqual(
    readFileSync(npmOutput),
    signScript(browserManifest, browserSource, fixtureKey, "index.js"),
  );
  assert.deepEqual(readdirSync(temporary).sort(), [
    "example.eleconpkg",
    "index.js",
    "manifest.json",
    "npm-browser.eleconpkg",
  ]);
} finally {
  rmSync(keyDirectory, { recursive: true, force: true });
  rmSync(temporary, { recursive: true, force: true });
}

for (const generator of ["web-standards.mjs", "capability-policy.mjs"]) {
  const check = spawnSync(process.execPath, [fileURLToPath(new URL(generator, import.meta.url)), "--check"], {
    encoding: "utf8",
  });
  assert.equal(check.status, 0, check.stderr);
}

const storageManifest = {
  ...dataManifest,
  datasets: [
    { id: "settings", kind: "storage", version: 1, ttlSeconds: null, maxEntries: 2, maxBytes: 1024 },
  ],
  capabilities: manifest.capabilities.map((c) => ({ ...c, dataAccess: ["settings"] })),
  settings: {
    fields: [
      {
        id: "displayName",
        dataset: "settings",
        key: "name",
        kind: "text",
        label: { en: "Name" },
        description: { en: "Shown on the package page." },
      },
    ],
  },
};
assert.doesNotThrow(() => validateManifest(storageManifest));
console.log("script package smoke passed");
