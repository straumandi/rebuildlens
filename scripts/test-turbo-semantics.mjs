// Native Turbo regression corpus. Only this harness's owned temporary workspace
// is edited, forced, uncached, interrupted or cleaned; imported commands never run.
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, realpath } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..');
const expectedTurbo = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  .devDependencies.turbo;
assert.match(expectedTurbo, /^\d+\.\d+\.\d+$/, 'The tested Turbo producer must be exactly pinned');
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
// Native failure output names the resolved package-manager binary; keep machine paths out.
const scrub = (text) =>
  text
    .replaceAll(temp, '<fixture>')
    .replace(/\S*\/npm(?= run )/g, 'npm')
    .replaceAll(homedir(), '<home>');
// --alt-node <bin dir> (record mode only) adds a real undeclared runtime switch to the corpus.
const altNodeAt = process.argv.indexOf('--alt-node');
const altNode = altNodeAt === -1 ? undefined : process.argv[altNodeAt + 1];
assert.ok(
  altNodeAt === -1 || (altNode && process.argv.includes('--record')),
  'Usage: --record [--alt-node <node bin directory>]',
);
const externalLock = (version) => ({
  version,
  resolved: `https://registry.npmjs.org/is-number/-/is-number-${version}.tgz`,
  integrity: `sha512-fixture-${version}`,
});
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
// Turbo records declared and framework-inferred variables as NAME=<sha256 of the value>.
const declaredEnvironment = ({ environmentVariables: v }) => ({
  configured: v.configured,
  inferred: v.inferred,
});
function sanitized(summary) {
  return {
    id: summary.id,
    version: summary.version,
    turboVersion: summary.turboVersion,
    execution: summary.execution && {
      startTime: summary.execution.startTime,
      endTime: summary.execution.endTime,
    },
    globalCacheInputs: {
      files: summary.globalCacheInputs.files,
      environmentVariables: declaredEnvironment(summary.globalCacheInputs),
    },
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
      environmentVariables: declaredEnvironment(t),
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
  assert.equal(
    summary.turboVersion,
    expectedTurbo,
    'Summary must identify the pinned Turbo producer',
  );
  const record = {
    name,
    summary: sanitized(summary),
    exitCode: run.status,
    nativeOutput: scrub(run.stdout + run.stderr),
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
      'packages/app': {
        name: '@fixture/app',
        version: '1.0.0',
        dependencies: { 'is-number': '^7.0.0' },
      },
      'node_modules/@fixture/app': { resolved: 'packages/app', link: true },
      // Locked only: Turbo hashes lockfile entries and never needs the package installed.
      'node_modules/is-number': externalLock('7.0.0'),
    },
  });
  const config = {
    globalDependencies: ['global.txt', '.node-version'],
    globalPassThroughEnv: ['FIXTURE_FAIL', 'FIXTURE_WAIT'],
    tasks: {
      build: { inputs: ['src/**', 'build.mjs', 'package.json'], outputs: ['dist/**'] },
      noop: { outputs: [] },
    },
  };
  await put('turbo.json', config);
  await put('global.txt', 'initial');
  await put('.node-version', '24\n');
  // Outside every declared input: a toolchain the task uses but Turbo cannot see.
  await put('toolchain/compiler.txt', '1');
  await put('packages/app/package.json', {
    name: '@fixture/app',
    version: '1.0.0',
    dependencies: { 'is-number': '^7.0.0' },
    scripts: { build: 'node build.mjs' },
  });
  await put('packages/app/src/index.js', 'export const value = 1;');
  await put(
    'packages/app/build.mjs',
    "import fs from 'node:fs';import{createHash}from'node:crypto';if(process.env.FIXTURE_FAIL)process.exit(7);if(process.env.FIXTURE_WAIT){process.on('SIGINT',()=>process.exit(130));console.log('CONTROLLED WAITING');await new Promise(r=>setTimeout(r,30000));}console.log('CONTROLLED RUNTIME '+process.version+' TOOLCHAIN '+fs.readFileSync('../../toolchain/compiler.txt','utf8'));const source=fs.readFileSync('src/index.js','utf8');const key=createHash('sha256').update(source).digest('hex');fs.mkdirSync('.inner-cache',{recursive:true});const file='.inner-cache/'+key;const hit=fs.existsSync(file);if(!hit)fs.writeFileSync(file,source);fs.mkdirSync('dist',{recursive:true});fs.copyFileSync(file,'dist/index.js');console.log('CONTROLLED INNER COMPILER CACHE '+(hit?'HIT':'MISS'));",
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
  const buildTask = (record) => record.summary.tasks.find((t) => t.task === 'build');
  const finding = async (a, b) =>
    (await compare(a, b)).tasks.find((t) => t.id === '@fixture/app#build');
  lock.packages['node_modules/is-number'] = externalLock('7.0.1');
  await put('package-lock.json', lock);
  const externalLockChange = await capture('external-lock-change');
  assert.notEqual(
    buildTask(externalLockChange).hashOfExternalDependencies,
    buildTask(lockChange).hashOfExternalDependencies,
  );
  assert.notEqual(buildTask(externalLockChange).hash, buildTask(lockChange).hash);
  assert.equal(buildTask(externalLockChange).cache.status, 'MISS');
  const externalFinding = await finding(lockChange, externalLockChange);
  assert.equal(externalFinding.rule, 'changed-metadata');
  assert.ok(externalFinding.changes.some((c) => c.field === 'External dependency fingerprint'));
  // Declared toolchain channels change the native key; the cause stays a key change.
  await put('.node-version', '26\n');
  const runtimePin = await capture('declared-runtime-pin-change');
  assert.equal(buildTask(runtimePin).cache.status, 'MISS');
  const runtimePinReport = await compare(externalLockChange, runtimePin);
  assert.equal(
    runtimePinReport.tasks.find((t) => t.id === '@fixture/app#build').rule,
    'changed-key',
  );
  assert.ok(
    runtimePinReport.warnings.some((w) =>
      w.startsWith('Global cache metadata differs: file .node-version.'),
    ),
  );
  const rootPackage = JSON.parse(await readFile(path.join(temp, 'package.json'), 'utf8'));
  rootPackage.engines = { node: '>=24' };
  await put('package.json', rootPackage);
  const engines = await capture('declared-engines-change');
  assert.equal(buildTask(engines).cache.status, 'MISS');
  assert.equal((await finding(runtimePin, engines)).rule, 'changed-key');
  // An undeclared toolchain change keeps the key: native HIT replays output from the old one.
  await put('toolchain/compiler.txt', '2');
  const undeclared = await capture('undeclared-toolchain-change');
  assert.equal(buildTask(undeclared).cache.status, 'HIT');
  assert.equal(buildTask(undeclared).hash, buildTask(engines).hash);
  assert.match(undeclared.nativeOutput, /TOOLCHAIN 1/);
  assert.doesNotMatch(undeclared.nativeOutput, /TOOLCHAIN 2/);
  assert.equal((await finding(engines, undeclared)).rule, 'reused');
  if (altNode) {
    const version = execute(path.join(altNode, 'node'), ['--version']).stdout.trim();
    const replayed = undeclared.nativeOutput.match(/CONTROLLED RUNTIME (v[\d.]+)/)?.[1];
    assert.ok(replayed && replayed !== version, 'The alternate runtime must differ');
    const runtime = await capture('undeclared-runtime-change', [], {
      PATH: altNode + path.delimiter + env.PATH,
    });
    assert.equal(buildTask(runtime).cache.status, 'HIT');
    assert.equal(buildTask(runtime).hash, buildTask(undeclared).hash);
    assert.match(runtime.nativeOutput, new RegExp(`CONTROLLED RUNTIME ${replayed}`));
    assert.equal((await finding(undeclared, runtime)).rule, 'reused');
    runtime.runtimes = { replayedFrom: replayed, invokedWith: version };
  }
  // Declared variables: the summary names them and hashes their values.
  config.tasks.build.env = ['API_URL'];
  config.globalEnv = ['FIXTURE_GLOBAL'];
  await put('turbo.json', config);
  const envBefore = await capture('declared-env-baseline', [], { API_URL: 'https://one.invalid' });
  const envAfter = await capture('declared-env-change', [], { API_URL: 'https://two.invalid' });
  assert.equal(buildTask(envAfter).cache.status, 'MISS');
  assert.deepEqual(buildTask(envAfter).inputs, buildTask(envBefore).inputs);
  const envReport = await compare(envBefore, envAfter);
  const envFinding = envReport.tasks.find((t) => t.id === '@fixture/app#build');
  assert.equal(envFinding.rule, 'changed-metadata');
  assert.equal(envFinding.title, 'Declared environment variables changed.');
  assert.deepEqual(
    envFinding.changes.map((c) => c.field),
    ['Environment variable API_URL'],
  );
  for (const entry of buildTask(envAfter).environmentVariables.configured)
    assert.ok(!JSON.stringify(envReport).includes(entry.split('=')[1]), 'Value hashes stay out');
  const envUnset = await capture('declared-env-unset');
  assert.equal((await finding(envAfter, envUnset)).changes[0].after, 'Not set');
  // An undeclared variable is invisible to the native key and must not be reported.
  const envUndeclared = await capture('undeclared-env-change', [], { FIXTURE_UNDECLARED: '1' });
  assert.equal(buildTask(envUndeclared).cache.status, 'HIT');
  assert.deepEqual((await finding(envUnset, envUndeclared)).changes, []);
  const envGlobal = await capture('declared-global-env-change', [], { FIXTURE_GLOBAL: '1' });
  assert.equal(buildTask(envGlobal).cache.status, 'MISS');
  const envGlobalReport = await compare(envUndeclared, envGlobal);
  assert.equal(
    envGlobalReport.tasks.find((t) => t.id === '@fixture/app#build').rule,
    'changed-key',
  );
  assert.ok(
    envGlobalReport.warnings.some((w) =>
      w.startsWith('Global cache metadata differs: environment variable FIXTURE_GLOBAL.'),
    ),
  );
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
        nativeOutput: scrub(output),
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
  // The history of all these real builds, against a count made here from the same summaries.
  const again = { ms: 0, sameKey: 0, changedKey: 0 };
  records.forEach((record, i) => {
    const task = buildTask(record);
    if (i === 0 || task.cache.status !== 'MISS' || task.execution.exitCode !== 0) return;
    again[task.hash === buildTask(records[i - 1]).hash ? 'sameKey' : 'changedKey'] += 1;
    again.ms += task.execution.endTime - task.execution.startTime;
  });
  assert.ok(again.sameKey >= 2 && again.changedKey >= 5, 'the corpus covers both cases');
  const listed = execute(
    path.join(root, 'target/debug/rebuildlens'),
    ['history', temp, '--json'],
    root,
  );
  assert.equal(listed.status, 0, listed.stderr);
  const history = JSON.parse(listed.stdout);
  assert.equal(history.series.builds, records.length);
  assert.equal(history.tasks.length, 1);
  assert.deepEqual(history.tasks[0].ranAgain, again);
  assert.equal(history.tasks[0].failed, 1);
  assert.equal(history.tasks[0].cacheDisabled, true);
  const reused = records.filter((r) => buildTask(r).cache.status === 'HIT');
  assert.equal(history.tasks[0].reused, reused.length);
  assert.equal(
    history.tasks[0].lastReused.startedAtMs,
    reused.at(-1).summary.execution.startTime,
    'since when the task was not reused',
  );
  assert.equal(history.skipped?.length ?? 0, cancelledFiles.length, 'the interrupted build');
  // A no-script task is a native skipped/absent outcome, never a guessed cache hit.
  const noops = disabledAgain.summary.tasks.filter((t) => t.task === 'noop');
  assert.equal(
    noops.length,
    0,
    'Native Turbo omits the no-script task; absence is not a cache hit',
  );
  assert.equal(disabledAgain.summary.tasks.length, 1);
  // Undeclared toolchain/runtime changes are invisible to the native key (asserted above);
  // do not synthesize changed output bytes or an inner Next.js event from this compiler.
  for (const record of [...records, cancellation])
    assert.ok(!JSON.stringify(record).includes(homedir()), `${record.name} leaks a home path`);
  if (process.argv.includes('--record')) {
    await writeFile(
      path.join(root, 'docs/evidence/turbo-semantics/native-cases.json'),
      JSON.stringify(
        {
          platform: process.platform,
          arch: process.arch,
          node: process.version,
          turbo: '2.10.13',
          packageManager:
            'npm workspace lock v3; one locked external package (is-number), never installed',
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
    `Verified ${records.length} real Turbo runs and their history: reuse/restoration, force/inner-cache counterexample, source/global/env/config/lockfile/external-lock/toolchain/non-cacheable/failure cases.`,
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
