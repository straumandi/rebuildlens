import { ContractError, readJson } from '../packages/contracts/response.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateApiError, validateReport } from '../packages/contracts/generated/validators.js';

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const bin = path.resolve('target/debug/rebuildlens');
const demo = read('packages/contracts/demo.json');
const changed = () => {
  const report = structuredClone(demo);
  const task = report.tasks.find((t) => t.changes.length > 0);
  return { report, task };
};

test('bundled example satisfies the generated contract', () => {
  assert.ok(validateReport(demo), JSON.stringify(validateReport.errors));
});

test('real CLI comparison of recorded Turbo summaries crosses the boundary', () => {
  const result = spawnSync(
    bin,
    ['compare', 'fixtures/turbo/before.json', 'fixtures/turbo/after.json', '--json'],
    { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 },
  );
  assert.ok([0, 1, 2].includes(result.status), result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
  assert.ok(report.tasks.some((t) => t.rule === 'changed-input'));
});

test('report schema and API schema describe the same report', () => {
  const report = read('packages/contracts/report.schema.json');
  const api = read('packages/contracts/api.schema.json');
  const { $schema: _, title: __, $defs, ...shape } = report;
  assert.deepEqual(api.$defs.Report, shape);
  for (const [name, definition] of Object.entries($defs))
    assert.deepEqual(api.$defs[name], definition, name);
});

const invalidReports = {
  'unknown report version': ({ report }) => (report.schemaVersion = 2),
  'missing task field': ({ task }) => delete task.rule,
  'unknown top-level field': ({ report }) => (report.extra = true),
  'unknown task field': ({ task }) => (task.cacheKey = 'x'),
  'unknown difference field': ({ task }) => (task.changes[0].content = 'secret'),
  'invalid cache status': ({ task }) => (task.afterStatus = 'PARTIAL'),
  'lowercase cache status': ({ task }) => (task.afterStatus = 'hit'),
  'invalid rule': ({ task }) => (task.rule = 'evicted'),
  'invalid difference kind': ({ task }) => (task.changes[0].kind = 'environment'),
  'non-finite duration': ({ task }) => (task.durationMs = Number.POSITIVE_INFINITY),
  'negative duration': ({ report }) => (report.after.durationMs = -1),
  'numeric string duration': ({ task }) => (task.durationMs = '12'),
  'oversized task id': ({ task }) => (task.id = 'x'.repeat(1025)),
  'oversized fingerprint': ({ task }) => (task.changes[0].after = 'x'.repeat(4097)),
  'malformed nested run': ({ report }) => (report.before = 'run'),
  'malformed dependency list': ({ task }) => (task.dependencies = [1]),
};
for (const [name, mutate] of Object.entries(invalidReports)) {
  test(`report validation rejects ${name}`, () => {
    const fixture = changed();
    mutate(fixture);
    assert.equal(validateReport(fixture.report), false);
    assert.ok(validateReport.errors?.length);
  });
}

test('JSON overflow to Infinity is rejected rather than rendered', () => {
  const report = structuredClone(demo);
  report.after.durationMs = 5;
  const text = JSON.stringify(report).replace('"durationMs":5', '"durationMs":1e400');
  assert.equal(validateReport(JSON.parse(text)), false);
});

test('API errors are closed objects with bounded text', () => {
  assert.ok(validateApiError({ error: 'Unsupported Turbo summary schema.' }));
  assert.equal(validateApiError({ error: 'x', stack: 'trace' }), false);
  assert.equal(validateApiError({ error: 'x'.repeat(4097) }), false);
});

// Response limits apply while reading, before parsing or retaining the entire body.

test('response reader cancels an oversized stream before consuming the rest', async () => {
  let reads = 0;
  let cancelled = false;
  const body = new ReadableStream(
    {
      pull(controller) {
        reads++;
        controller.enqueue(new TextEncoder().encode(' '.repeat(9)));
        if (reads === 10) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  await assert.rejects(readJson(new Response(body), 16), ContractError);
  assert.equal(cancelled, true);
  assert.equal(reads, 2);
  assert.equal(body.locked, false);
});

test('response reader counts UTF-8 bytes and preserves split multibyte text', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify('😀'));
  assert.ok(bytes.length > JSON.stringify('😀').length);
  await assert.rejects(readJson(new Response(bytes), bytes.length - 1), /size limit/);
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  assert.equal(await readJson(new Response(body), bytes.length), '😀');
});

test('response reader rejects non-JSON and empty bodies with contract errors', async () => {
  await assert.rejects(readJson(new Response('<html>Bad gateway</html>')), ContractError);
  await assert.rejects(readJson(new Response(null)), ContractError);
});
