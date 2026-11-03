// Research harness only. Executes this repository's fixed fixture in an owned temp
// directory; never executes a command or path taken from imported evidence.
import {
  mkdtemp,
  mkdir,
  cp,
  readFile,
  writeFile,
  readdir,
  stat,
  rm,
  rename,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = path.join(root, 'fixtures/next-standalone');
const output = path.join(root, 'docs/evidence/next-standalone');
assert.equal(
  process.version,
  'v22.21.0',
  'Use Node 22.21.0 for the recorded feasibility combination.',
);
const temp = await mkdtemp(path.join(tmpdir(), 'rebuildlens-next-'));
const project = path.join(temp, 'project');
const staging = await mkdtemp(path.join(path.dirname(output), '.next-evidence-'));
const captureOutput = path.join(staging, 'complete');
await mkdir(captureOutput);
const env = {
  ...process.env,
  PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH,
  NEXT_TELEMETRY_DISABLED: '1',
  CI: '1',
  NO_COLOR: '1',
};
delete env.NODE_OPTIONS;
const sanitize = (text) =>
  stripVTControlCharacters(text)
    .replaceAll(temp, '<fixture>')
    .replaceAll(root, '<repository>')
    .replaceAll(process.env.HOME || '/nonexistent-home', '<home>');
function run(command, args, cwd = project) {
  const begin = performance.now();
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return {
    exitCode: result.status,
    elapsedMs: Math.round(performance.now() - begin),
    stdout: sanitize(result.stdout),
    stderr: sanitize(result.stderr),
  };
}
async function inventory(directory) {
  let files = 0,
    bytes = 0;
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const name = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(name);
      else if (entry.isFile()) {
        files++;
        bytes += (await stat(name)).size;
      }
    }
  }
  try {
    await visit(directory);
    return { present: true, files, bytes };
  } catch (error) {
    if (error.code === 'ENOENT') return { present: false, files: 0, bytes: 0 };
    throw error;
  }
}
const hash = async (file) =>
  createHash('sha256')
    .update(await readFile(path.join(project, file)))
    .digest('hex');
const cases = [];
try {
  await cp(fixture, project, {
    recursive: true,
    filter: (source) => !['node_modules', '.next'].includes(path.basename(source)),
  });
  const install = run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund']);
  assert.equal(install.exitCode, 0, install.stderr);
  const next = JSON.parse(
    await readFile(path.join(project, 'node_modules/next/package.json'), 'utf8'),
  );
  const webpackVersion = run(process.execPath, [
    '-e',
    "const w=require('next/dist/compiled/webpack/webpack');process.stdout.write(w.webpack.version)",
  ]).stdout.trim();
  assert.match(webpackVersion, /^5\.\d+\.\d+$/, 'Expected an observed bundled Webpack version');
  for (const name of [
    'baseline-cache-absent',
    'unchanged',
    'source-change',
    'config-change',
    'cache-absent',
    'cache-restored',
  ]) {
    if (name === 'source-change')
      await writeFile(
        path.join(project, 'app/page.jsx'),
        (await readFile(path.join(project, 'app/page.jsx'), 'utf8')).replace('original', 'changed'),
      );
    if (name === 'config-change')
      await writeFile(
        path.join(project, 'next.config.mjs'),
        'export default { poweredByHeader: true };\n',
      );
    if (name === 'cache-absent') {
      await cp(path.join(project, '.next/cache'), path.join(temp, 'saved-cache'), {
        recursive: true,
      });
      await rm(path.join(project, '.next/cache'), { recursive: true });
    }
    if (name === 'cache-restored') {
      await rm(path.join(project, '.next/cache'), { recursive: true });
      await cp(path.join(temp, 'saved-cache'), path.join(project, '.next/cache'), {
        recursive: true,
      });
    }
    const cacheBefore = await inventory(path.join(project, '.next/cache'));
    const inputs = {
      sourceSha256: await hash('app/page.jsx'),
      configSha256: await hash('next.config.mjs'),
      lockSha256: await hash('package-lock.json'),
    };
    const build = run('npm', ['run', 'build']);
    await writeFile(
      path.join(captureOutput, name + '.txt'),
      `Command: npm run build (next build --webpack)\nExit: ${build.exitCode}\nElapsed ms: ${build.elapsedMs}\n\nSTDOUT\n${build.stdout}\nSTDERR\n${build.stderr}`,
    );
    assert.equal(build.exitCode, 0, `${name}: ${build.stderr}`);
    cases.push({
      name,
      ...inputs,
      cacheBefore,
      cacheAfter: await inventory(path.join(project, '.next/cache')),
      exitCode: build.exitCode,
      elapsedMs: build.elapsedMs,
      restoration:
        name === 'cache-restored'
          ? 'Harness copied its own saved cache; not a CI provider observation'
          : 'No CI restoration observed',
      compilerReuse: 'unknown',
      outerTaskCache: 'not present (no task runner)',
    });
  }
  await writeFile(
    path.join(captureOutput, 'observations.json'),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        npm: run('npm', ['--version']).stdout.trim(),
        next: next.version,
        webpackVersion,
        bundler: 'Next.js bundled Webpack (--webpack)',
        command: 'npm run build',
        telemetry: 'disabled',
        capture: 'coarse evidence only; unsupported for cache-cause comparison',
        cases,
      },
      null,
      2,
    ) + '\n',
  );
  // Publish one complete set, preserving the previous set on a failed run.
  const previous = path.join(staging, 'previous');
  await rename(output, previous);
  try {
    await rename(captureOutput, output);
  } catch (error) {
    await rename(previous, output);
    throw error;
  }
  console.log(`Recorded ${cases.length} real standalone builds in ${output}`);
} finally {
  await rm(temp, { recursive: true, force: true });
  await rm(staging, { recursive: true, force: true });
}
