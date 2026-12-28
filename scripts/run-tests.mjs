#!/usr/bin/env node
/**
 * Cross-version (Node 20+) test runner for community adapter packages.
 * Usage:
 *   node scripts/run-tests.mjs [package-dir-name...]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const packagesRoot = join(root, "school-scripts");

const targets = process.argv.slice(2);
const packageNames =
  targets.length > 0
    ? targets
    : readdirSync(packagesRoot, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_"))
        .map((e) => e.name)
        .sort();

const files = [];
for (const name of packageNames) {
  const testDir = join(packagesRoot, name, "tests");
  if (!existsSync(testDir)) continue;
  for (const entry of readdirSync(testDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".test.mjs")) {
      files.push(join(testDir, entry.name));
    }
  }
}
files.sort();

if (files.length === 0) {
  console.error("No test files found.");
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ["--import", "@elecon/cli/register-stdlib", "--test", ...files],
  { cwd: root, stdio: "inherit" },
);

process.exit(result.status ?? 1);
