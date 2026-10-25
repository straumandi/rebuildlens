// Capture bundles through the real CLI: provenance, completeness, immutability and refusal of
// incomplete or dry-run evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rename, rm, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateReport } from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/rebuildlens');
const cli = (...args) =>
  spawnSync(bin, args, { encoding: 'utf8', env: { ...process.env, NO_COLOR: '' } });
const fixture = async (name) => JSON.parse(await readFile(`fixtures/turbo/${name}.json`, 'utf8'));

test('capture bundles keep native evidence, refuse replacement and compare like raw summaries', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-capture-'));
  try {
    const before = path.join(dir, 'before.capture');
    const after = path.join(dir, 'after.capture');
    const saved = cli('capture', 'fixtures/turbo/before.json', '--output', before);
    assert.equal(saved.status, 0, saved.stderr);
    assert.match(saved.stdout, /capture saved/);
    assert.match(saved.stdout, /imported summary \(Turbo's own record of the build\)/);
    assert.match(saved.stdout, /Every evidence capability is complete/);
    assert.deepEqual((await readdir(before)).sort(), ['manifest.json', 'turbo-summary.json']);
    assert.equal(
      await readFile(path.join(before, 'turbo-summary.json'), 'utf8'),
      await readFile('fixtures/turbo/before.json', 'utf8'),
    );
    const again = cli('capture', 'fixtures/turbo/before.json', '--output', before);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /never replaced/);
    assert.equal(cli('capture', 'fixtures/turbo/after.json', '--output', after).status, 0);

    const bundled = cli('compare', before, after, '--json');
    const raw = cli('compare', 'fixtures/turbo/before.json', 'fixtures/turbo/after.json', '--json');
    assert.equal(bundled.status, 0, bundled.stderr);
    const report = JSON.parse(bundled.stdout);
    assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
    assert.deepEqual(report, JSON.parse(raw.stdout));
    assert.equal(report.before.capture.origin, 'imported-summary');
    assert.equal(report.before.capture.adapter.id, 'turbo-run-summary');

    // An interrupted capture has no manifest and cannot be compared as complete.
    await rename(path.join(after, 'manifest.json'), path.join(after, '.manifest.json.partial'));
    const incomplete = cli('compare', before, after, '--json');
    assert.equal(incomplete.status, 2);
    assert.equal(incomplete.stdout, '');
    assert.match(incomplete.stderr, /is incomplete: manifest\.json is missing/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('dry runs, unrelated builds and partial fingerprints are reported honestly', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-evidence-'));
  try {
    const dry = await fixture('before');
    delete dry.execution;
    await writeFile(path.join(dir, 'dry.json'), JSON.stringify(dry));
    const refused = cli(
      'capture',
      path.join(dir, 'dry.json'),
      '--output',
      path.join(dir, 'dry.capture'),
    );
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /dry-run output/);
    assert.deepEqual(await readdir(dir), ['dry.json'], 'nothing is written for refused evidence');

    const unrelated = await fixture('after');
    for (const t of unrelated.tasks) t.taskId = `other#${t.taskId}`;
    await writeFile(path.join(dir, 'unrelated.json'), JSON.stringify(unrelated));
    const apart = cli('compare', 'fixtures/turbo/before.json', path.join(dir, 'unrelated.json'));
    assert.equal(apart.status, 2);
    assert.match(apart.stderr, /share no tasks/);

    // web#build missed in the second build; without its hash and inputs the miss is unattributed.
    const partial = await fixture('after');
    const web = partial.tasks.find((t) => t.taskId === '@fixture/web#build');
    delete web.inputs;
    delete web.hash;
    await writeFile(path.join(dir, 'partial.json'), JSON.stringify(partial));
    const described = cli(
      'capture',
      path.join(dir, 'partial.json'),
      '--output',
      path.join(dir, 'partial.capture'),
    );
    assert.equal(described.status, 0, described.stderr);
    assert.match(described.stdout, /task hashes: partial/);
    assert.match(described.stdout, /file input fingerprints: partial/);
    const compared = JSON.parse(
      cli('compare', 'fixtures/turbo/before.json', path.join(dir, 'partial.json'), '--json').stdout,
    );
    const task = compared.tasks.find((t) => t.id === '@fixture/web#build');
    assert.equal(task.afterStatus, 'MISS');
    assert.equal(task.rule, 'missing-evidence');
    assert.equal(task.afterHash, null);
    assert.ok(compared.warnings.some((w) => /Second build: task hashes are partial/.test(w)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
