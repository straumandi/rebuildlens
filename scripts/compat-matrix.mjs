// Turbo compatibility matrix (#14). Builds a realistic monorepo in a temporary directory - a
// Next.js app, a React + Vite app and a Node service on a shared React UI package - runs real
// Turbo builds for each package manager and Turbo version, and checks the RebuildLens
// explanation of each investigation. Opt-in (`pnpm compat:matrix`): it installs packages from
// the npm registry into the temporary directory and never touches a user project.
//
//   node scripts/compat-matrix.mjs [--out docs/evidence/compat-matrix.json] [--only npm:2.11.10]
//   node scripts/compat-matrix.mjs --prepare <new-dir>   # installed npm monorepo for first-use reviews
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { validateReport } from '../packages/contracts/generated/validators.js';

const root = path.resolve(import.meta.dirname, '..');
const bin = path.join(root, 'target/debug/rebuildlens');
const arg = (name) => {
  const value = process.argv[process.argv.indexOf(name) + 1];
  assert.ok(value && !value.startsWith('--'), `${name} needs a value`);
  return value;
};
const outFile = process.argv.includes('--out') ? path.resolve(arg('--out')) : null;
const only = process.argv.includes('--only') ? arg('--only') : null;
// Exact versions tested. Turbo versions outside this list are reported as unverified.
const matrix = [
  { pm: 'npm', turbo: '2.9.18' },
  { pm: 'npm', turbo: '2.10.13' },
  { pm: 'npm', turbo: '2.11.10' },
  { pm: 'pnpm', turbo: '2.11.10' },
  { pm: 'npm', turbo: '2.11.17' },
  { pm: 'pnpm', turbo: '2.11.17' },
].filter((m) => !only || `${m.pm}:${m.turbo}` === only);
assert.ok(matrix.length > 0, `Unknown --only combination: ${only}`);
const versions = { next: '16.4.3', react: '19.3.1', vite: '7.3.7', plugin: '5.2.0', ts: '5.9.3' };
const env = {
  ...process.env,
  TURBO_TELEMETRY_DISABLED: '1',
  NEXT_TELEMETRY_DISABLED: '1',
  DO_NOT_TRACK: '1',
  CI: '1',
};

