import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compilePackage, discoverPackages, writeBuild } from '../scripts/packages.mjs';
import { assertCapabilityResult } from '../scripts/test-support.mjs';
import { inspectSignedPackage, signPrepared, signingCli, verifyPackage } from '../vendor/tools/src/script/sign.ts';
import { projectFiles } from '../vendor/tools/src/script/package-input.ts';
import { unzip, writeZip, zipIndex } from '../vendor/tools/src/script/package-zip.ts';

const manifest = {
  sdkVersion: 28, id: 'community-test', version: '1.0.0', schoolId: 'example', name: 'Synthetic example',
  network: { origins: [] }, browser: false, accounts: [],
  capabilities: [{ id: 'notice.list', schema: 'elecon.notice.list', schemaVersion: '1.1' }],
};
const source = 'export const capabilities = { async "notice.list"() { return { items: [] }; } };';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'elecon-author-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const adapters = join(root, 'adapters');
  mkdirSync(adapters);
  function add(name = 'school-example', declared = manifest, text = source) {
    const directory = join(adapters, name);
    mkdirSync(directory);
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify(declared));
    if (text !== null) writeFileSync(join(directory, 'index.js'), text);
    return directory;
  }
  return { root, adapters, add };
}

test('discovery fails on empty roots, malformed manifests, missing entries and duplicate IDs', (t) => {
  const f = fixture(t);
  assert.throws(() => discoverPackages(f.adapters), /author_no_packages/);
  const dir = f.add();
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest).replace('"sdkVersion":28', '"sdkVersion":27,"sdkVersion":28'));
  assert.throws(() => discoverPackages(f.adapters), /script_duplicate_json_key/);
  writeFileSync(join(dir, 'manifest.json'), '{');
  assert.throws(() => discoverPackages(f.adapters));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, requestGraph: 'declarative' }));
  assert.throws(() => discoverPackages(f.adapters), /script_package_manifest_invalid/);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  rmSync(join(dir, 'index.js'));
  assert.throws(() => discoverPackages(f.adapters));
  writeFileSync(join(dir, 'index.js'), source);
  f.add('duplicate');
  assert.throws(() => discoverPackages(f.adapters), /author_duplicate_package_id/);
});

test('compilation bundles local ESM, retains host HTML import, never evaluates entry, and creates no keys', async (t) => {
  const f = fixture(t);
  const dir = f.add(undefined, manifest,
    'import { value } from "./part.js"; import { parseDocument } from "elecon:html";\n' +
    'throw new Error("must_not_execute"); export const capabilities = { "notice.list": () => ({items: value, parseDocument}) };');
  writeFileSync(join(dir, 'part.js'), 'export const value = [];');
  const [pkg] = discoverPackages(f.adapters);
  const result = await compilePackage(pkg);
  const code = result.files.get('index.js').toString();
  assert.match(code, /elecon:html/);
  assert.doesNotMatch(code, /from ["']\.\/part.js/);
  assert.equal(existsSync(join(f.root, '.elecon')), false);
  const out = writeBuild(pkg, result, join(f.root, 'dist'));
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'manifest.json'))), manifest);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'asset-map.json'))), {});
});

for (const [label, text] of [
  ['Node builtin', 'import fs from "node:fs"; export const capabilities = { fs };'],
  ['npm package', 'import value from "unavailable-package"; export const capabilities = { value };'],
  ['missing local import', 'import value from "./missing.js"; export const capabilities = { value };'],
  ['dynamic expression import', 'export const capabilities = { load: (path) => import(path) };'],
  ['CommonJS require', 'export const capabilities = { load: () => require("node:fs") };'],
  ['missing export', 'export const other = {};'],
]) {
  test(`compilation rejects ${label}`, async (t) => {
    const f = fixture(t);
    f.add(undefined, manifest, text);
    await assert.rejects(() => compilePackage(discoverPackages(f.adapters)[0]));
  });
}

test('source and assets cannot traverse outside a package or follow symbolic links', async (t) => {
  const f = fixture(t);
  const dir = f.add(undefined, manifest, 'import value from "../../outside.js"; export const capabilities = { value };');
  writeFileSync(join(f.root, 'outside.js'), 'export default 1;');
  const [pkg] = discoverPackages(f.adapters);
  await assert.rejects(() => compilePackage(pkg));
  writeFileSync(join(dir, 'index.js'), source);
  writeFileSync(join(dir, 'asset-map.json'), JSON.stringify({ 'data.json': '../../outside.js' }));
  await assert.rejects(() => compilePackage(pkg), /script_asset_map/);
  symlinkSync(join(f.root, 'outside.js'), join(dir, 'linked.js'));
  writeFileSync(join(dir, 'asset-map.json'), JSON.stringify({ 'data.json': 'linked.js' }));
  await assert.rejects(() => compilePackage(pkg), /script_input_link/);
  rmSync(join(dir, 'asset-map.json'));
  writeFileSync(join(dir, 'index.js'), 'import value from "./linked.js"; export const capabilities = { value };');
  await assert.rejects(() => compilePackage(pkg));
});

test('/4 checks reject historical SDK even though historical manifest validation still exists', async (t) => {
  const f = fixture(t);
  f.add(undefined, { ...manifest, sdkVersion: 27 });
  await assert.rejects(() => compilePackage(discoverPackages(f.adapters)[0]), /script_package_manifest_invalid/);
});

