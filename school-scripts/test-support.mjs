import { pathToFileURL } from "node:url";
import { loadContract } from "@elecon/cli";

const contract = loadContract();

/** Import a package module directly under `--import @elecon/cli/register-stdlib`. */
export async function loadPackage(entry) {
  return import(pathToFileURL(entry).href);
}

/** Look up the exact v1.0 schema validator from `@elecon/cli`'s bundled contract. */
export function validatorFor(schemaName) {
  const id = schemaName.startsWith("elecon.") ? schemaName : `elecon.${schemaName}`;
  const validate = contract.schemaFor(id, "1.0") ?? contract.schemaFor(id);
  if (!validate) throw new Error(`Unknown Elecon contract schema: ${id}`);
  return validate;
}
