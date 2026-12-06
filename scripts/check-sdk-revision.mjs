#!/usr/bin/env node
/** Fail when the core-owned SDK tree no longer matches SDK_REVISION.json. */
import { fileURLToPath } from "node:url";
import { computePaths, readRevision, SYNC_PATHS } from "./sdk-revision.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const revision = readRevision(repoRoot);
const actual = computePaths(repoRoot);

let failed = false;
for (const path of SYNC_PATHS) {
  if (actual[path] !== revision.paths[path]) {
    console.error(`sdk_revision_mismatch ${path}`);
    failed = true;
  }
}

if (failed) {
  console.error("Run `npm run sync:sdk -- --core <core-checkout> --commit <sha>` and commit the result.");
  process.exitCode = 1;
} else {
  console.log(`sdk_revision_ok ${revision.coreCommit}`);
}
