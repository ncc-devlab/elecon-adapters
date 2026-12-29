#!/usr/bin/env node
/**
 * Generic committable signing script for official adapter packages.
 *
 * Requires an explicit external Ed25519 private key via `--key <pem>` or
 * `ELECON_SCRIPT_KEY` and fails closed when the key file is missing.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const eleconBin = resolve(repoRoot, "node_modules/.bin/elecon");

const OFFICIAL_TARGETS = ["xidian", "fudan", "xjt", "thu"];

function expandHome(input) {
  if (!input) return input;
  if (input === "~") return homedir();
  if (input.startsWith("~/")) return resolve(homedir(), input.slice(2));
  return resolve(input);
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return { flags, positionals };
}

function usage() {
  console.log(`Usage:
  npm run sign -- --target <xidian|fudan|xjt|thu|all> --key <path/to/official.pem> [--out-dir <dir>] [--sync-client <dir>]
  npm run sign -- --project <path/to/pkg> --key <path/to/key.pem> [--out-dir <dir>]

Environment:
  ELECON_SCRIPT_KEY   Fallback signing key path when --key is omitted (fail-closed).`);
}

const { flags, positionals } = parseArgs(process.argv.slice(2));
if (flags.help || positionals.includes("help")) {
  usage();
  process.exit(0);
}

const rawKey = flags.key || process.env.ELECON_SCRIPT_KEY;
if (!rawKey) {
  console.error("Missing signing key: pass --key <pem> or set ELECON_SCRIPT_KEY.");
  process.exit(2);
}
const keyPath = expandHome(rawKey);
if (!existsSync(keyPath)) {
  console.error(`Signing key not found (fail-closed): ${keyPath}`);
  process.exit(1);
}

const projects = [];
if (flags.project) {
  const projDir = expandHome(flags.project);
  projects.push({
    name: projDir,
    projectDir: projDir,
    outDir: flags["out-dir"] ? expandHome(flags["out-dir"]) : join(projDir, "signed"),
  });
} else {
  const requested = String(flags.target || positionals[0] || "all");
  const targets = requested === "all" ? OFFICIAL_TARGETS : requested.split(",").map((s) => s.trim()).filter(Boolean);
  for (const name of targets) {
    const projectDir = resolve(repoRoot, "school-scripts", name);
    if (!existsSync(projectDir)) {
      console.error(`Unknown adapter target: ${name} (${projectDir} does not exist)`);
      process.exit(2);
    }
    projects.push({
      name,
      projectDir,
      outDir: flags["out-dir"] ? expandHome(flags["out-dir"]) : join(projectDir, "signed"),
    });
  }
}

const syncClientDir = flags["sync-client"] ? expandHome(flags["sync-client"]) : null;
if (syncClientDir) {
  mkdirSync(syncClientDir, { recursive: true });
}

for (const item of projects) {
  mkdirSync(item.outDir, { recursive: true });
  console.log(`\n==> Building & signing ${item.name} -> ${item.outDir}`);
  const result = spawnSync(
    eleconBin,
    ["build", "--project", item.projectDir, "--out-dir", item.outDir, "--key", keyPath],
    {
      cwd: repoRoot,
      stdio: "inherit",
      env: { ...process.env, ELECON_SCRIPT_KEY: keyPath },
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);

  if (syncClientDir && item.name === "xidian") {
    for (const file of readdirSync(item.outDir)) {
      if (file.endsWith(".eleconpkg")) {
        const src = join(item.outDir, file);
        const dest = join(syncClientDir, file);
        copyFileSync(src, dest);
        console.log(`Synced bundled asset: ${dest}`);
      }
    }
  }
}
