// The MCP server as a client sees it: newline-delimited JSON-RPC over the real binary's stdin
// and stdout, on the current protocol revision and on the previous one that uses `initialize`.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';

const bin = path.resolve('target/debug/rebuildlens');
const CURRENT = '2026-07-28';
const schemaErrors = (schema, value) => {
  // Strict like the official SDKs: an unknown keyword or number format is an error here.
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true });
  return ajv.validate(schema, value) ? null : ajv.errorsText();
};

// A failed test must not leave its server running: the suite would hang instead of failing.
const running = new Set();
afterEach(() => running.forEach((child) => child.kill('SIGKILL')));
function connect(args, { current = false } = {}) {
  const child = spawn(bin, ['mcp', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  running.add(child);
  child.once('exit', () => running.delete(child));
  const waiting = new Map();
  const stray = [];
  let buffer = '';
  let id = 0;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      // Anything on stdout that is not a protocol message breaks every client.
      const message = JSON.parse(line);
      const resolve = waiting.get(message.id);
      if (resolve) resolve(message);
      else stray.push(message);
    }
  });
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  const write = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': CURRENT,
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const request = (method, params = {}) => {
    const next = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No answer to ${method}`)), 15_000);
      waiting.set(next, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      write({
        jsonrpc: '2.0',
        id: next,
        method,
        params: current ? { ...params, _meta } : params,
      });
    });
  };
  return {
    request,
    raw: (text) => child.stdin.write(text),
    call: async (name, args = {}) =>
      (await request('tools/call', { name, arguments: args })).result,
    initialize: async () => {
      const answer = await request('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      });
      write({ jsonrpc: '2.0', method: 'notifications/initialized' });
      return answer.result;
    },
    close: async () => {
      child.stdin.end();
      const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
      const code = await exited;
      clearTimeout(timer);
      return { code, stray };
    },
  };
}

async function project() {
  const base = await mkdtemp(path.join(tmpdir(), 'rebuildlens-mcp-'));
  const root = path.join(base, 'repo');
  await mkdir(path.join(root, '.turbo/runs'), { recursive: true });
  await copyFile('fixtures/turbo/before.json', path.join(root, '.turbo/runs/one.json'));
  await copyFile('fixtures/turbo/after.json', path.join(root, '.turbo/runs/two.json'));
  return { base, root, remove: () => rm(base, { recursive: true, force: true }) };
}

test('an agent can list builds and explain the newest one on both protocol revisions', async () => {
  const p = await project();
  try {
    for (const current of [false, true]) {
      const client = connect(['--root', p.root], { current });
      if (current) {
        const { result } = await client.request('server/discover');
        assert.ok(result.supportedVersions.includes(CURRENT));
        assert.match(result.instructions, /compare_builds/);
      } else {
        const info = await client.initialize();
        assert.equal(info.serverInfo.name, 'rebuildlens');
        assert.match(info.instructions, /compare_builds/);
      }
      const { tools } = (await client.request('tools/list')).result;
      // Some clients cannot read a list of types, such as ["string", "null"].
      assert.doesNotMatch(JSON.stringify(tools), /"type":\[|"default":null/);
      assert.deepEqual(tools.map((t) => t.name).sort(), [
        'compare_builds',
        'list_builds',
        'task_history',
      ]);
      for (const tool of tools) {
        assert.equal(tool.annotations.readOnlyHint, true, tool.name);
        assert.equal(tool.annotations.openWorldHint, false, tool.name);
        assert.equal(schemaErrors(tool.inputSchema, {}), null, 'every argument is optional');
      }
      const answers = {
        list_builds: await client.call('list_builds'),
        compare_builds: await client.call('compare_builds'),
        task_history: await client.call('task_history'),
      };
      for (const tool of tools) {
        const answer = answers[tool.name];
        assert.ok(!answer.isError, JSON.stringify(answer.content));
        assert.equal(schemaErrors(tool.outputSchema, answer.structuredContent), null);
        // Clients without structured output read the same answer as text.
        assert.deepEqual(JSON.parse(answer.content[0].text), answer.structuredContent);
      }
      assert.equal(answers.list_builds.structuredContent.builds.length, 2);
      const { after, counts, tasks } = answers.compare_builds.structuredContent;
      assert.equal(after.path, '.turbo/runs/two.json');
      assert.ok(counts.executed > 0);
      assert.equal(tasks[0].rule, 'changed-input');
      assert.ok(tasks.every((t) => t.rule !== 'reused'));
      // Every text is sent once, and each task leads to its own.
      const { explanations } = answers.compare_builds.structuredContent;
      assert.deepEqual(
        explanations.map((e) => e.id),
        [...new Set(tasks.map((t) => t.explanation))],
      );
      assert.equal(new Set(explanations.map((e) => e.text)).size, explanations.length);
      assert.ok(tasks.length > explanations.length, 'the fixture has tasks that share a text');
      assert.deepEqual(await client.close(), { code: 0, stray: [] });
    }
  } finally {
    await p.remove();
  }
});

// An agent pays for every byte: the tool list in each session, the answers in each call. Raise a
// limit only with a reason in the pull request.
test('the tool list and the answers stay small', async () => {
  const p = await project();
  try {
    const client = connect(['--root', p.root]);
    await client.initialize();
    const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
    const answer = async (name) => (await client.call(name)).structuredContent;
    for (const [what, size, limit] of [
      ['tools/list', bytes((await client.request('tools/list')).result.tools), 11_600],
      ['list_builds', bytes(await answer('list_builds')), 450],
      ['compare_builds', bytes(await answer('compare_builds')), 2_000],
      ['task_history', bytes(await answer('task_history')), 1_500],
    ]) {
      assert.ok(
        size <= limit,
        `${what} is ${size} bytes, the limit is ${limit}. Shorten it, or raise the limit and give the reason in the pull request.`,
      );
    }
    await client.close();
  } finally {
    await p.remove();
  }
});

test('the server reads nothing outside its project and explains refused calls', async () => {
  const p = await project();
  try {
    await copyFile('fixtures/turbo/before.json', path.join(p.base, 'outside.json'));
    await symlink(path.join(p.base, 'outside.json'), path.join(p.root, 'link.json'));
    await writeFile(path.join(p.root, 'secret.json'), 'TOKEN=do-not-repeat');
    if (process.platform !== 'win32') execFileSync('mkfifo', [path.join(p.root, 'pipe.json')]);
    const client = connect(['--root', p.root]);
    await client.initialize();
    const after = '.turbo/runs/two.json';
    for (const [args, reason] of [
      [{ before: '../outside.json', after }, /outside the project/],
      [{ before: path.join(p.base, 'outside.json'), after }, /outside the project/],
      [{ before: 'link.json', after }, /outside the project/],
      [{ before: 'pipe.json', after }, /not a regular file/],
      [{ before: 'missing.json', after }, /could not be opened/],
      [{ before: 'secret.json', after }, /expected value/],
      [{ after }, /both `before` and `after`/],
      [{ task: 'nope#build' }, /package#task/],
      [{ befor: 'x' }, /unknown field/],
    ]) {
      const result = await client.call('compare_builds', args);
      const text = result.content[0].text;
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(text, reason);
      assert.ok(!text.includes('do-not-repeat') && !text.includes(p.root), text);
    }
    for (const [args, reason] of [
      [{ like: '../outside.json' }, /outside the project/],
      [{ like: 'link.json' }, /outside the project/],
      [{ like: 'secret.json' }, /expected value/],
      [{ project: '..' }, /unknown field/],
    ]) {
      const result = await client.call('task_history', args);
      const text = result.content[0].text;
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(text, reason);
      assert.ok(!text.includes('do-not-repeat') && !text.includes(p.root), text);
    }
    client.raw('this is not JSON\n');
    assert.ok(!(await client.call('list_builds')).isError, 'still serving after a bad line');
    assert.equal((await client.close()).code, 0);
  } finally {
    await p.remove();
  }
});

test('a runs folder that is a link out of the project is refused', async () => {
  const p = await project();
  try {
    const root = path.join(p.base, 'linked');
    await mkdir(root);
    await symlink(path.join(p.root, '.turbo'), path.join(root, '.turbo'));
    const client = connect(['--root', root]);
    await client.initialize();
    for (const name of ['list_builds', 'compare_builds', 'task_history']) {
      const result = await client.call(name);
      assert.equal(result.isError, true, name);
      assert.match(result.content[0].text, /\.turbo\/runs is outside the project/);
    }
    await client.close();
  } finally {
    await p.remove();
  }
});

test('the CLI gives the same short answers, and they match their published schemas', async () => {
  const p = await project();
  try {
    const run = (...args) => spawnSync(bin, args, { cwd: p.root, encoding: 'utf8' });
    const schema = (name) => JSON.parse(run('schema', '--contract', name).stdout);
    const short = run('compare', '--brief');
    assert.equal(short.status, 0, short.stderr);
    const brief = JSON.parse(short.stdout);
    assert.equal(schemaErrors(schema('brief'), brief), null);
    const builds = JSON.parse(run('builds', '--json').stdout);
    assert.equal(schemaErrors(schema('builds'), builds), null);

    const client = connect(['--root', p.root]);
    await client.initialize();
    assert.deepEqual((await client.call('compare_builds')).structuredContent, brief);
    assert.deepEqual((await client.call('list_builds')).structuredContent, builds);
    await client.close();

    assert.equal(run('compare', 'one.json').status, 2, 'one build is not a comparison');
    assert.equal(run('compare', '--brief', '--json').status, 2);
    assert.equal(run('compare', '--task', 'web#build').status, 2, '--task needs --brief');
    assert.match(run('builds').stdout, /two\.json/);
  } finally {
    await p.remove();
  }
});

// The committed corpus holds summaries of real Turbo runs, see docs/TURBO_SEMANTICS.md.
test('the history of real builds is the same in the CLI and over MCP', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'rebuildlens-history-'));
  try {
    await mkdir(path.join(root, '.turbo/runs'), { recursive: true });
    const corpus = 'docs/evidence/turbo-semantics/native-cases.json';
    const { records } = JSON.parse(await readFile(corpus, 'utf8'));
    for (const { name, summary } of records)
      await writeFile(path.join(root, `.turbo/runs/${name}.json`), JSON.stringify(summary));
    const run = (...args) => spawnSync(bin, args, { cwd: root, encoding: 'utf8' });
    const history = JSON.parse(run('history', '--json').stdout);
    const schema = JSON.parse(run('schema', '--contract', 'history').stdout);
    assert.equal(schemaErrors(schema, history), null);

    const { series, tasks } = history;
    assert.equal(series.builds, records.length);
    assert.equal(series.oldest.path, '.turbo/runs/baseline.json');
    assert.equal(series.newest.path, '.turbo/runs/failed-build.json');
    const [task] = tasks;
    const count = (wanted) =>
      records.filter(({ summary: { tasks: t } }) => {
        const { exitCode } = t[0].execution;
        return wanted === (exitCode ? 'FAILED' : t[0].cache.status);
      }).length;
    assert.deepEqual(
      [task.id, task.reused, task.executed, task.failed],
      ['@fixture/app#build', count('HIT'), count('MISS'), 1],
    );
    // The first build is no repetition.
    assert.equal(task.ranAgain.sameKey + task.ranAgain.changedKey, task.executed - 1);
    assert.ok(task.ranAgain.sameKey >= 2, 'forced and not cacheable');
    assert.equal(task.lastReused.path, '.turbo/runs/declared-output-not-produced-again.json');

    const client = connect(['--root', root]);
    await client.initialize();
    assert.deepEqual((await client.call('task_history')).structuredContent, history);
    const { structuredContent: two } = await client.call('task_history', { limit: 2 });
    assert.deepEqual([two.series.builds, two.notRead], [2, records.length - 2]);
    await client.close();

    const text = run('history').stdout;
    assert.match(text, /@fixture\/app#build/);
    assert.match(text, /last reused in \.turbo\/runs\/declared-output-not-produced-again\.json/);
    assert.equal(run('history', '--like', 'missing.json').status, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a project without recorded builds gets a next step', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-empty-'));
  try {
    const run = (...args) => spawnSync(bin, args, { cwd: dir, encoding: 'utf8' });
    assert.match(run('builds').stdout, /--summarize/);
    const history = run('history');
    assert.equal(history.status, 0);
    assert.match(history.stdout, /at least two builds/);
    const compared = run('compare');
    assert.equal(compared.status, 2);
    assert.match(compared.stderr, /--summarize/);
    const missing = run('mcp', '--root', 'nowhere');
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /nowhere could not be opened/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('every command and option in the agent documentation exists', async () => {
  const help = new Map();
  const options = (command) => {
    if (!help.has(command)) {
      const result = spawnSync(bin, [command, '--help'], { encoding: 'utf8' });
      assert.equal(result.status, 0, `rebuildlens ${command} is documented but does not exist`);
      help.set(command, result.stdout);
    }
    return help.get(command);
  };
  let checked = 0;
  for (const file of ['skills/rebuildlens/SKILL.md', 'docs/MCP.md', 'README.md']) {
    const text = await readFile(file, 'utf8');
    for (const [, command, rest] of text.matchAll(/\brebuildlens ([a-z]+)\b([^\n`]*)/g)) {
      // Only lines that are written as commands: in a code block or in backticks.
      const line = `rebuildlens ${command}${rest}`;
      if (!text.includes(`\`${line}`) && !text.includes(`\n${line}`)) continue;
      const known = options(command);
      // A recorded build's own options follow `--`.
      for (const [option] of rest.split(/ -- |#(?= )/)[0].matchAll(/--[a-z][a-z-]*/g)) {
        assert.ok(known.includes(option), `${file}: ${line}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 5, 'the documentation still contains commands to check');
});
