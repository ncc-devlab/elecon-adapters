/** ADR-052: independently installable, school-bound Chaoxing enhancements. */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { type SchoolSource, schoolPackages } from "./school-packages.js";

const root = fileURLToPath(new URL("../../../school-scripts/xidian-chaoxing/", import.meta.url));
const banner = `/*! Copyright 2026 elecon contributors.
 * SPDX-License-Identifier: MPL-2.0
 * Protocol adaptation sources: school-scripts/xidian-chaoxing/src/; license and
 * provenance: school-scripts/xidian-chaoxing/LICENSE and README.md in the elecon repository.
 */`;

/** Compile only; esbuild and signPrepared never evaluate the enhancement module. */
export async function buildChaoxingSources(): Promise<Map<string, SchoolSource>> {
  const packages = new Map<string, SchoolSource>();
  const baseAssets = new Map([
    ["licenses/LICENSE.txt", await readFile(join(root, "LICENSE"))],
    ["assets/checkin.html", await readFile(join(root, "assets/checkin.html"))],
  ]);
  for (const [entry, manifestFile] of [
    ["undergraduate.js", "manifest.json"],
    ["postgraduate.js", "postgraduate.manifest.json"],
  ]) {
    const manifest = JSON.parse(await readFile(join(root, manifestFile!), "utf8"));
    const outdir = join(root, "dist");
    const output = await build({
      absWorkingDir: root,
      entryPoints: { adapter: join(root, "src", entry!) },
      outdir,
      bundle: true,
      splitting: true,
      chunkNames: "chunks/[name]-[hash]",
      outExtension: { ".js": ".mjs" },
      write: false,
      format: "esm",
      platform: "neutral",
      target: "es2020",
      external: ["elecon:html"],
      legalComments: "inline",
      banner: { js: banner },
      charset: "utf8",
      logLevel: "silent",
    });
    let source: string | undefined;
    const assets = new Map(baseAssets);
    for (const file of output.outputFiles) {
      const logical = `dist/${relative(outdir, file.path).replaceAll("\\", "/")}`;
      if (logical === "dist/adapter.mjs") {
        source = file.text;
      } else {
        assets.set(logical, Buffer.from(file.contents));
      }
    }
    packages.set(`${manifest.id}.eleconpkg`, { manifest, source: source!, assets });
  }
  return packages;
}

export async function buildChaoxingPackages(): Promise<Map<string, Buffer>> {
  return schoolPackages(await buildChaoxingSources(), "school-scripts/xidian-chaoxing/signed");
}

export async function writeChaoxingPackages(outputDirectory: string): Promise<void> {
  const packages = await buildChaoxingPackages();
  await mkdir(outputDirectory, { recursive: true });
  for (const [name, content] of packages) {
    const output = join(outputDirectory, name);
    const temporary = join(dirname(output), `.chaoxing-${randomBytes(12).toString("hex")}.tmp`);
    try {
      await writeFile(temporary, content, { flag: "wx" });
      await rename(temporary, output);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (resolve(outputDirectory) !== resolve(root, "signed")) {
    await writeFile(join(outputDirectory, "CHAOXING-LICENSE.txt"), await readFile(join(root, "LICENSE")));
  }
  for (const name of [
    "enhancement-xidian-undergraduate-chaoxing.elecon.json",
    "enhancement-xidian-postgraduate-chaoxing.elecon.json",
  ]) {
    await rm(join(outputDirectory, name), { force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 0 && (args.length !== 2 || args[0] !== "--out-dir" || !args[1])) {
      throw new Error("usage: --out-dir directory");
    }
    const caller =
      process.env.npm_lifecycle_event === "scripts:chaoxing" && process.env.INIT_CWD
        ? process.env.INIT_CWD
        : process.cwd();
    await writeChaoxingPackages(args[1] ? resolve(caller, args[1]) : join(root, "dist"));
    console.log("chaoxing_packages_created");
  } catch {
    console.error("chaoxing_package_build_failed");
    process.exitCode = 1;
  }
}
