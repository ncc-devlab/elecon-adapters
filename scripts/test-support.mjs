/** Offline test helpers only. Production author checks never import school code. */
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { loadContract } from '../vendor/tools/src/schema/contract.ts';

let contract;
export function assertImplementedCapabilities(manifest, module) {
  assert.deepEqual(Object.keys(module.capabilities).sort(), manifest.capabilities.map(({ id }) => id).sort());
  for (const handler of Object.values(module.capabilities)) assert.equal(typeof handler, 'function');
}

export function assertCapabilityResult(capability, result) {
  contract ??= loadContract();
  const registered = contract.registry[capability.id];
  assert.ok(registered, `Unregistered capability: ${capability.id}`);
  assert.equal(capability.schema, registered.emits.schema);
  const validate = contract.schemaFor(capability.schema, capability.schemaVersion);
  assert.ok(validate, `Unsupported output schema: ${capability.id}@${capability.schemaVersion}`);
  assert.ok(validate(result), `Invalid ${capability.id} output: ${JSON.stringify(validate.errors)}`);
}

export async function loadAdapter(entry) {
  const path = entry instanceof URL ? fileURLToPath(entry) : resolve(entry);
  const { outputFiles } = await build({
    entryPoints: [path], absWorkingDir: dirname(path), bundle: true, write: false,
    format: 'esm', platform: 'node', target: 'es2022', logLevel: 'silent',
    alias: { 'elecon:html': fileURLToPath(new URL('../vendor/adapters/_stdlib/html.bundle.js', import.meta.url)) },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
