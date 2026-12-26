import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateApiError, validateReport } from '../packages/contracts/generated/validators.js';
// Every real response must satisfy the generated browser contract before the UI may use it.
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors));
  return body;
};
const bin = path.resolve('target/debug/rebuildlens');
async function session() {
  const child = spawn(bin, ['demo', '--no-browser'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let errors = '';
  child.stderr.on('data', (data) => {
    errors = (errors + data).slice(-16384);
  });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGINT');
      reject(new Error(`Session did not start: ${errors}`));
    }, 15000);
    child.stdout.on('data', (data) => {
      output += data;
      const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Session stopped (${code}): ${output}\n${errors}`));
    });
  });
  return {
    child,
    url: new URL(url),
    close: () =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill('SIGINT');
      }),
  };
}
test('authenticated local API analyzes evidence and rejects cross-origin imports', async () => {
  const s = await session();
  const origin = s.url.origin;
  const headers = { Authorization: `Bearer ${s.url.hash.slice(9)}` };
  try {
    const unauthorized = await fetch(origin + '/api/report');
    assert.equal(unauthorized.status, 401);
    valid(validateApiError, await unauthorized.json());
    assert.equal(
      (
        await fetch(origin + '/api/report', {
          headers: { ...headers, Origin: 'https://example.com' },
        })
      ).status,
      403,
    );
    const { request } = await import('node:http');
    const invalidHost = await new Promise((resolve, reject) => {
      const req = request(
        origin + '/api/report',
        { headers: { ...headers, Host: 'evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(invalidHost, 403);
    const current = await fetch(origin + '/api/report', { headers });
    assert.equal(current.status, 200);
    const report = valid(validateReport, await current.json());
    assert.equal(report.product, 'RebuildLens');
    assert.ok(!JSON.stringify(report).includes(s.url.hash.slice(9)));
    assert.match(current.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const payload = {
      before: JSON.parse(await readFile('fixtures/turbo/before.json', 'utf8')),
      after: JSON.parse(await readFile('fixtures/turbo/after.json', 'utf8')),
    };
    const comparison = await fetch(origin + '/api/compare', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(comparison.status, 200);
    const analyzed = valid(validateReport, await comparison.json());
    assert.ok(analyzed.tasks.some((t) => t.rule === 'changed-input'));
    assert.ok(analyzed.tasks.some((t) => t.rule === 'upstream-link'));
    assert.ok(analyzed.tasks.some((t) => t.rule === 'reused'));
    const rejected = await fetch(origin + '/api/compare', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(rejected.status, 422);
    assert.match(valid(validateApiError, await rejected.json()).error, /Turbo summary schema/);
    assert.equal(
      (
        await fetch(origin + '/api/compare', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: 'x'.repeat(8 * 1024 * 1024 + 1),
        })
      ).status,
      413,
    );
  } finally {
    await s.close();
  }
});
test('portable export escapes imported markup and refuses accidental overwrite', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-test-'));
  try {
    const a = JSON.parse(await readFile('fixtures/turbo/before.json', 'utf8'));
    const b = JSON.parse(await readFile('fixtures/turbo/after.json', 'utf8'));
    a.id = '<script>bad()</script>';
    const before = path.join(dir, 'before.json');
    const after = path.join(dir, 'after.json');
    await writeFile(before, JSON.stringify(a));
    await writeFile(after, JSON.stringify(b));
    const out = path.join(dir, 'report.html');
    const result = spawnSync(bin, ['compare', before, after, '--output', out, '--html'], {
      encoding: 'utf8',
    });
    assert.ok([0, 1].includes(result.status), result.stderr);
    const html = await readFile(out, 'utf8');
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.match(html, /No external resources/);
    const second = spawnSync(bin, ['compare', before, after, '--output', out, '--html'], {
      encoding: 'utf8',
    });
    assert.equal(second.status, 2);
    // First-use review: the refusal names the file and the fix instead of a raw OS error.
    assert.match(second.stderr, /were compared, but .*report\.html already exists/);
    assert.match(second.stderr, /choose a new --output path/);
    assert.doesNotMatch(second.stderr, /os error/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a session keeps running when nobody reads its start message', async () => {
  const reserved = createServer().listen(0, '127.0.0.1');
  await once(reserved, 'listening');
  const { port } = reserved.address();
  await new Promise((resolve) => reserved.close(resolve));
  // The reader is gone before the program prints, as after `demo | head`.
  const child = spawn(bin, ['demo', '--no-browser', '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.destroy();
  let errors = '';
  child.stderr.on('data', (data) => (errors += data));
  const exited = once(child, 'exit');
  try {
    let status;
    for (let i = 0; i < 100 && !status && child.exitCode === null; i++) {
      status = await fetch(`http://127.0.0.1:${port}/`).then(
        (response) => response.status,
        () => undefined,
      );
      if (!status) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(status, 200, errors);
  } finally {
    child.kill('SIGINT');
  }
  const [code] = await exited;
  assert.equal(code, 0, errors);
});
