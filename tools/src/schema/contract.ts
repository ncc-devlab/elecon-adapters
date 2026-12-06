/** Exact domain schema versions shared by current source-package tests. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const contractDir = fileURLToPath(new URL("../../../contract", import.meta.url));
interface RegistryEntry {
  emits: { schema: string; schemaVersion: string };
  params?: { schema: string; schemaVersion: string };
}
interface Contract {
  registry: Record<string, RegistryEntry>;
  schemaFor: (id: string, version?: string) => ValidateFunction | undefined;
}
function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}
export function loadContract(): Contract {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);

  const registryRaw = readJson<{ capabilities: Record<string, RegistryEntry> }>(
    join(contractDir, "capability", "registry.json"),
  );

  const schemaDir = join(contractDir, "schema");
  for (const file of readdirSync(schemaDir)) {
    if (!file.endsWith(".schema.json")) continue;
    const schema = readJson<Record<string, unknown>>(join(schemaDir, file));
    const id = typeof schema.$id === "string" ? schema.$id : undefined;
    if (id && !ajv.getSchema(id)) {
      ajv.addSchema(schema);
    }
  }

  const schemaVersions = new Map<string, ValidateFunction>();
  for (const entry of Object.values(registryRaw.capabilities)) {
    for (const descriptor of [entry.emits, entry.params]) {
      if (!descriptor) continue;
      const current = ajv.getSchema(descriptor.schema);
      if (current) schemaVersions.set(`${descriptor.schema}\0${descriptor.schemaVersion}`, current);
    }
  }

  return {
    registry: registryRaw.capabilities,
    schemaFor: (id, version) =>
      version == null
        ? (ajv.getSchema(id) as ValidateFunction | undefined)
        : schemaVersions.get(`${id}\0${version}`),
  };
}
