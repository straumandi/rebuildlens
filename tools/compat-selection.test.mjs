import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('an unknown compatibility selection fails before running an empty matrix', () => {
  const r = spawnSync(process.execPath, ['scripts/compat-matrix.mjs', '--only', 'pnpm:0.0.0'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Unknown --only combination: pnpm:0.0.0/);
  assert.equal(r.stdout, '');
});

test('a selection flag without a value fails instead of running the whole matrix', () => {
  const r = spawnSync(process.execPath, ['scripts/compat-matrix.mjs', '--only'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--only needs a value/);
  assert.equal(r.stdout, '');
});
