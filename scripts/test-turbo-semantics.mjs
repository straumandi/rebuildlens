// Native Turbo regression corpus. Only this harness's owned temporary workspace
// is edited, forced, uncached, interrupted or cleaned; imported commands never run.
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..');
const temp = await realpath(await mkdtemp(path.join(tmpdir(), 'rebuildlens-semantics-')));
const turbo = path.join(root, 'node_modules/.bin/turbo');
const put = async (name, value) => {
  const file = path.join(temp, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
};
const env = {
  ...process.env,
  HOME: path.join(temp, 'home'),
  XDG_CONFIG_HOME: path.join(temp, 'home/config'),
};
for (const name of Object.keys(env)) if (name.startsWith('TURBO_')) delete env[name];
delete env.NODE_OPTIONS;
env.TURBO_TELEMETRY_DISABLED = '1';
const records = [];
function execute(command, args, cwd = temp, extraEnv = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...env, ...extraEnv },
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return result;
}
function sanitized(summary) {
  return {
    id: summary.id,
    version: summary.version,
    turboVersion: summary.turboVersion,
    execution: summary.execution && {
      startTime: summary.execution.startTime,
      endTime: summary.execution.endTime,
    },
    globalCacheInputs: { files: summary.globalCacheInputs.files },
    tasks: summary.tasks.map((t) => ({
      taskId: t.taskId,
      task: t.task,
      package: t.package,
      hash: t.hash,
      inputs: t.inputs,
      hashOfExternalDependencies: t.hashOfExternalDependencies,
      cache: { status: t.cache.status },
      execution: t.execution && {
        startTime: t.execution.startTime,
        endTime: t.execution.endTime,
        exitCode: t.execution.exitCode,
      },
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
async function capture(name, flags = [], extraEnv = {}, expectedCode = 0) {
  const known = new Set(await readdir(path.join(temp, '.turbo/runs')).catch(() => []));
  const run = execute(
    turbo,
    [
      'run',
      'build',
      'noop',
      '--summarize',
      ...(flags.includes('--force') ? [] : ['--cache=local:rw']),
      '--ui=stream',
      ...flags,
    ],
    temp,
    extraEnv,
  );
  assert.equal(run.status, expectedCode, run.stderr);
  const files = (await readdir(path.join(temp, '.turbo/runs'))).filter((f) => !known.has(f));
  assert.equal(files.length, 1, 'Each native run must produce exactly one fresh summary');
  const summary = JSON.parse(await readFile(path.join(temp, '.turbo/runs', files[0]), 'utf8'));
  assert.equal(summary.turboVersion, '2.10.13');
  const record = {
    name,
    summary: sanitized(summary),
    exitCode: run.status,
    nativeOutput: (run.stdout + run.stderr).replaceAll(temp, '<fixture>'),
  };
  records.push(record);
  return record;
}
async function compare(a, b) {
  await put('evidence-before.json', a.summary);
  await put('evidence-after.json', b.summary);
  const result = execute(
    path.join(root, 'target/debug/rebuildlens'),
    [
      'compare',
      path.join(temp, 'evidence-before.json'),
      path.join(temp, 'evidence-after.json'),
      '--json',
    ],
    root,
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
try {
  await mkdir(env.HOME, { recursive: true });
  await put('package.json', {
    name: 'semantics-fixture',
    private: true,
    packageManager: 'npm@10.9.2',
    workspaces: ['packages/*'],
  });
  await put('package-lock.json', {
    name: 'semantics-fixture',
    lockfileVersion: 3,
    packages: {
      '': { name: 'semantics-fixture', workspaces: ['packages/*'] },
      'packages/app': { name: '@fixture/app', version: '1.0.0' },
      'node_modules/@fixture/app': { resolved: 'packages/app', link: true },
    },
  });
  const config = {
    globalDependencies: ['global.txt'],
    globalPassThroughEnv: ['FIXTURE_FAIL', 'FIXTURE_WAIT'],
    tasks: {
      build: { inputs: ['src/**', 'build.mjs', 'package.json'], outputs: ['dist/**'] },
      noop: { outputs: [] },
    },
  };
  await put('turbo.json', config);
  await put('global.txt', 'initial');
  await put('packages/app/package.json', {
    name: '@fixture/app',
    version: '1.0.0',
    scripts: { build: 'node build.mjs' },
  });
  await put('packages/app/src/index.js', 'export const value = 1;');
  await put(
    'packages/app/build.mjs',
    "import fs from 'node:fs';import{createHash}from'node:crypto';if(process.env.FIXTURE_FAIL)process.exit(7);if(process.env.FIXTURE_WAIT){process.on('SIGINT',()=>process.exit(130));console.log('CONTROLLED WAITING');await new Promise(r=>setTimeout(r,30000));}const source=fs.readFileSync('src/index.js','utf8');const key=createHash('sha256').update(source).digest('hex');fs.mkdirSync('.inner-cache',{recursive:true});const file='.inner-cache/'+key;const hit=fs.existsSync(file);if(!hit)fs.writeFileSync(file,source);fs.mkdirSync('dist',{recursive:true});fs.copyFileSync(file,'dist/index.js');console.log('CONTROLLED INNER COMPILER CACHE '+(hit?'HIT':'MISS'));",
  );
  execute('git', ['init', '-q']);
  const baseline = await capture('baseline');
  const unchanged = await capture('unchanged');
  assert.equal(
    (await compare(baseline, unchanged)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'reused',
  );
  await rm(path.join(temp, 'packages/app/dist'), { recursive: true });
  const restored = await capture('output-removed');
  assert.equal(restored.summary.tasks.find((t) => t.task === 'build').cache.status, 'HIT');
  assert.equal(
    await readFile(path.join(temp, 'packages/app/dist/index.js'), 'utf8'),
    'export const value = 1;',
  );
  const forced = await capture('forced-outer-miss-inner-hit', ['--force']);
  assert.equal(forced.summary.tasks.find((t) => t.task === 'build').cache.status, 'MISS');
  assert.match(forced.nativeOutput, /CONTROLLED INNER COMPILER CACHE HIT/);
  assert.equal(
    (await compare(restored, forced)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'same-key-miss',
  );
  await put('packages/app/src/index.js', 'export const value = 2;');
  const source = await capture('source-change');
  assert.equal(
    (await compare(forced, source)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'changed-input',
  );
  await put('global.txt', 'changed');
  const global = await capture('global-change');
  assert.equal(
    (await compare(source, global)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'changed-key',
  );
  config.tasks.build.outputs = ['dist/index.js'];
  await put('turbo.json', config);
  const taskConfig = await capture('task-config-change');
  assert.equal(
    (await compare(global, taskConfig)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'changed-metadata',
  );
  const lock = JSON.parse(await readFile(path.join(temp, 'package-lock.json'), 'utf8'));
  lock.packages['packages/app'].version = '1.0.1';
  await put('package-lock.json', lock);
  const lockChange = await capture('lockfile-change');
  const lockFinding = (await compare(taskConfig, lockChange)).tasks.find(
    (t) => t.id === '@fixture/app#build',
  );
  const priorLockTask = taskConfig.summary.tasks.find((t) => t.task === 'build');
  const nextLockTask = lockChange.summary.tasks.find((t) => t.task === 'build');
  assert.equal(
    nextLockTask.hash,
    priorLockTask.hash,
    'This controlled workspace-version edit does not invalidate the native key',
  );
  assert.equal(nextLockTask.cache.status, 'HIT');
  assert.equal(lockFinding.rule, 'reused');
  config.tasks.build.cache = false;
  await put('turbo.json', config);
  const disabled = await capture('non-cacheable');
  const disabledAgain = await capture('non-cacheable-again');
  assert.equal(disabledAgain.summary.tasks.find((t) => t.task === 'build').cache.status, 'MISS');
  assert.equal(
    (await compare(disabled, disabledAgain)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'same-key-miss',
  );
  await put(
    'packages/app/build.mjs',
    (await readFile(path.join(temp, 'packages/app/build.mjs'), 'utf8')) +
      '\n// controlled compiler implementation version 2\n',
  );
  const implementation = await capture('compiler-implementation-change');
  assert.equal(
    (await compare(disabledAgain, implementation)).tasks.find((t) => t.id === '@fixture/app#build')
      .rule,
    'changed-input',
  );
  config.tasks.build.cache = true;
  config.tasks.build.outputs = ['not-produced/**'];
  await put('turbo.json', config);
  const missingOutput = await capture('declared-output-not-produced');
  const missingOutputAgain = await capture('declared-output-not-produced-again');
  assert.equal(
    missingOutputAgain.summary.tasks.find((t) => t.task === 'build').cache.status,
    'HIT',
  );
  assert.equal(
    (await compare(missingOutput, missingOutputAgain)).tasks.find(
      (t) => t.id === '@fixture/app#build',
    ).rule,
    'reused',
  );
  config.tasks.build.cache = false;
  await put('turbo.json', config);
  const failed = await capture('failed-build', [], { FIXTURE_FAIL: '1' }, 7);
  assert.equal(
    (await compare(disabledAgain, failed)).tasks.find((t) => t.id === '@fixture/app#build').rule,
    'failed',
  );
  const priorRuns = new Set(await readdir(path.join(temp, '.turbo/runs')));
  const interrupted = await new Promise((resolve, reject) => {
    const child = spawn(
      turbo,
      ['run', 'build', '--summarize', '--cache=local:rw', '--ui=stream', '--log-order=stream'],
      {
        cwd: temp,
        env: { ...env, FIXTURE_WAIT: '1' },
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let output = '',
      signalled = false;
    const timer = setTimeout(() => {
      process.kill(-child.pid, 'SIGKILL');
      reject(
        new Error('Cancellation fixture did not finish within 10 seconds; owned output: ' + output),
      );
    }, 10000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdout.on('data', (chunk) => {
      output = (output + chunk).slice(-65536);
      if (!signalled && output.includes('CONTROLLED WAITING')) {
        signalled = true;
        process.kill(-child.pid, 'SIGINT');
      }
    });
    child.stderr.on('data', (chunk) => {
      output = (output + chunk).slice(-65536);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') return reject(error);
      }
      resolve({
        exitCode: code,
        signal,
        signalled,
        nativeOutput: output.replaceAll(temp, '<fixture>'),
      });
    });
  });
  assert.equal(interrupted.signalled, true);
  const cancelledFiles = (await readdir(path.join(temp, '.turbo/runs'))).filter(
    (name) => !priorRuns.has(name),
  );
  const cancellation = {
    name: 'cancelled-build',
    ...interrupted,
    summaryAvailability: cancelledFiles.length
      ? 'native partial summary retained separately'
      : 'unavailable after native SIGINT; no completed summary invented',
  };
  if (cancelledFiles.length)
    cancellation.summary = sanitized(
      JSON.parse(await readFile(path.join(temp, '.turbo/runs', cancelledFiles[0]), 'utf8')),
    );
  if (cancellation.summary) {
    assert.equal(
      cancellation.summary.tasks.length,
      0,
      'Interrupted Turbo 2.10.13 fixture retains no completed task records',
    );
    await put('cancelled.json', cancellation.summary);
    const rejected = execute(
      path.join(root, 'target/debug/rebuildlens'),
      [
        'compare',
        path.join(temp, 'evidence-before.json'),
        path.join(temp, 'cancelled.json'),
        '--json',
      ],
      root,
    );
    assert.equal(
      rejected.status,
      2,
      'An empty interrupted summary cannot become a successful comparison',
    );
    assert.match(rejected.stderr, /Expected 1–10000 tasks/);
    cancellation.comparison =
      'Rejected as empty/incomplete evidence (exit 2); native run exit alone is not completion evidence';
  }
  // A no-script task is a native skipped/absent outcome, never a guessed cache hit.
  const noops = disabledAgain.summary.tasks.filter((t) => t.task === 'noop');
  assert.equal(
    noops.length,
    0,
    'Native Turbo omits the no-script task; absence is not a cache hit',
  );
  assert.equal(disabledAgain.summary.tasks.length, 1);
  // Toolchain identity is a separate comparability gate (#8); do not synthesize
  // changed output bytes or an inner Next.js event from this controlled compiler.
  if (process.argv.includes('--record')) {
    await writeFile(
      path.join(root, 'docs/evidence/turbo-semantics/native-cases.json'),
      JSON.stringify(
        {
          platform: process.platform,
          arch: process.arch,
          node: process.version,
          turbo: '2.10.13',
          packageManager: 'npm workspace lock v3; fixture does not install external packages',
          boundary:
            'Owned synthetic workspace; inner cache is the fixture compiler, not Next.js. No production/user caches changed.',
          records,
          cancellation,
        },
        null,
        2,
      ) + '\n',
    );
  }
  console.log(
    `Verified ${records.length} real Turbo runs: reuse/restoration, force/inner-cache counterexample, source/global/config/lockfile/non-cacheable/failure cases.`,
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
