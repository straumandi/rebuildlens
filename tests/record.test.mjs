// `rebuildlens record` against real child processes: exit status preservation, bounded logs,
// atomic bundles and cancellation of only the build's own process group.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  symlinkSync,
} from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateReport } from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/rebuildlens');
const fake = path.resolve('tests/support/fake-build.mjs');
const workspace = () => mkdtempSync(path.join(tmpdir(), 'rebuildlens-record-'));
const args = (dir, out, ...extra) => [
  'record',
  '--output',
  path.join(dir, out),
  '--cwd',
  dir,
  '--trust',
  ...extra,
  '--',
  process.execPath,
  fake,
];
const manifest = (dir, out) =>
  JSON.parse(readFileSync(path.join(dir, out, 'manifest.json'), 'utf8'));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('a recorded build keeps its exit status, logs and Turbo summary', () => {
  const dir = workspace();
  try {
    const before = spawnSync(bin, [...args(dir, 'before'), 'ok', 'before'], { encoding: 'utf8' });
    assert.equal(before.status, 0, before.stderr);
    assert.match(before.stdout, /fake build ok started/, 'build output still reaches the terminal');
    assert.match(before.stderr, /build completed; capture saved/);
    const m = manifest(dir, 'before');
    assert.equal(m.recording.status, 'completed');
    assert.equal(m.recording.exitCode, 0);
    assert.equal(m.recording.program, path.basename(process.execPath));
    assert.equal(m.recording.argumentCount, 3);
    assert.equal(m.capture.origin, 'recorded');
    assert.equal(
      readFileSync(path.join(dir, 'before/logs/stderr.log'), 'utf8'),
      'fake build diagnostic\n',
    );
    assert.doesNotMatch(JSON.stringify(m), /fake-build/, 'command text is not stored');

    const failed = spawnSync(bin, [...args(dir, 'after'), 'fail', 'after'], { encoding: 'utf8' });
    assert.equal(failed.status, 3, 'the build exit code is preserved');
    assert.equal(manifest(dir, 'after').recording.status, 'build-failed');

    const compared = spawnSync(
      bin,
      ['compare', path.join(dir, 'before'), path.join(dir, 'after'), '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(compared.status, 0, compared.stderr);
    const report = JSON.parse(compared.stdout);
    assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
    assert.equal(report.after.recording.status, 'build-failed');
    assert.ok(
      report.warnings.some((w) => /Second build build failed under RebuildLens recording/.test(w)),
    );
    assert.ok(report.warnings.some((w) => /different command lines/.test(w)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a build without a summary is recorded but not comparable, and logs are bounded', () => {
  const dir = workspace();
  try {
    const none = spawnSync(bin, [...args(dir, 'none'), 'nosummary'], { encoding: 'utf8' });
    assert.equal(none.status, 2, 'a successful build without evidence is a capture failure');
    assert.match(none.stderr, /has no comparable evidence/);
    assert.equal(manifest(dir, 'none').capture, null);
    const refused = spawnSync(bin, ['compare', path.join(dir, 'none'), path.join(dir, 'none')], {
      encoding: 'utf8',
    });
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /has no Turbo summary to compare \(build completed\)/);

    const flood = spawnSync(bin, [...args(dir, 'flood'), 'flood'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(flood.status, 0, flood.stderr);
    assert.ok(flood.stdout.length > 3 * 1024 * 1024, 'the terminal receives all output');
    const m = manifest(dir, 'flood');
    assert.equal(m.recording.logsTruncated, true);
    assert.ok(m.recording.stdoutBytes > 3 * 1024 * 1024);
    assert.equal(statSync(path.join(dir, 'flood/logs/stdout.log')).size, 1024 * 1024);

    const again = spawnSync(bin, [...args(dir, 'flood'), 'ok'], { encoding: 'utf8' });
    assert.equal(again.status, 2);
    assert.match(again.stderr, /never replaced/);
    const untrusted = spawnSync(bin, ['record', '--output', path.join(dir, 'x'), '--', 'true'], {
      encoding: 'utf8',
    });
    assert.equal(untrusted.status, 2);
    assert.match(untrusted.stderr, /repeat with --trust/);
    assert.equal(existsSync(path.join(dir, 'x')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function interrupted(mode, extra, signal) {
  const dir = workspace();
  // An unrelated process that must survive the cancellation.
  const bystander = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    stdio: 'ignore',
  });
  const child = spawn(bin, [...args(dir, 'run', ...extra), mode], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('build did not start: ' + err)), 15000);
      const check = () => /ready/.test(out) && (clearTimeout(timer), resolve());
      child.stdout.on('data', check);
    });
    const grandchild = Number(readFileSync(path.join(dir, 'grandchild.pid'), 'utf8'));
    if (signal) child.kill(signal);
    const code = await exited;
    await new Promise((r) => setTimeout(r, 200));
    return { dir, code, err, grandchild, bystander: alive(bystander.pid), m: manifest(dir, 'run') };
  } finally {
    bystander.kill();
  }
}

test('Ctrl+C stops the build and everything it started, but nothing else', async () => {
  const r = await interrupted('hang', ['--grace', '5'], 'SIGINT');
  try {
    assert.equal(r.code, 130, r.err);
    assert.equal(r.m.recording.status, 'cancelled');
    assert.equal(r.m.recording.exitCode, 130, 'the build exited from its own interrupt handler');
    assert.equal(alive(r.grandchild), false, 'a grandchild that ignores SIGINT is stopped');
    assert.equal(r.bystander, true, 'an unrelated process survives');
    assert.equal(r.m.capture, null);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('a build that ignores the interrupt is forced to stop after the grace period', async () => {
  const r = await interrupted('stubborn', ['--grace', '1'], 'SIGTERM');
  try {
    assert.equal(r.code, 130, r.err);
    assert.equal(r.m.recording.status, 'cancelled');
    assert.equal(r.m.recording.signal, 9);
    assert.equal(alive(r.grandchild), false);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('a build that exceeds --timeout is stopped and recorded as timed out', async () => {
  const r = await interrupted('hang', ['--timeout', '2', '--grace', '2'], null);
  try {
    assert.equal(r.code, 124, r.err);
    assert.equal(r.m.recording.status, 'timed-out');
    assert.equal(alive(r.grandchild), false);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('signal status, Unicode capture errors and ordinary-exit descendants are handled', () => {
  const dir = workspace();
  try {
    const signalled = spawnSync(bin, [...args(dir, 'signal'), 'signalled'], {
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(signalled.status, 143, signalled.stderr);
    const unicode = spawnSync(bin, [...args(dir, 'unicode'), 'unicode'], {
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(unicode.status, 2, unicode.stderr);
    assert.match(manifest(dir, 'unicode').missingReason, /could not be used/);
    const orphan = spawnSync(bin, [...args(dir, 'orphan'), 'orphan'], {
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(orphan.status, 2, orphan.stderr);
    assert.equal(alive(Number(readFileSync(path.join(dir, 'grandchild.pid'), 'utf8'))), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('new summaries from another process are never attributed to a silent owned command', async () => {
  const dir = workspace();
  try {
    const child = spawn(
      bin,
      [
        'record',
        '--trust',
        '--cwd',
        dir,
        '--output',
        path.join(dir, 'cap'),
        '--',
        process.execPath,
        '-e',
        'setTimeout(()=>{},700)',
      ],
      { stdio: 'ignore' },
    );
    const done = new Promise((resolve) => child.once('exit', resolve));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const fs = await import('node:fs');
    fs.mkdirSync(path.join(dir, '.turbo/runs'), { recursive: true });
    fs.copyFileSync('fixtures/turbo/before.json', path.join(dir, '.turbo/runs/unrelated.json'));
    assert.equal(await done, 2);
    assert.equal(manifest(dir, 'cap').capture, null);
    assert.match(manifest(dir, 'cap').missingReason, /owned build/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('imported recording metadata cannot bypass the generated report contract', () => {
  const dir = workspace();
  try {
    assert.equal(spawnSync(bin, [...args(dir, 'before'), 'ok'], { encoding: 'utf8' }).status, 0);
    const file = path.join(dir, 'before/manifest.json');
    const original = manifest(dir, 'before');
    for (const fields of [
      { program: 'p'.repeat(1000) },
      { signal: -1 },
      { endedAtMs: 0 },
      { status: 'completed', exitCode: 3 },
    ]) {
      writeFileSync(
        file,
        JSON.stringify({ ...original, recording: { ...original.recording, ...fields } }),
      );
      const result = spawnSync(
        bin,
        ['compare', path.join(dir, 'before'), path.join(dir, 'before'), '--json'],
        { encoding: 'utf8' },
      );
      assert.equal(result.status, 2, result.stdout);
      assert.equal(result.stdout, '');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('symlinked run directories cannot make a preexisting summary fresh', () => {
  const dir = workspace();
  try {
    const store = path.join(dir, 'stored');
    mkdirSync(path.join(store, 'runs'), { recursive: true });
    copyFileSync('fixtures/turbo/before.json', path.join(store, 'runs/old.json'));
    symlinkSync(store, path.join(dir, '.turbo'));
    const result = spawnSync(
      bin,
      [
        'record',
        '--trust',
        '--cwd',
        dir,
        '--output',
        path.join(dir, 'capture'),
        '--',
        process.execPath,
        '-e',
        "console.log('Summary: .turbo/runs/old.json')",
      ],
      { encoding: 'utf8', timeout: 15000 },
    );
    assert.equal(result.status, 2, result.stderr);
    assert.equal(manifest(dir, 'capture').capture, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
