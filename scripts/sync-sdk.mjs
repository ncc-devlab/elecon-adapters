#!/usr/bin/env node
/**
 * Copy the core-owned SDK snapshot into this repository.
 *
 * The core checkout is read-only: only `git archive` is executed there. The
 * caller must pass an explicit commit or branch; uncommitted core changes are
 * never used.
 *
 * Usage:
 *   npm run sync:sdk -- --core /path/to/elecon --commit <sha>
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { computePaths, REVISION_FILE, REVISION_FORMAT, SYNC_PATHS } from "./sdk-revision.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith("--")) throw new Error(`unknown argument: ${argument}`);
    const [key, inline] = argument.slice(2).split("=", 2);
    const value = inline ?? argv[++index];
    if (!value) throw new Error(`missing value for --${key}`);
    values.set(key, value);
  }
  return values;
}

const args = parseArgs(process.argv.slice(2));
const core = resolve(args.get("core") ?? "");
if (!args.get("core")) throw new Error("usage: npm run sync:sdk -- --core <path> [--commit <sha>]");
const commit = args.get("commit") ?? "HEAD";

const resolved = execFileSync("git", ["-C", core, "rev-parse", `${commit}^{commit}`], {
  encoding: "utf8",
}).trim();
if (!/^[0-9a-f]{40}$/.test(resolved)) throw new Error("sdk_sync_commit");

const temporary = mkdtempSync(join(tmpdir(), "elecon-sdk-sync-"));
try {
  const archive = join(temporary, "sdk.tar");
  const bytes = execFileSync(
    "git",
    ["-C", core, "archive", "--format=tar", resolved, "--", ...SYNC_PATHS],
    { maxBuffer: 256 * 1024 * 1024 },
  );
  writeFileSync(archive, bytes);
  const staging = join(temporary, "staging");
  mkdirSync(staging);
  execFileSync("tar", ["-xf", archive, "-C", staging]);

  const stagedHashes = computePaths(staging);

  for (const path of SYNC_PATHS) {
    const target = join(repoRoot, path);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(staging, path), target, { recursive: true });
  }

  const copiedHashes = computePaths(repoRoot);
  for (const path of SYNC_PATHS) {
    if (stagedHashes[path] !== copiedHashes[path]) throw new Error(`sdk_sync_copy_mismatch: ${path}`);
  }

  const revision = {
    format: REVISION_FORMAT,
    coreCommit: resolved,
    syncedAt: new Date().toISOString(),
    paths: copiedHashes,
  };
  writeFileSync(join(repoRoot, REVISION_FILE), `${JSON.stringify(revision, null, 2)}\n`);
  console.log(`sdk_synced ${resolved}`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
