// Capture selection through the real CLI session, and CI exit semantics of `compare`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
  validateApiError,
  validateCaptureList,
  validateReport,
} from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/rebuildlens');
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors) + JSON.stringify(body));
  return body;
};
const cli = (...args) => spawnSync(bin, args, { encoding: 'utf8', timeout: 20_000 });

async function folder() {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-captures-'));
  for (const name of ['before', 'after'])
    assert.equal(
      cli('capture', `fixtures/turbo/${name}.json`, '--output', path.join(dir, name)).status,
      0,
    );
  await mkdir(path.join(dir, 'interrupted'));
  await mkdir(path.join(dir, 'cancelled'));
  await writeFile(
    path.join(dir, 'cancelled/manifest.json'),
    JSON.stringify({
      capture: null,
      nativeFile: null,
      nativeBytes: null,
      recording: null,
      missingReason: 'The build was cancelled before Turbo wrote a summary.',
    }),
  );
  await symlink(path.join(dir, 'before'), path.join(dir, 'linked'));
  return dir;
}

async function open(dir) {
  const child = spawn(bin, ['open', dir, '--no-browser'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Session did not start: ' + output)), 15000);
    child.stdout.on('data', (d) => {
      output += d;
      const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (m) {
        clearTimeout(timer);
        resolve(new URL(m[0]));
      }
    });
    child.on('exit', (code) => reject(new Error(`Session stopped (${code}): ${output}`)));
  });
  const token = url.hash.slice(9);
  const request = async (route, options = {}) => {
    const r = await fetch(url.origin + '/api' + route, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    return { status: r.status, body: await r.json() };
  };
  return {
    request,
    output: () => output,
    close: () =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill('SIGINT');
      }),
  };
}

