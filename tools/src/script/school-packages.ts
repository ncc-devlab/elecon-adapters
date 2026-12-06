import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadKey, preparePackage, publisherKey, signPrepared, verifyPackage } from "./sign.js";

export type SchoolSource = {
  manifest: Record<string, unknown> & { id: string; schoolId: string; version: string };
  source: string;
  assets: ReadonlyMap<string, Buffer>;
};
export function schoolProject({ source, assets }: SchoolSource) {
  const entry = "dist/adapter.mjs";
  return { entry, files: new Map([[entry, Buffer.from(source)], ...assets]) };
}
const root = fileURLToPath(new URL("../../../", import.meta.url));

/** A checkout without the author's key can reproduce and verify the frozen payload. */
export function schoolPackages(sources: Map<string, SchoolSource>, artifactDirectory: string) {
  const local = join(root, ".elecon/keys/daily-test.pem");
  const path = process.env.ELECON_SCRIPT_KEY || (existsSync(local) ? local : undefined);
  const key = path ? loadKey(resolve(path), false) : null;
  const publishedFingerprint = "12a963821823cb0b6ea862ee583ecbb8cabf5e099850b2c96e2c8b341cfa2baf";
  const result = new Map<string, Buffer>();
  for (const [name, input] of sources) {
    const { manifest } = input;
    const project = schoolProject(input);
    const artifactPath = join(root, artifactDirectory, name);
    const artifact = existsSync(artifactPath) ? readFileSync(artifactPath) : undefined;
    const verified = artifact ? verifyPackage(artifact) : undefined;
    const pub = key ? publisherKey(key) : verified?.desc.publicKey;
    if (
      !pub ||
      createHash("sha256").update(Buffer.from(pub.value, "base64")).digest("hex") !== publishedFingerprint ||
      (verified && pub.value !== verified.desc.publicKey.value)
    )
      throw new Error(`Publisher mismatch or missing signature for ${name}`);
    const expected = preparePackage(manifest, project, pub);
    if (verified?.payload.equals(expected) && artifact) {
      result.set(name, artifact);
    } else if (key) {
      result.set(name, signPrepared(manifest, project, key));
    } else {
      throw new Error(`Changed school source requires a publisher signature: ${name}`);
    }
  }
  return result;
}
