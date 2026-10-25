import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { validateReport } from '../packages/contracts/generated/validators.js';
const checkOnly = process.argv.includes('--check');
const root = path.resolve(import.meta.dirname, '..');
const temp = await mkdtemp(path.join(tmpdir(), 'rebuildlens-fixture-'));
const put = async (p, s) => {
  await mkdir(path.dirname(path.join(temp, p)), { recursive: true });
  await writeFile(path.join(temp, p), typeof s === 'string' ? s : JSON.stringify(s, null, 2));
};
try {
  await put('package.json', {
    name: 'rebuildlens-fixture',
    private: true,
    packageManager: 'npm@10.9.2',
    workspaces: ['packages/*'],
  });
  await put('package-lock.json', {
    name: 'rebuildlens-fixture',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'rebuildlens-fixture', workspaces: ['packages/*'] },
      'packages/shared': { name: '@fixture/shared', version: '1.0.0' },
      'packages/web': {
        name: '@fixture/web',
        version: '1.0.0',
        dependencies: { '@fixture/shared': '1.0.0' },
      },
      'packages/api': { name: '@fixture/api', version: '1.0.0' },
      'node_modules/@fixture/shared': { resolved: 'packages/shared', link: true },
      'node_modules/@fixture/web': { resolved: 'packages/web', link: true },
      'node_modules/@fixture/api': { resolved: 'packages/api', link: true },
    },
  });
  await put('turbo.json', {
    $schema: 'https://turbo.build/schema.json',
    tasks: {
      build: { dependsOn: ['^build'], outputs: ['dist/**'], inputs: ['src/**', 'package.json'] },
      test: { dependsOn: ['build'], outputs: [] },
    },
  });
  for (const name of ['shared', 'web', 'api']) {
    await put(`packages/${name}/package.json`, {
      name: `@fixture/${name}`,
      version: '1.0.0',
      scripts: {
        build: 'node build.mjs',
        test: 'node -e "process.stdout.write(\'fixture tests complete\\n\')"',
      },
      ...(name === 'web' ? { dependencies: { '@fixture/shared': '1.0.0' } } : {}),
    });
    await put(
      `packages/${name}/build.mjs`,
      "import{mkdir,readFile,writeFile}from'node:fs/promises';await mkdir('dist',{recursive:true});await writeFile('dist/index.js',await readFile('src/index.js'));\n",
    );
    await put(`packages/${name}/src/index.js`, `export const name = '${name}';\n`);
  }
  execFileSync('git', ['init', '-q'], { cwd: temp });
  const turbo = path.join(root, 'node_modules/.bin/turbo');
  async function run() {
    execFileSync(
      turbo,
      ['run', 'build', 'test', '--summarize', '--cache=local:rw', '--ui=stream'],
      {
        cwd: temp,
        env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60_000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    const files = await readdir(path.join(temp, '.turbo/runs'));
    const entries = await Promise.all(
      files.map(async (f) => ({
        f,
        v: JSON.parse(await readFile(path.join(temp, '.turbo/runs', f), 'utf8')),
      })),
    );
    entries.sort((a, b) => b.v.execution.startTime - a.v.execution.startTime);
    return entries[0].v;
  }
  await run();
  const before = await run();
  await put('packages/shared/src/index.js', "export const name = 'shared-v2';\n");
  const after = await run();
  // Native source summaries can contain host paths and env values: retain only fields the adapter reads.
  function redact(v) {
    return {
      id: v.id,
      version: v.version,
      turboVersion: v.turboVersion,
      execution: { startTime: v.execution.startTime, endTime: v.execution.endTime },
      globalCacheInputs: { files: v.globalCacheInputs.files },
      tasks: v.tasks.map((t) => ({
        taskId: t.taskId,
        task: t.task,
        package: t.package,
        hash: t.hash,
        inputs: t.inputs,
        hashOfExternalDependencies: t.hashOfExternalDependencies,
        cache: t.cache,
        execution: t.execution,
        dependencies: t.dependencies,
        resolvedTaskDefinition: {
          inputs: t.resolvedTaskDefinition.inputs,
          outputs: t.resolvedTaskDefinition.outputs,
          dependsOn: t.resolvedTaskDefinition.dependsOn,
          cache: t.resolvedTaskDefinition.cache,
        },
      })),
    };
  }
  const evidenceDir = checkOnly ? path.join(temp, 'evidence') : path.join(root, 'fixtures/turbo');
  await mkdir(evidenceDir, { recursive: true });
  for (const [name, v] of [
    ['before', before],
    ['after', after],
  ])
    await writeFile(
      path.join(evidenceDir, `${name}.json`),
      JSON.stringify(redact(v), null, 2) + '\n',
    );
  const cargo = process.env.CARGO ?? 'cargo';
  const output = execFileSync(
    cargo,
    [
      'run',
      '--quiet',
      '--',
      'compare',
      path.join(evidenceDir, 'before.json'),
      path.join(evidenceDir, 'after.json'),
      '--json',
    ],
    { cwd: root, env: process.env, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
  );
  const report = JSON.parse(output);
  // The real Turbo capture must cross the Rust/browser boundary under the generated contract.
  assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
  if (checkOnly) {
    for (const rule of ['changed-input', 'upstream-link', 'reused']) {
      assert.ok(
        report.tasks.some((task) => task.rule === rule),
        `Real Turbo capture must exercise ${rule}`,
      );
    }
    const rebuildlens = (...args) =>
      spawnSync(cargo, ['run', '--quiet', '--', ...args], {
        cwd: root,
        encoding: 'utf8',
        timeout: 60_000,
        maxBuffer: 4 * 1024 * 1024,
      });
    // Real `--dry=json` output predicts cache status without running tasks: never evidence.
    const dry = path.join(temp, 'dry.json');
    await writeFile(
      dry,
      execFileSync(turbo, ['run', 'build', 'test', '--dry=json'], {
        cwd: temp,
        env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' },
        encoding: 'utf8',
        timeout: 60_000,
        maxBuffer: 4 * 1024 * 1024,
      }),
    );
    const refused = rebuildlens('compare', dry, path.join(evidenceDir, 'after.json'));
    assert.equal(refused.status, 2, refused.stdout);
    assert.match(refused.stderr, /dry-run/i);
    assert.equal(rebuildlens('capture', dry, '--output', path.join(temp, 'dry.capture')).status, 2);
    // Capture bundles of the real summaries reopen to the same comparison.
    for (const name of ['before', 'after']) {
      const saved = rebuildlens(
        'capture',
        path.join(evidenceDir, `${name}.json`),
        '--output',
        path.join(temp, `${name}.capture`),
        '--json',
      );
      assert.equal(saved.status, 0, saved.stderr);
      const manifest = JSON.parse(saved.stdout);
      assert.equal(manifest.capture.toolVersion, before.turboVersion);
      assert.equal(manifest.capture.origin, 'imported-summary');
    }
    const bundled = rebuildlens(
      'compare',
      path.join(temp, 'before.capture'),
      path.join(temp, 'after.capture'),
      '--json',
    );
    assert.equal(bundled.status, 0, bundled.stderr);
    assert.deepEqual(JSON.parse(bundled.stdout).tasks, report.tasks);
    // `record` runs the real build unchanged and captures Turbo's summary through
    // TURBO_RUN_SUMMARY, with no --summarize argument.
    process.env.TURBO_TELEMETRY_DISABLED = '1';
    const record = (name) =>
      rebuildlens(
        'record',
        '--output',
        path.join(temp, name),
        '--cwd',
        temp,
        '--trust',
        '--',
        turbo,
        'run',
        'build',
        'test',
        '--cache=local:rw',
        '--ui=stream',
      );
    const unchanged = record('first.recording');
    assert.equal(unchanged.status, 0, unchanged.stderr);
    await put('packages/shared/src/index.js', "export const name = 'shared-v3';\n");
    const changed = record('second.recording');
    assert.equal(changed.status, 0, changed.stderr);
    const recorded = rebuildlens(
      'compare',
      path.join(temp, 'first.recording'),
      path.join(temp, 'second.recording'),
      '--json',
    );
    assert.equal(recorded.status, 0, recorded.stderr);
    const recordedReport = JSON.parse(recorded.stdout);
    assert.ok(validateReport(recordedReport), JSON.stringify(validateReport.errors));
    assert.equal(recordedReport.after.capture.origin, 'recorded');
    assert.equal(recordedReport.after.recording.status, 'completed');
    assert.equal(recordedReport.after.recording.exitCode, 0);
    for (const rule of ['changed-input', 'upstream-link', 'reused'])
      assert.ok(
        recordedReport.tasks.some((t) => t.rule === rule),
        `recorded builds show ${rule}`,
      );
    console.log(
      'Verified `rebuildlens record` captures real Turbo builds without changing arguments.',
    );
    console.log(`Verified real Turbo ${before.turboVersion} cached/changed/upstream evidence.`);
    console.log('Verified real dry-run JSON is refused and capture bundles reopen unchanged.');
    process.exitCode = 0;
  } else {
    report.source = 'recorded real Turbo fixture';
    assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
    await writeFile(
      path.join(root, 'packages/contracts/demo.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(`Recorded ${report.tasks.length} tasks from Turbo ${before.turboVersion}.`);
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
