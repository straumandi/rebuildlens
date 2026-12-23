import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const docs = [
  'README.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'SUPPORT.md',
  'CODE_OF_CONDUCT.md',
  'docs/STATUS.md',
  'docs/COMPATIBILITY.md',
  'docs/RELEASE_CHECK_RECORD.md',
  'docs/LICENSE_REVIEW.md',
  'docs/FIRST_USE_REVIEW.md',
  'docs/engineering/THREAT_MODEL.md',
  'docs/RELEASE_READINESS.md',
];
test('documentation links resolve locally and images retain meaningful alt text', () => {
  let links = 0;
  for (const name of docs) {
    const text = read(name);
    assert.doesNotMatch(text, /\/Users\/|\/home\/[a-z]|Bearer [a-f0-9-]{20,}/, name);
    for (const match of text.matchAll(/(!?)\[([^\]]*)\]\(([^)]+)\)/g)) {
      const [, image, label, link] = match;
      if (image) assert.ok(label.trim().length >= 8, `${name}: useful image alt text`);
      if (/^(https?:|mailto:|#)/.test(link)) continue;
      const file = decodeURIComponent(link.split('#')[0]);
      assert.ok(fs.existsSync(path.resolve(root, path.dirname(name), file)), `${name}: ${link}`);
      links++;
    }
  }
  assert.ok(links >= 20, 'Exercise the real documentation link graph');
});
test('issue forms keep required privacy and reproduction fields', () => {
  // The pinned formatter's YAML parser validates syntax as part of format:check.
  for (const name of ['bug_report.yml', 'feature_request.yml', 'config.yml']) {
    const text = read(path.join('.github/ISSUE_TEMPLATE', name));
    assert.doesNotMatch(text, /\/Users\/|token:|password:/i);
    if (name === 'bug_report.yml') {
      for (const field of ['version', 'platform', 'reproduce', 'expected_actual', 'privacy'])
        assert.match(text, new RegExp('id: ' + field));
      assert.match(text, /Security issue\?/);
      assert.match(text, /required: true/);
    }
  }
  assert.match(read('.github/ISSUE_TEMPLATE/config.yml'), /blank_issues_enabled: false/);
});
test('documentation preserves release, execution and support boundaries', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.ok(read('README.md').includes(`releases/download/v${version}/`));
  // The packaged quick start uses the archive's own examples, not checkout paths.
  assert.match(read('README.md'), /bin\/rebuildlens compare share\/rebuildlens\/examples\/turbo/);
  // SHA256SUMS covers the inventory too; verifying needs both files beside the archive.
  assert.match(read('README.md'), /\.cdx\.json` inventory and the `\.SHA256SUMS`/);
  assert.match(read('SECURITY.md'), /Report a vulnerability/);
  assert.match(read('SECURITY.md'), /security\/advisories\/new/);
  // macOS blocks unsigned browser downloads; the install steps must say how to proceed.
  assert.match(read('README.md'), /xattr -d com\.apple\.quarantine/);
  assert.match(read('docs/RELEASE_CHECK_RECORD.md'), /Not performed/);
  assert.match(read('LICENSE'), /Copyright \(c\) 2026 Andreas Armanious/);
  assert.match(read('docs/THIRD_PARTY_NOTICES.md'), /0e55a8ef2db1913cb35f81ae09ffdb58b5422319/);
  // `record` executes builds; the threat model must not claim otherwise.
  const threats = read('docs/engineering/THREAT_MODEL.md');
  assert.doesNotMatch(threats, /never runs a build/);
  assert.match(threats, /record --trust/);
  const tracked = execFileSync('git', ['ls-files', 'assets'], { cwd: root, encoding: 'utf8' });
  for (const asset of [
    'assets/banner.svg',
    'assets/logo.svg',
    'assets/inspector-preview.webp',
    'assets/site-preview.webp',
  ])
    assert.ok(tracked.includes(asset));
});