test('invalid UTF-8 source and private keys disguised as assets cannot enter a build', async (t) => {
  const f = fixture(t);
  const dir = f.add();
  const [pkg] = discoverPackages(f.adapters);
  writeFileSync(join(dir, 'index.js'), Buffer.concat([Buffer.from(source), Buffer.from([0xff])]));
  await assert.rejects(() => compilePackage(pkg));
  writeFileSync(join(dir, 'index.js'), source);
  writeFileSync(join(dir, 'asset-map.json'), JSON.stringify({ 'weights.bin': 'weights.bin' }));
  writeFileSync(join(dir, 'weights.bin'), '-----BEGIN ' + 'PRIVATE KEY-----\nsynthetic-content');
  await assert.rejects(() => compilePackage(pkg), /author_private_key/);
});

test('build, sign and inspect preserve binary assets and reject modified payloads and blobs', async (t) => {
  const f = fixture(t);
  const dir = f.add();
  const bytes = Buffer.from([0, 255, 13, 10, 127]);
  writeFileSync(join(dir, 'data.bin'), bytes);
  writeFileSync(join(dir, 'asset-map.json'), JSON.stringify({ 'assets/data.bin': 'data.bin' }));
  const [pkg] = discoverPackages(f.adapters);
  const project = await compilePackage(pkg);
  const output = writeBuild(pkg, project, join(f.root, 'dist'));
  const rebuilt = projectFiles(join(output, 'index.js'), output, 'index.js', join(output, 'asset-map.json'));
  assert.deepEqual(rebuilt.files.get('assets/data.bin'), bytes);
  const key = generateKeyPairSync('ed25519').privateKey;
  const signed = signPrepared(manifest, rebuilt, key);
  assert.equal(inspectSignedPackage(signed).packageId, manifest.id);
  assert.equal(inspectSignedPackage(signed).files.length, 2);
  assert.deepEqual(signPrepared(manifest, rebuilt, key), signed);
  const physical = new Map([...zipIndex(signed)].map(([name, entry]) => [name, unzip(entry)]));
  const tamperedDescriptor = new Map(physical);
  tamperedDescriptor.set('package.json', Buffer.from(physical.get('package.json').toString().replace('Synthetic example', 'Different example')));
  assert.throws(() => verifyPackage(writeZip(tamperedDescriptor)), /script_signature_invalid/);
  const blobPath = [...physical.keys()].find((name) => name.startsWith('blobs/'));
  const tamperedBlob = new Map(physical);
  tamperedBlob.set(blobPath, Buffer.from('corrupted'));
  assert.throws(() => verifyPackage(writeZip(tamperedBlob)));
  const keyPath = join(f.root, 'temporary.pem');
  writeFileSync(keyPath, key.export({ type: 'pkcs8', format: 'pem' }));
  const signedPath = join(f.root, 'test.eleconpkg');
  const info = signingCli(['sign', '--manifest', join(output, 'manifest.json'), '--source', join(output, 'index.js'),
    '--assets', join(output, 'asset-map.json'), '--key', keyPath, '--out', signedPath]);
  assert.deepEqual(signingCli(['inspect', '--package', signedPath]), info);
  assert.equal(info.digest, inspectSignedPackage(signed).digest);
});

test('build and signing preserve legal asset paths named __proto__ and constructor', async (t) => {
  const f = fixture(t);
  const dir = f.add();
  const protoBytes = Buffer.from([0, 255, 13]);
  const constructorBytes = Buffer.from([10, 127, 255]);
  writeFileSync(join(dir, 'proto.bin'), protoBytes);
  writeFileSync(join(dir, 'constructor.bin'), constructorBytes);
  writeFileSync(join(dir, 'asset-map.json'), '{"__proto__":"proto.bin","constructor":"constructor.bin"}');
  const [pkg] = discoverPackages(f.adapters);
  const project = await compilePackage(pkg);
  const output = writeBuild(pkg, project, join(f.root, 'dist'));
  const mapping = JSON.parse(readFileSync(join(output, 'asset-map.json')));
  assert.deepEqual(Object.keys(mapping).sort(), ['__proto__', 'constructor']);
  const rebuilt = projectFiles(join(output, 'index.js'), output, 'index.js', join(output, 'asset-map.json'));
  assert.deepEqual(rebuilt.files.get('__proto__'), protoBytes);
  assert.deepEqual(rebuilt.files.get('constructor'), constructorBytes);
  const key = generateKeyPairSync('ed25519').privateKey;
  const signed = signPrepared(manifest, rebuilt, key);
  assert.deepEqual(signPrepared(manifest, project, key), signed);
  assert.deepEqual(inspectSignedPackage(signed).files.map(({ path }) => path), ['__proto__', 'constructor', 'index.js']);
});

test('output schema helper uses exact versions and rejects malformed results', () => {
  assertCapabilityResult(manifest.capabilities[0], { items: [] });
  assert.throws(() => assertCapabilityResult(manifest.capabilities[0], { items: [{ title: 'Incomplete' }] }));
  assert.throws(() => assertCapabilityResult({ ...manifest.capabilities[0], schemaVersion: '99.0' }, { items: [] }));
});
