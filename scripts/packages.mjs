import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { validateManifest } from '../vendor/tools/src/script/package.ts';
import { preparePackage } from '../vendor/tools/src/script/sign.ts';
import { projectFiles, readBounded, readProjectJson, utf8 } from '../vendor/tools/src/script/package-input.ts';
import { ENTRY_LIMIT } from '../vendor/tools/src/script/package-zip.ts';
import { containsPrivateKey } from './scan.mjs';

export const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const placeholderPublisher = { algorithm: 'ed25519', value: Buffer.alloc(32).toString('base64') };

function inside(root, path) {
  const name = relative(root, path);
  return name && name !== '..' && !name.startsWith(`..${sep}`) && !isAbsolute(name);
}

function regularProjectFile(root, path) {
  if (!inside(root, path)) throw new Error('author_import_outside_package');
  let current = root;
  for (const part of relative(root, path).split(sep)) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) throw new Error('author_input_link');
  }
  if (!lstatSync(path).isFile()) throw new Error('author_input_not_file');
  return path;
}

/** Every non-hidden child directory is an active package; malformed packages never disappear. */
export function discoverPackages(root = join(repositoryRoot, 'adapters')) {
  if (!existsSync(root) || lstatSync(root).isSymbolicLink()) throw new Error('author_packages_root_invalid');
  root = realpathSync(root);
  const packages = [];
  const ids = new Set();
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isSymbolicLink()) throw new Error('author_input_link');
    if (!entry.isDirectory()) continue;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(entry.name)) throw new Error('author_directory_invalid');
    const directory = join(root, entry.name);
    const manifestPath = join(directory, 'manifest.json');
    const manifest = readProjectJson(directory, manifestPath);
    validateManifest(manifest);
    if (ids.has(manifest.id)) throw new Error('author_duplicate_package_id');
    ids.add(manifest.id);
    regularProjectFile(directory, join(directory, 'index.js'));
    packages.push({ name: entry.name, directory, manifest, manifestPath });
  }
  if (!packages.length) throw new Error('author_no_packages');
  return packages;
}

function checkModuleSyntax(source, path) {
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  function visit(node) {
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          (node.arguments.length !== 1 || !ts.isStringLiteral(node.arguments[0]))) {
        throw new Error('author_dynamic_import');
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        throw new Error('author_commonjs_unsupported');
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
}

/** Build ordinary local ESM; the only unresolved module supplied by the host is elecon:html. */
export async function compilePackage(pkg) {
  const root = realpathSync(pkg.directory);
  const result = await build({
    absWorkingDir: root,
    entryPoints: [join(root, 'index.js')],
    outfile: 'index.js',
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'inline',
    metafile: true,
    logLevel: 'silent',
    plugins: [{
      name: 'source-package-modules',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, (args) => {
          if (args.path === 'elecon:html') return { path: args.path, external: true };
          if (args.kind !== 'entry-point' && !args.path.startsWith('./') && !args.path.startsWith('../')) {
            throw new Error('author_import_unsupported');
          }
          const base = resolve(args.resolveDir || root, args.path);
          const candidate = [base, `${base}.js`, `${base}.mjs`, `${base}.json`].find((file) => existsSync(file));
          if (!candidate) throw new Error('author_import_missing');
          return { path: regularProjectFile(root, candidate) };
        });
        builder.onLoad({ filter: /.*/ }, (args) => {
          const extension = extname(args.path);
          if (!['.js', '.mjs', '.json'].includes(extension)) throw new Error('author_module_type_unsupported');
          const contents = utf8(readBounded(args.path, ENTRY_LIMIT, true));
          if (extension !== '.json') checkModuleSyntax(contents, args.path);
          return { contents, loader: extension === '.json' ? 'json' : 'js', resolveDir: dirname(args.path) };
        });
      },
    }],
  });
  if (result.warnings.length) throw new Error('author_compile_warning');
  if (!Object.values(result.metafile.outputs).some((output) => output.exports.includes('capabilities'))) {
    throw new Error('author_capabilities_export_missing');
  }
  const assetMap = join(root, 'asset-map.json');
  const project = projectFiles(join(root, 'index.js'), root, 'index.js', existsSync(assetMap) ? assetMap : undefined,
    [pkg.manifestPath, assetMap]);
  project.files.set('index.js', Buffer.from(result.outputFiles[0].contents));
  for (const bytes of project.files.values()) {
    if (containsPrivateKey(bytes)) throw new Error('author_private_key');
  }
  // The core's /4 descriptor validator checks SDK, file limits and checkin assets.
  // This placeholder is only an in-memory structural check, never a publisher or signature.
  preparePackage(pkg.manifest, project, placeholderPublisher);
  return project;
}

export async function checkPackages(root = join(repositoryRoot, 'adapters')) {
  const packages = discoverPackages(root);
  for (const pkg of packages) await compilePackage(pkg);
  return packages;
}

/** Stage a complete signing input without credentials, keys, or source evaluation. */
export function writeBuild(pkg, project, outputRoot = join(repositoryRoot, 'dist')) {
  if (existsSync(outputRoot) && lstatSync(outputRoot).isSymbolicLink()) throw new Error('author_output_link');
  mkdirSync(outputRoot, { recursive: true });
  const destination = join(outputRoot, pkg.name);
  if (existsSync(destination) && lstatSync(destination).isSymbolicLink()) throw new Error('author_output_link');
  const temporary = mkdtempSync(join(outputRoot, '.build-'));
  try {
    writeFileSync(join(temporary, 'manifest.json'), `${JSON.stringify(pkg.manifest, null, 2)}\n`);
    writeFileSync(join(temporary, 'index.js'), project.files.get(project.entry));
    const assets = Object.create(null);
    for (const [logical, bytes] of project.files) {
      if (logical === project.entry) continue;
      const path = `assets/${createHash('sha256').update(bytes).digest('hex')}`;
      mkdirSync(join(temporary, 'assets'), { recursive: true });
      writeFileSync(join(temporary, path), bytes);
      assets[logical] = path;
    }
    writeFileSync(join(temporary, 'asset-map.json'), `${JSON.stringify(assets, null, 2)}\n`);
    rmSync(destination, { recursive: true, force: true });
    renameSync(temporary, destination);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  return destination;
}

export async function packagesCli(args) {
  const [command, ...options] = args;
  if (!['list', 'check', 'build'].includes(command) || options.length > 1 ||
      (options.length && !/^--adapter=[A-Za-z0-9][A-Za-z0-9._-]*$/.test(options[0]))) {
    throw new Error('author_usage: list|check|build [--adapter=<directory>]');
  }
  let packages = discoverPackages();
  if (options.length) {
    packages = packages.filter((pkg) => pkg.name === options[0].slice('--adapter='.length));
    if (!packages.length) throw new Error('author_package_not_found');
  }
  // Finish all checks before touching dist, so a broken later package does not leave a partial build.
  const compiled = command === 'list' ? [] : await Promise.all(packages.map(compilePackage));
  return packages.map((pkg, index) => ({
    directory: pkg.name,
    id: pkg.manifest.id,
    version: pkg.manifest.version,
    ...(command === 'build' ? { output: relative(repositoryRoot, writeBuild(pkg, compiled[index])) } : {}),
  }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(await packagesCli(process.argv.slice(2)), null, 2));
  } catch (error) {
    // Compiler diagnostics can contain literal credentials; do not echo source snippets.
    console.error(/^author_[a-z_]+/.test(error.message) || /^script_[a-z_]+$/.test(error.message)
      ? error.message : 'author_check_failed');
    process.exitCode = 1;
  }
}