test('a capture folder session lists bundles by state and compares chosen IDs', async () => {
  const dir = await folder();
  const s = await open(dir);
  try {
    const none = await s.request('/report');
    assert.equal(none.status, 404);
    assert.match(valid(validateApiError, none.body).error, /Choose two captures/);
    const list = valid(validateCaptureList, (await s.request('/captures')).body);
    assert.equal(list.folder, path.basename(dir));
    assert.equal(list.limited, false);
    assert.deepEqual(
      list.entries.map((e) => [e.id, e.state.state]),
      [
        ['after', 'ready'],
        ['before', 'ready'],
        ['cancelled', 'empty'],
        ['interrupted', 'invalid'],
      ],
    );
    assert.equal(list.entries[0].state.capture.origin, 'imported-summary');
    assert.equal(JSON.stringify(list).includes(dir), false, 'no absolute paths');
    const compared = await s.request('/captures/compare', {
      method: 'POST',
      body: JSON.stringify({ before: 'before', after: 'after' }),
    });
    assert.equal(compared.status, 200);
    const report = valid(validateReport, compared.body);
    assert.equal(report.tasks.length, 6);
    for (const [body, pattern] of [
      [{ before: 'before', after: 'cancelled' }, /no Turbo summary to compare/],
      [{ before: 'interrupted', after: 'after' }, /manifest.json is missing/],
      [{ before: '../before', after: 'after' }, /Choose a capture from the list/],
      [{ before: 'linked', after: 'after' }, /not a capture directory/],
      [{ before: 'gone', after: 'after' }, /no longer in the folder/],
    ]) {
      const r = await s.request('/captures/compare', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 422, JSON.stringify(body));
      assert.match(valid(validateApiError, r.body).error, pattern);
    }
    const extra = await s.request('/captures/compare', {
      method: 'POST',
      body: JSON.stringify({ before: 'before', after: 'after', command: 'rm -rf /' }),
    });
    assert.equal(extra.status, 422);
    const crossSite = await s.request('/captures', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(crossSite.status, 403);
  } finally {
    await s.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('compare exits 0 on normal misses and 1 only for an explicit --fail-on policy', () => {
  const pair = ['fixtures/turbo/before.json', 'fixtures/turbo/after.json'];
  const plain = cli('compare', ...pair, '--json');
  assert.equal(plain.status, 0, plain.stderr);
  const report = valid(validateReport, JSON.parse(plain.stdout));
  assert.equal(report.schemaVersion, 1);
  assert.ok(report.tasks.some((t) => t.afterStatus === 'MISS'));
  const regression = cli('compare', ...pair, '--json', '--fail-on', 'regression');
  assert.equal(regression.status, 1);
  valid(validateReport, JSON.parse(regression.stdout));
  assert.match(regression.stderr, /--fail-on regression matched 2 task\(s\)/);
  const miss = cli('compare', ...pair, '--fail-on', 'miss');
  assert.equal(miss.status, 1);
  assert.match(miss.stderr, /matched 4 task\(s\)/);
  const same = cli('compare', pair[1], pair[1], '--fail-on', 'regression');
  assert.equal(same.status, 0, same.stderr);
  assert.equal(cli('compare', ...pair, '--fail-on', 'sometimes').status, 2);
  const invalid = cli('compare', 'fixtures/turbo/before.json', 'package.json', '--fail-on', 'none');
  assert.equal(invalid.status, 2);
});

test('invalid manifest metadata is isolated and long Unicode reasons stay within the API contract', async () => {
  const dir = await folder();
  const original = JSON.parse(await readFile(path.join(dir, 'before/manifest.json'), 'utf8'));
  for (const [name, mutate] of [
    [
      'producer',
      (m) => {
        m.capture.producer.name = 'x'.repeat(65);
      },
    ],
    [
      'adapter',
      (m) => {
        m.capture.adapter.version = 2;
      },
    ],
    [
      'tasks',
      (m) => {
        m.capture.taskCount = 0;
      },
    ],
    [
      'run-id',
      (m) => {
        m.capture.runId = '😀'.repeat(513);
      },
    ],
  ]) {
    const manifest = structuredClone(original);
    mutate(manifest);
    await mkdir(path.join(dir, name));
    await writeFile(path.join(dir, name, 'manifest.json'), JSON.stringify(manifest));
  }
  const empty = JSON.parse(await readFile(path.join(dir, 'cancelled/manifest.json'), 'utf8'));
  empty.missingReason = '😀'.repeat(1100);
  await writeFile(path.join(dir, 'cancelled/manifest.json'), JSON.stringify(empty));
  await mkdir(path.join(dir, 'symlinked-manifest'));
  await symlink(
    path.join(dir, 'before/manifest.json'),
    path.join(dir, 'symlinked-manifest/manifest.json'),
  );
  const s = await open(dir);
  try {
    const response = await s.request('/captures');
    assert.equal(response.status, 200);
    const list = valid(validateCaptureList, response.body);
    assert.deepEqual(
      list.entries.filter((e) => e.state.state === 'ready').map((e) => e.id),
      ['after', 'before'],
    );
    for (const id of ['producer', 'adapter', 'tasks', 'run-id', 'symlinked-manifest'])
      assert.equal(list.entries.find((e) => e.id === id).state.state, 'invalid');
    assert.equal(
      JSON.stringify(list).includes(dir),
      false,
      'invalid entry errors keep absolute paths private',
    );
    assert.ok(list.entries.find((e) => e.id === 'cancelled').state.reason.length <= 1024);
    const compared = await s.request('/captures/compare', {
      method: 'POST',
      body: JSON.stringify({ before: 'symlinked-manifest', after: 'after' }),
    });
    assert.equal(compared.status, 422);
    assert.equal(JSON.stringify(valid(validateApiError, compared.body)).includes(dir), false);
  } finally {
    await s.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('miss policy excludes tasks without a matching observed before outcome', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-policy-'));
  try {
    const before = JSON.parse(await readFile('fixtures/turbo/before.json', 'utf8'));
    before.tasks = before.tasks.filter((t) => t.taskId !== '@fixture/shared#build');
    const file = path.join(dir, 'before.json');
    await writeFile(file, JSON.stringify(before));
    const result = cli('compare', file, 'fixtures/turbo/after.json', '--json', '--fail-on', 'miss');
    assert.equal(result.status, 1, result.stderr);
    const report = valid(validateReport, JSON.parse(result.stdout));
    assert.equal(report.tasks.find((t) => t.id === '@fixture/shared#build').rule, 'unmatched');
    assert.match(result.stderr, /matched 3 task\(s\)/);
    assert.doesNotMatch(result.stderr, /@fixture\/shared#build/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('open refuses a missing folder or a file', () => {
  assert.equal(cli('open', 'definitely-missing-folder', '--no-browser').status, 2);
  const file = cli('open', 'package.json', '--no-browser');
  assert.equal(file.status, 2);
  assert.match(file.stderr, /is a file/);
});

// `sh` closes the output before the program writes, or allows files of 0 bytes, like a full disk.
const closed = '{ sleep 0.2; "$@"; echo "exit $?" >&2; } | true';
const full = 'trap "" XFSZ; ulimit -f 0; "$@" > "$OUT"; echo "exit $?" >&2';
test('output that nobody reads keeps the exit code; output that cannot be written is a failure', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-output-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const shell = (script, args) =>
    spawnSync('sh', ['-c', script, 'sh', bin, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, OUT: path.join(dir, 'out') },
    }).stderr;
  const args = [
    'compare',
    'fixtures/turbo/before.json',
    'fixtures/turbo/after.json',
    '--fail-on',
    'miss',
  ];
  for (const extra of [[], ['--json']]) {
    const quiet = shell(closed, [...args, ...extra]);
    assert.match(quiet, /exit 1\n$/);
    assert.doesNotMatch(quiet, /panicked|incomplete/);
    const failed = shell(full, [...args, ...extra]);
    assert.match(failed, /The output is incomplete: [^]*\nexit 2\n$/);
    assert.doesNotMatch(failed, /panicked/);
  }
});
