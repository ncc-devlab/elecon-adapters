/**
 * Static validation for every package in this repository.
 *
 * This never executes school code. It validates the manifest against the
 * vendored core contract, applies the same network / capability / localization
 * policy as the host packager, and builds the exact file map that would be
 * signed. Signing is intentionally out of scope here: release keys must never
 * be available to pull-request CI.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { preparePackage } from "../tools/src/script/sign.js";
import { projectFiles } from "../tools/src/script/package-input.js";
import { schoolProject } from "../tools/src/script/school-packages.js";
import { buildXidianSources } from "../tools/src/script/xidian.js";
import { buildChaoxingSources } from "../tools/src/script/chaoxing.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const schoolScripts = join(root, "school-scripts");
const validationKey = {
  algorithm: "ed25519" as const,
  value: Buffer.alloc(32, 7).toString("base64"),
};

function readManifest(directory: string) {
  return JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
}

function checkCommunity(directory: string) {
  const manifest = readManifest(directory);
  const project = projectFiles(join(directory, "src/index.js"), directory, "src/index.js");
  preparePackage(manifest, project, validationKey);
  return manifest.id as string;
}

async function main() {
  const community = readdirSync(schoolScripts)
    .filter((name) => {
      const directory = join(schoolScripts, name);
      return (
        statSync(directory).isDirectory() &&
        !name.startsWith("_") &&
        name !== "test-support" &&
        name !== "xidian" &&
        name !== "xidian-chaoxing"
      );
    })
    .sort();

  const checked: string[] = [];
  for (const name of community) checked.push(checkCommunity(join(schoolScripts, name)));

  for (const [name, source] of await buildXidianSources()) {
    preparePackage(source.manifest, schoolProject(source), validationKey);
    checked.push(name);
  }
  for (const [name, source] of await buildChaoxingSources()) {
    preparePackage(source.manifest, schoolProject(source), validationKey);
    checked.push(name);
  }

  console.log(`packages_validated ${checked.length}: ${checked.join(", ")}`);
}

await main();
