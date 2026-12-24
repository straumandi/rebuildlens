// The sentences the app shows, checked against the facts they are made from. No browser needed.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  parseReport,
  type CaptureEntry,
  type Report,
  type Rule,
  type Task,
} from '../../packages/contracts';
import { defaultPair } from '../../packages/ui/capture-pair';
import { answer, opening, plain, reason, shortNames } from '../../packages/ui/wording';

const demo = parseReport(JSON.parse(readFileSync('packages/contracts/demo.json', 'utf8')));
const [build, , webBuild, , cached] = demo.tasks;
const report = (...tasks: Partial<Task>[]): Report => ({
  ...demo,
  tasks: tasks.map((t, i) => ({
    ...cached,
    id: `pkg#t${i}`,
    package: 'pkg',
    changes: [],
    dependencies: [],
    changedDependencies: [],
    ...t,
  })),
});
const ran = (rule: Rule, more: Partial<Task> = {}): Partial<Task> => ({
  rule,
  afterStatus: 'MISS',
  ...more,
});
const file = (field: string) => ({ kind: 'file' as const, field, before: 'a', after: 'b' });
const sentence = (r: Report) => {
  const o = opening(r);
  return [o.title, plain(o.lead), o.rest].filter(Boolean).join(' | ');
};

test('the opening sentence follows recorded links to changed files', () => {
  expect(sentence(demo)).toBe(
    '4 of 6 tasks ran in the second build. | All 4 are linked to one changed file in @fixture/shared: src/index.js | 2 came from the cache.',
  );
  // The same path in two packages is two files; a cycle ends.
  const two = report(
    ran('changed-input', {
      package: 'a',
      changes: [file('x.ts')],
      changedDependencies: ['pkg#t1'],
    }),
    ran('changed-input', {
      package: 'b',
      changes: [file('x.ts')],
      changedDependencies: ['pkg#t0'],
    }),
  );
  expect(sentence(two)).toBe(
    'All 2 tasks ran in the second build. | Both are linked to 2 changed files.',
  );
});
test('the opening sentence never explains what was not recorded', () => {
  expect(sentence(report(ran('same-key-miss'), {}))).toBe(
    '1 of 2 tasks ran in the second build. | No changed input file was recorded for the tasks that ran. 1 came from the cache.',
  );
  const mixed = report(
    ran('changed-input', { changes: [file('x.ts')] }),
    ran('missing-evidence'),
    { rule: 'failed', afterStatus: 'FAILED' },
    { rule: 'unknown', afterStatus: 'UNKNOWN' },
    { rule: 'unmatched', afterStatus: 'UNAVAILABLE' },
  );
  expect(sentence(mixed)).toBe(
    '3 of 4 tasks ran in the second build. | 1 is linked to one changed file in pkg: x.ts | 1 has another or no recorded cause. 1 failed. 1 has an unknown cache result. 1 more task is only in the first build.',
  );
  expect(sentence(report({}, {}))).toBe('All 2 tasks came from the cache.');
  expect(sentence(report({}, { rule: 'unknown', afterStatus: 'UNKNOWN' }))).toBe(
    'No task is known to have run in the second build. | 1 came from the cache. 1 has an unknown cache result.',
  );
  expect(sentence(report())).toBe('The second build recorded no tasks.');
});
test('each rule has its own finding, and gaps never read as unchanged', () => {
  const say = (t: Partial<Task>) => {
    const [task] = report(t).tasks;
    const a = answer(task);
    return `${reason(task, (id) => id)} | ${plain(a.title)} | ${a.why}`;
  };
  expect(plain(answer(build).title)).toBe('An input file changed: src/index.js');
  expect(answer(build).why).toContain("doesn't see the text of a file");
  expect(answer(webBuild).why).toContain('not proof that the output');
  expect(say(ran('missing-evidence', { afterHash: null }))).toContain(
    'does not mean that nothing changed',
  );
  expect(say(ran('missing-evidence'))).toContain('did not record the input files');
  // A same-key miss is not evidence of eviction or of an unavailable remote cache.
  expect(say(ran('same-key-miss'))).toContain("can't show why");
  expect(say({ rule: 'unmatched', afterStatus: 'UNAVAILABLE' })).toContain('Only in the first');
  expect(say({ rule: 'unmatched', beforeStatus: 'UNAVAILABLE' })).toContain('Only in the second');
  const variable = {
    kind: 'configuration' as const,
    field: 'Environment variable API_URL',
    before: 'x',
    after: 'y',
  };
  expect(say(ran('changed-metadata', { changes: [variable] }))).toContain(
    'An environment variable changed: API_URL',
  );
  expect(
    say(ran('changed-metadata', { changes: [{ ...variable, field: 'Task definition' }] })),
  ).toContain("The task's settings or its external packages changed.");
});
test('names lose their scope only when every task shares it', () => {
  expect(shortNames(demo)('@fixture/web#build')).toBe('web#build');
  const mixed = { ...demo, tasks: [build, { ...build, id: '@other/web#build' }] };
  expect(shortNames(mixed)('@fixture/shared#build')).toBe('@fixture/shared#build');
});
test('the capture folder offers the two newest recorded builds, older one first', () => {
  const entry = (id: string, startedAtMs?: number): CaptureEntry => ({
    id,
    state: {
      state: 'ready',
      capture: { ...demo.after.capture, origin: 'recorded' },
      recording: startedAtMs
        ? {
            commandFingerprint: '0123456789abcdef',
            stdoutBytes: 0,
            stderrBytes: 0,
            status: 'completed',
            startedAtMs,
            endedAtMs: startedAtMs + 1,
            exitCode: 0,
            signal: null,
            program: 'pnpm',
            argumentCount: 1,
            revision: null,
            dirty: null,
            logsTruncated: false,
          }
        : null,
    },
  });
  expect(defaultPair([entry('after', 30), entry('before', 20), entry('oldest', 10)])).toEqual([
    'before',
    'after',
  ]);
  // Without a recorded time there is no order to claim, so the folder order stays.
  expect(defaultPair([entry('a'), entry('b', 10)])).toEqual(['a', 'b']);
  expect(defaultPair([entry('only', 10)])).toEqual(['only', '']);
  expect(defaultPair([])).toEqual(['', '']);
});
