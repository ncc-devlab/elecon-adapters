/**
 * Shared SDK revision helpers.
 *
 * The core repository is the source of truth for contract/, tools/ and the
 * authoring templates. adapters copies a pinned commit and records a
 * deterministic tree hash so CI can detect hand edits or forgotten syncs.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const REVISION_FILE = "SDK_REVISION.json";
export const REVISION_FORMAT = "elecon-adapters/sdk-revision/v1";

/** Core-owned paths. Never edit these by hand; run `npm run sync:sdk`. */
export const SYNC_PATHS = [
  "contract",
  "tools",
  "school-scripts/_template",
  "school-scripts/test-support",
  "client/assets/stdlib/html.bundle.js",
];

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function compareNames(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/**
 * Hash a file or directory as: for every file in sorted order,
 * `kind\0posixPath\0sha256(content)\n`, then SHA-256 the whole stream.
 * Paths are relative to the repository root so CI and local runs agree.
 */
export function hashPath(repoRoot, path) {
  const absolute = join(repoRoot, path);
  const stat = statSync(absolute);
  const hash = createHash("sha256");
  const add = (filePath, bytes) => {
    hash.update("file\0");
    hash.update(relative(repoRoot, filePath).split(sep).join("/"));
    hash.update("\0");
    hash.update(digest(bytes));
    hash.update("\n");
  };
  if (stat.isFile()) {
    add(absolute, readFileSync(absolute));
  } else if (stat.isDirectory()) {
    const walk = (directory) => {
      for (const entry of readdirSync(directory, { withFileTypes: true }).sort(compareNames)) {
        const child = join(directory, entry.name);
        if (entry.isDirectory()) walk(child);
        else if (entry.isFile()) add(child, readFileSync(child));
        else throw new Error(`sdk_sync_unsupported_entry: ${child}`);
      }
    };
    walk(absolute);
  } else {
    throw new Error(`sdk_sync_unsupported_path: ${absolute}`);
  }
  return hash.digest("hex");
}

export function computePaths(repoRoot, paths = SYNC_PATHS) {
  return Object.fromEntries(paths.map((path) => [path, hashPath(repoRoot, path)]));
}

export function readRevision(repoRoot) {
  const file = join(repoRoot, REVISION_FILE);
  const revision = JSON.parse(readFileSync(file, "utf8"));
  if (revision?.format !== REVISION_FORMAT) throw new Error("sdk_revision_format");
  if (typeof revision.coreCommit !== "string" || !/^[0-9a-f]{40}$/.test(revision.coreCommit)) {
    throw new Error("sdk_revision_commit");
  }
  const expected = [...SYNC_PATHS].sort().join("\n");
  const actual = Object.keys(revision.paths ?? {}).sort().join("\n");
  if (actual !== expected) throw new Error("sdk_revision_paths");
  return revision;
}