function run(command, args, cwd, timeout = 600_000) {
  const started = performance.now();
  const r = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout, maxBuffer: 64 << 20 });
  if (r.status !== 0)
    throw new Error(`${command} ${args.join(' ')} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return { ...r, ms: performance.now() - started };
}
const json = (v) => JSON.stringify(v, null, 2) + '\n';
async function put(dir, file, content) {
  await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
  await writeFile(path.join(dir, file), typeof content === 'string' ? content : json(content));
}

async function workspace(dir, pm) {
  const deps = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v]));
  await put(dir, 'package.json', {
    name: 'compat-monorepo',
    private: true,
    packageManager: pm === 'pnpm' ? 'pnpm@11.25.0' : 'npm@10.9.2',
    ...(pm === 'npm' ? { workspaces: ['apps/*', 'packages/*'] } : {}),
    devDependencies: { typescript: versions.ts },
  });
  // pnpm 11 runs dependency build scripts only when allowed; esbuild (Vite) needs its own,
  // sharp (Next.js) is optional and stays disabled.
  if (pm === 'pnpm')
    await put(
      dir,
      'pnpm-workspace.yaml',
      'packages:\n  - apps/*\n  - packages/*\nallowBuilds:\n  esbuild: true\n  sharp: false\n',
    );
  await put(dir, 'README.md', '# Compatibility monorepo\n');
  await put(dir, '.gitignore', 'node_modules\n.turbo\n.next\nout\ndist\n');
  await put(dir, 'turbo.json', {
    $schema: 'https://turbo.build/schema.json',
    tasks: {
      build: {
        dependsOn: ['^build'],
        outputs: ['dist/**', 'out/**', '.next/**', '!.next/cache/**'],
      },
      test: { dependsOn: ['build'], outputs: [] },
    },
  });
  const workspaceDep = pm === 'pnpm' ? 'workspace:*' : '*';
  const tsconfig = (extra = {}) => ({
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      skipLibCheck: true,
      outDir: 'dist',
      declaration: true,
      ...extra,
    },
    include: ['src'],
  });
  // Shared React UI package, compiled to ESM JavaScript and declarations.
  await put(dir, 'packages/ui/package.json', {
    name: '@compat/ui',
    version: '1.0.0',
    type: 'module',
    exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
    scripts: { build: 'tsc -p .', test: 'node --test test/ui.test.mjs' },
    peerDependencies: { react: versions.react },
    devDependencies: deps({
      react: versions.react,
      '@types/react': '19.3.0',
      typescript: versions.ts,
    }),
  });
  await put(dir, 'packages/ui/tsconfig.json', tsconfig({ jsx: 'react-jsx' }));
  await put(dir, 'packages/ui/src/index.ts', "export { Button } from './Button.js';\n");
  await put(
    dir,
    'packages/ui/src/Button.tsx',
    'export function Button({ label }: { label: string }) {\n  return <button type="button">{label}</button>;\n}\n',
  );
  await put(
    dir,
    'packages/ui/test/ui.test.mjs',
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { Button } from '../dist/index.js';\ntest('exports Button', () => assert.equal(typeof Button, 'function'));\n",
  );
  // Next.js app (App Router) using the shared package.
  await put(dir, 'apps/web/package.json', {
    name: '@compat/web',
    version: '1.0.0',
    private: true,
    scripts: { build: 'next build', test: 'node -e "process.exit(0)"' },
    dependencies: {
      '@compat/ui': workspaceDep,
      next: versions.next,
      react: versions.react,
      'react-dom': versions.react,
    },
    devDependencies: {
      '@types/react': '19.3.0',
      '@types/node': '24.19.2',
      typescript: versions.ts,
    },
  });
  await put(dir, 'apps/web/next.config.mjs', 'export default { output: "export" };\n');
  await put(dir, 'apps/web/tsconfig.json', {
    compilerOptions: {
      target: 'ES2022',
      lib: ['dom', 'dom.iterable', 'esnext'],
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      module: 'esnext',
      moduleResolution: 'bundler',
      jsx: 'preserve',
      incremental: false,
      isolatedModules: true,
      esModuleInterop: true,
      resolveJsonModule: true,
      plugins: [{ name: 'next' }],
    },
    include: ['next-env.d.ts', 'app/**/*.tsx'],
  });
  await put(
    dir,
    'apps/web/app/layout.tsx',
    'export default function Layout({ children }: { children: React.ReactNode }) {\n  return (<html lang="en"><body>{children}</body></html>);\n}\n',
  );
  await put(
    dir,
    'apps/web/app/page.tsx',
    'import { Button } from \'@compat/ui\';\nexport default function Page() {\n  return <Button label="Next.js" />;\n}\n',
  );
  // React + Vite app using the shared package.
  await put(dir, 'apps/app/package.json', {
    name: '@compat/app',
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: { build: 'vite build', test: 'node -e "process.exit(0)"' },
    dependencies: {
      '@compat/ui': workspaceDep,
      react: versions.react,
      'react-dom': versions.react,
    },
    devDependencies: { vite: versions.vite, '@vitejs/plugin-react': versions.plugin },
  });
  await put(
    dir,
    'apps/app/vite.config.mjs',
    "import react from '@vitejs/plugin-react';\nexport default { plugins: [react()] };\n",
  );
  await put(
    dir,
    'apps/app/index.html',
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>\n',
  );
  await put(
    dir,
    'apps/app/src/main.jsx',
    "import { createRoot } from 'react-dom/client';\nimport { Button } from '@compat/ui';\ncreateRoot(document.getElementById('root')).render(<Button label=\"Vite\" />);\n",
  );
  // Node service, compiled with tsc and tested with node --test. It does not depend on ui.
  await put(dir, 'apps/api/package.json', {
    name: '@compat/api',
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: { build: 'tsc -p .', test: 'node --test dist/health.test.js' },
    devDependencies: { '@types/node': '24.19.2', typescript: versions.ts },
  });
  await put(dir, 'apps/api/tsconfig.json', tsconfig());
  await put(
    dir,
    'apps/api/src/health.test.ts',
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { health } from './server.js';\ntest('health', () => assert.equal(health().ok, true));\n",
  );
  await put(
    dir,
    'apps/api/src/server.ts',
    "import { createServer } from 'node:http';\nexport const health = () => ({ ok: true });\nif (process.argv[2] === 'serve') createServer((_, res) => res.end(JSON.stringify(health()))).listen(3000);\n",
  );
  run('git', ['init', '-q'], dir);
  run('git', ['add', '-A'], dir);
  run(
    'git',
    ['-c', 'user.name=compat', '-c', 'user.email=compat@example.invalid', 'commit', '-qm', 'init'],
    dir,
  );
}

async function latestSummary(dir) {
  const runs = path.join(dir, '.turbo/runs');
  const entries = await Promise.all(
    (await readdir(runs)).map(async (f) => JSON.parse(await readFile(path.join(runs, f), 'utf8'))),
  );
  return entries.sort((a, b) => b.execution.startTime - a.execution.startTime)[0];
}
async function build(dir, store, name) {
  const r = run(
    path.join(dir, 'node_modules/.bin/turbo'),
    ['run', 'build', 'test', '--summarize', '--cache=local:rw', '--ui=stream'],
    dir,
  );
  const summary = await latestSummary(dir);
  const file = path.join(store, `${name}.json`);
  await writeFile(file, JSON.stringify(summary));
  return { file, ms: r.ms, summary };
}
function maxRss(stderr) {
  const mac = stderr.match(/(\d+)\s+maximum resident set size/);
  if (mac) return Math.round(Number(mac[1]) / 1024 / 1024);
  const linux = stderr.match(/Maximum resident set size \(kbytes\): (\d+)/);
  return linux ? Math.round(Number(linux[1]) / 1024) : null;
}
function compare(before, after, store, label) {
  const flag = process.platform === 'darwin' ? '-l' : '-v';
  const out = path.join(store, `${label}.report.json`);
  const r = spawnSync(
    '/usr/bin/time',
    [flag, bin, 'compare', before, after, '--json', '--output', out],
    {
      encoding: 'utf8',
      env,
      maxBuffer: 64 << 20,
      timeout: 60_000,
    },
  );
  assert.equal(r.status, 0, `${label}: ${r.stderr}`);
  const report = JSON.parse(r.stdout);
  assert.ok(validateReport(report), `${label}: ${JSON.stringify(validateReport.errors)}`);
  return { report, rssMiB: maxRss(r.stderr), exported: out };
}
const byId = (report) => Object.fromEntries(report.tasks.map((t) => [t.id, t]));

async function combination({ pm, turbo }, results) {
  const base = await mkdtemp(path.join(tmpdir(), `rebuildlens-compat-${pm}-`));
  const dir = path.join(base, 'repo');
  const store = path.join(base, 'summaries');
  await mkdir(store);
  const result = {
    packageManager: pm,
    turbo,
    layout: `${pm} workspaces: apps/{web,app,api}, packages/ui`,
  };
  try {
    await workspace(dir, pm);
    const install =
      pm === 'pnpm'
        ? ['pnpm', ['install', '--config.confirmModulesPurge=false']]
        : ['npm', ['install', '--no-audit', '--no-fund', '--loglevel=error']];
    run(...install, dir, 900_000);
    if (pm === 'pnpm') run('pnpm', ['add', '-Dw', `turbo@${turbo}`, '--reporter=silent'], dir);
    else
      run(
        'npm',
        ['install', '-D', `turbo@${turbo}`, '--no-audit', '--no-fund', '--loglevel=error'],
        dir,
      );
    result.versions = { ...versions, node: process.version };
    const cold = await build(dir, store, 'cold');
    assert.equal(cold.summary.turboVersion, turbo);
    // 1. Unchanged rebuild. `next build` writes next-env.d.ts and may rewrite tsconfig.json
    // in the app on its first run, so the Next.js task can miss once on changed inputs. The
    // explanation must name those files; every other task must be reused.
    const second = await build(dir, store, 'second');
    const unchanged = compare(cold.file, second.file, store, 'unchanged');
    result.firstRebuild = [];
    for (const t of unchanged.report.tasks) {
      if (t.afterStatus === 'HIT') continue;
      assert.equal(t.id.startsWith('@compat/web#'), true, `${t.id} reused: ${JSON.stringify(t)}`);
      assert.equal(t.rule === 'changed-input' || /upstream/.test(t.rule), true, JSON.stringify(t));
      const changed = t.changes.map((c) => c.field);
      assert.ok(
        changed.every((f) => ['next-env.d.ts', 'tsconfig.json'].includes(f)),
        changed.join(),
      );
      result.firstRebuild.push({ id: t.id, rule: t.rule, changed });
    }
    const cached = await build(dir, store, 'cached');
    const settled = compare(second.file, cached.file, store, 'settled');
    for (const t of settled.report.tasks)
      assert.equal(t.afterStatus, 'HIT', `${t.id} reused once settled`);
    const tasks = cached.summary.tasks.map((t) => t.taskId).sort();
    result.tasks = tasks;
    // 2. Edit the shared UI source.
    await writeFile(
      path.join(dir, 'packages/ui/src/Button.tsx'),
      'export function Button({ label }: { label: string }) {\n  return <button type="button" className="primary">{label}</button>;\n}\n',
    );
    const edited = await build(dir, store, 'edited');
    const investigation = compare(cached.file, edited.file, store, 'shared-edit');
    const t = byId(investigation.report);
    assert.equal(t['@compat/ui#build'].rule, 'changed-input');
    assert.ok(t['@compat/ui#build'].changes.some((c) => c.field === 'src/Button.tsx'));
    for (const id of ['@compat/web#build', '@compat/app#build']) {
      assert.equal(t[id].afterStatus, 'MISS', id);
      assert.match(t[id].rule, /upstream/, `${id}: ${t[id].rule}`);
    }
    for (const id of ['@compat/api#build', '@compat/api#test'])
      assert.equal(t[id].afterStatus, 'HIT', `${id} unaffected`);
    // 3. Edit a root file that is not a task input: everything is reused.
    await writeFile(path.join(dir, 'README.md'), '# Compatibility monorepo\n\nEdited.\n');
    const readme = await build(dir, store, 'readme');
    const reuse = compare(edited.file, readme.file, store, 'non-input-edit');
    for (const x of reuse.report.tasks) assert.equal(x.afterStatus, 'HIT', `${x.id} reused`);
    // 4. Relocated checkout (as on another CI runner): tasks still match by package#task.
    const moved = path.join(base, 'elsewhere', 'checkout');
    await cp(dir, moved, { recursive: true, verbatimSymlinks: true });
    const relocated = await build(moved, store, 'relocated');
    const relocation = compare(readme.file, relocated.file, store, 'relocated');
    assert.equal(
      relocation.report.tasks.length,
      tasks.length,
      'every task matched after relocation',
    );
    for (const x of relocation.report.tasks) assert.notEqual(x.rule, 'unmatched', x.id);
    // 5. A common misconfiguration: the Next.js static export folder is neither a declared
    // output nor ignored, so each build's output becomes the next build's input.
    await writeFile(path.join(dir, '.gitignore'), 'node_modules\n.turbo\n.next\ndist\n');
    await build(dir, store, 'undeclared-1');
    const undeclaredA = await build(dir, store, 'undeclared-2');
    const undeclaredB = await build(dir, store, 'undeclared-3');
    const undeclared = compare(undeclaredA.file, undeclaredB.file, store, 'undeclared-output');
    const web = byId(undeclared.report)['@compat/web#build'];
    assert.equal(web.rule, 'changed-input', JSON.stringify(web));
    assert.ok(
      web.changes.some((c) => c.field.startsWith('out/')),
      'explanation names out/ files',
    );
    await writeFile(path.join(dir, '.gitignore'), 'node_modules\n.turbo\n.next\nout\ndist\n');
    // Privacy defaults: the exported report carries no command text, env values or host paths.
    for (const r of [unchanged, settled, investigation, reuse, relocation, undeclared]) {
      const text = await readFile(r.exported, 'utf8');
      assert.ok(!text.includes(base), 'no absolute checkout path in the export');
      assert.ok(!/turbo run build/.test(text), 'no command text in the export');
    }
    // Recording overhead: the same cached build directly and through `rebuildlens record`.
    const direct = [];
    const recorded = [];
    for (let i = 0; i < 3; i++) {
      direct.push((await build(dir, store, `direct-${i}`)).ms);
      const capture = path.join(base, `record-${i}`);
      recorded.push(
        run(
          bin,
          [
            'record',
            '--output',
            capture,
            '--trust',
            '--',
            path.join(dir, 'node_modules/.bin/turbo'),
            'run',
            'build',
            'test',
            '--cache=local:rw',
            '--ui=stream',
          ],
          dir,
        ).ms,
      );
    }
    const median = (xs) => [...xs].sort((a, b) => a - b)[1];
    Object.assign(result, {
      investigations: {
        unchanged: unchanged.report.tasks.map((x) => [x.id, x.afterStatus, x.rule]),
        settled: settled.report.tasks.map((x) => [x.id, x.afterStatus, x.rule]),
        sharedEdit: investigation.report.tasks.map((x) => [x.id, x.afterStatus, x.rule]),
        nonInputEdit: reuse.report.tasks.map((x) => [x.id, x.afterStatus, x.rule]),
        relocated: relocation.report.tasks.map((x) => [x.id, x.afterStatus, x.rule]),
        undeclaredOutput: {
          rule: web.rule,
          changedOutFiles: web.changes.filter((c) => c.field.startsWith('out/')).length,
          title: web.title,
        },
      },
      timingMs: {
        coldBuild: Math.round(cold.ms),
        cachedBuildMedian: Math.round(median(direct)),
        recordedCachedBuildMedian: Math.round(median(recorded)),
      },
      compareMaxRssMiB: investigation.rssMiB,
      passed: true,
    });
  } catch (error) {
    Object.assign(result, { passed: false, error: String(error.message).slice(0, 2000) });
  } finally {
    results.push(result);
    await rm(base, { recursive: true, force: true });
  }
}

// Larger graph: the recorded fixture summary scaled to 2 000 tasks, compared against itself
// with one changed input. Measures parsing and matching cost, not build behavior.
async function scale() {
  const before = JSON.parse(await readFile(path.join(root, 'fixtures/turbo/before.json'), 'utf8'));
  const grow = (summary, edit) => {
    const tasks = [];
    for (let i = 0; i < 2000 / summary.tasks.length; i++)
      for (const t of summary.tasks) {
        const pkg = `${t.package}-${i}`;
        const inputs = Object.fromEntries(
          Object.entries(t.inputs ?? {}).map(([k, v]) => [
            k,
            edit && i === 0 ? v.replace(/.$/, 'f') : v,
          ]),
        );
        tasks.push({
          ...t,
          taskId: `${pkg}#${t.task}`,
          package: pkg,
          hash: edit && i === 0 ? t.hash.replace(/.$/, 'f') : t.hash,
          inputs,
          dependencies: (t.dependencies ?? []).map((d) => d.replace('#', `-${i}#`)),
        });
      }
    return { ...summary, tasks };
  };
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-scale-'));
  try {
    await writeFile(path.join(dir, 'a.json'), JSON.stringify(grow(before, false)));
    await writeFile(path.join(dir, 'b.json'), JSON.stringify(grow(before, true)));
    const started = performance.now();
    const r = compare(path.join(dir, 'a.json'), path.join(dir, 'b.json'), dir, 'scale');
    return {
      tasks: r.report.tasks.length,
      compareMs: Math.round(performance.now() - started),
      compareMaxRssMiB: r.rssMiB,
      summaryBytes: (await readFile(path.join(dir, 'b.json'))).length,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--prepare')) {
  const dir = path.resolve(arg('--prepare'));
  assert.ok(!existsSync(dir), `${dir} already exists`);
  await workspace(dir, 'npm');
  run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], dir, 900_000);
  run(
    'npm',
    ['install', '-D', 'turbo@2.11.10', '--no-audit', '--no-fund', '--loglevel=error'],
    dir,
  );
  run('git', ['add', '-A'], dir);
  run(
    'git',
    ['-c', 'user.name=compat', '-c', 'user.email=compat@example.invalid', 'commit', '-qm', 'turbo'],
    dir,
  );
  console.log(`Prepared ${dir}`);
  process.exit(0);
}
assert.ok(existsSync(bin), 'Run cargo build --locked first');
const results = [];
for (const m of matrix) {
  console.log(`· ${m.pm} + Turbo ${m.turbo}`);
  await combination(m, results);
  console.log(results.at(-1).passed ? '  passed' : `  FAILED: ${results.at(-1).error}`);
}
const report = {
  recordedAt: new Date().toISOString(),
  platform: `${process.platform}-${process.arch}`,
  node: process.version,
  results,
  scale: await scale(),
};
console.log(JSON.stringify(report.scale));
if (outFile) await writeFile(outFile, json(report));
if (results.some((r) => !r.passed)) process.exit(1);
