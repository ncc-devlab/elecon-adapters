import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanFile } from '../vendor/tools/src/scanner/index.ts';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const textExtension = /\.(?:json|html?|txt|md|mjs|js|ts|csv|xml|py|ya?ml)$/i;
const privateKeyHeader = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/;
const roots = ['adapters', 'scripts', 'tests', 'docs', '.github', 'README.md', 'CONTRIBUTING.md', 'AGENTS.md'];

export const containsPrivateKey = (content) => privateKeyHeader.test(content.toString('latin1'));

/** Explicit author roots: never follows links, never walks ignored local research or vendor. */
export function scanRepository(root = repositoryRoot) {
  const findings = [];
  let files = 0;
  function walk(path) {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      findings.push({ file: relative(root, path), line: 1, level: 'error', code: 'author_input_link' });
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path).sort()) walk(join(path, entry));
      return;
    }
    if (!stat.isFile()) {
      findings.push({ file: relative(root, path), line: 1, level: 'error', code: 'author_input_not_file' });
      return;
    }
    files++;
    // Scan PEM headers even in a renamed binary asset; no private-key text is logged.
    const content = readFileSync(path);
    if (containsPrivateKey(content)) {
      findings.push({ file: relative(root, path), line: 1, level: 'error', code: 'author_private_key' });
    }
    if (textExtension.test(path)) {
      for (const { line, level, code } of scanFile(path)) {
        findings.push({ file: relative(root, path), line, level, code });
      }
    }
  }
  for (const name of roots) {
    const path = join(root, name);
    // existsSync follows links, so lstat also checks a dangling link when present.
    try { lstatSync(path); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    walk(path);
  }
  return { files, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error('author_scan_usage');
    const { files, findings } = scanRepository();
    for (const finding of findings) console.log(`${finding.file}:${finding.line} ${finding.level} ${finding.code}`);
    const errors = findings.filter((finding) => finding.level === 'error').length;
    console.log(`Scanned ${files} author files: ${errors} errors, ${findings.length - errors} warnings.`);
    if (errors) process.exitCode = 1;
  } catch {
    console.error('author_scan_failed');
    process.exitCode = 1;
  }
}
