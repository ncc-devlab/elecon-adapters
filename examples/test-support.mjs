// Shared v1.0 contract validation helper for `examples/` tests.
// Compatible with both `@elecon/cli@1.0.0-alpha.3` and `>= 1.0.0-alpha.4`.
import assert from "node:assert/strict";
import { loadContract } from "@elecon/cli";
import { assertSerializableOutput } from "@elecon/sdk/testing";

const contract = loadContract();

export function validatorFor(schemaName) {
  const id = schemaName.startsWith("elecon.") ? schemaName : `elecon.${schemaName}`;
  const validate = contract.schemaFor(id, "1.0") ?? contract.schemaFor(id);
  if (!validate) throw new Error(`Unknown Elecon contract schema: ${id}`);
  return validate;
}

export function assertValidSchema(capability, output) {
  assertSerializableOutput(output);
  const validate = validatorFor(capability);
  assert.equal(
    validate(output),
    true,
    `${capability} schema validation failed: ${JSON.stringify(validate.errors)}`,
  );
  return output;
}
