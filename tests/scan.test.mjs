import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { scanRepository } from '../scripts/scan.mjs';

test('scan includes author docs and non-text assets, rejects links, and never reports secret content', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'elecon-scan-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'adapters'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'docs', 'fixture.md'), 'studentId: ' + ['2026', '947', '831'].join(''));
  writeFileSync(join(root, 'adapters', 'weights.bin'), '-----BEGIN ' + 'PRIVATE KEY-----\nsynthetic-key-content');
  symlinkSync(join(root, 'not-present'), join(root, 'adapters', 'link'));
  const result = scanRepository(root);
  assert.equal(result.files, 2);
  assert.ok(result.findings.some((finding) => finding.code === 'P3_student_id'));
  assert.ok(result.findings.some((finding) => finding.code === 'author_private_key'));
  assert.ok(result.findings.some((finding) => finding.code === 'author_input_link'));
  assert.doesNotMatch(JSON.stringify(result), /synthetic-key-content|2026947831/);
});
