import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const stdlib = fileURLToPath(new URL("../client/assets/stdlib/html.bundle.js", import.meta.url));
const schemas = fileURLToPath(new URL("../contract/schema/", import.meta.url));

/** Bundle a package entry with the host's built-in elecon:html module stubbed. */
export async function loadPackage(entry) {
  const compiled = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    alias: { "elecon:html": stdlib },
  });
  const url = `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`;
  return import(url);
}

export function validatorFor(schemaName) {
  const ajv = new Ajv2020({ strict: true });
  addFormats(ajv);
  return ajv.compile(JSON.parse(readFileSync(schemas + schemaName + ".schema.json", "utf8")));
}
