import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('standalone evidence keeps successful execution separate from cache reuse', async () => {
  const evidence = JSON.parse(await read('docs/evidence/next-standalone/observations.json'));
  assert.equal(evidence.next, '16.4.6');
  assert.equal(evidence.node, 'v22.21.0');
  assert.equal(evidence.cases.length, 6);
  const [baseline, unchanged, source, config, absent, restored] = evidence.cases;
  assert.equal(baseline.cacheBefore.present, false);
  assert.equal(unchanged.cacheBefore.present, true);
  assert.equal(baseline.sourceSha256, unchanged.sourceSha256);
  assert.equal(baseline.configSha256, unchanged.configSha256);
  assert.notEqual(unchanged.sourceSha256, source.sourceSha256);
  assert.equal(source.sourceSha256, config.sourceSha256);
  assert.notEqual(source.configSha256, config.configSha256);
  assert.equal(absent.cacheBefore.present, false);
  assert.equal(restored.cacheBefore.present, true);
  assert.match(restored.restoration, /Harness copied/);
  for (const item of evidence.cases) {
    assert.equal(item.exitCode, 0);
    assert.equal(item.compilerReuse, 'unknown');
    assert.match(item.outerTaskCache, /not present/);
    const output = await read('docs/evidence/next-standalone/' + item.name + '.txt');
    assert.match(output, /next build --webpack/);
    assert.match(output, /Exit: 0/);
    assert.doesNotMatch(output, /\/Users\/|\/private\/var\/|\/home\//);
  }
});

test('fixture and support copy cannot imply a production standalone adapter', async () => {
  const fixture = JSON.parse(await read('fixtures/next-standalone/package.json'));
  assert.equal(fixture.scripts.build, 'next build --webpack');
  assert.equal(fixture.dependencies.turbo, undefined);
  assert.equal(fixture.dependencies.next, '16.4.6');
  const landing = await read('apps/site/src/Landing.tsx');
  assert.match(landing, /Standalone Next.js has coarse build evidence only/);
  assert.match(landing, /no standalone adapter/);
  const report = await read('docs/NEXT_STANDALONE_FEASIBILITY.md');
  assert.match(report, /Andi.*review/);
  assert.match(report, /Outer task miss.*unknown/);
});
