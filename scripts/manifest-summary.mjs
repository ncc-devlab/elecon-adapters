#!/usr/bin/env node
/**
 * Generates a Markdown Manifest & Permission Summary table for all adapters
 * under `school-scripts/` (used locally for review and written to
 * `$GITHUB_STEP_SUMMARY` in zero-secret PR CI).
 * Works seamlessly on both `@elecon/cli@1.0.0-alpha.3` and `>= 1.0.0-alpha.4`.
 */
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compilePackageProject } from "@elecon/cli";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const packagesRoot = join(root, "school-scripts");

function hasEntry(dir) {
  return (
    existsSync(join(dir, "elecon.package.ts")) ||
    existsSync(join(dir, "elecon.package.mts")) ||
    existsSync(join(dir, "elecon.package.js")) ||
    existsSync(join(dir, "elecon.package.mjs"))
  );
}

const projects = readdirSync(packagesRoot, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_"))
  .map((e) => join(packagesRoot, e.name))
  .filter(hasEntry)
  .sort();

const rows = [];
for (const dir of projects) {
  const compiled = await compilePackageProject(dir);
  for (const item of compiled) {
    const manifest = item.source.manifest;
    const origins = manifest.network?.origins ?? [];
    const caps = (manifest.capabilities ?? []).map((c) => c.id);
    const originsCell =
      origins.length === 0
        ? "_none_"
        : origins
            .map((o) => (item.nonAcademicOrigins.includes(o) ? `**${o}** (non-edu)` : `\`${o}\``))
            .join("<br>");
    const permsCell =
      item.permissions.length > 0 ? item.permissions.map((p) => `\`${p}\``).join(", ") : "_none_";
    rows.push(
      `| \`${manifest.id}\` | \`${manifest.version}\` | \`${manifest.schoolId}\` | ${caps.length} (${caps.map((c) => `\`${c}\``).join(", ")}) | ${originsCell} | ${permsCell} |`,
    );
  }
}

const markdown = [
  "### Elecon Official Adapters · Manifest & Permission Summary",
  "",
  "| Package ID | Version | School ID | Capabilities | Declared Origins | Permissions |",
  "|---|---|---|---|---|---|",
  ...rows,
  "",
].join("\n");

console.log(markdown);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, "utf8");
}
