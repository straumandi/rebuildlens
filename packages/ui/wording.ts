// Plain sentences for a comparison, derived only from the report's structured facts. The limits
// of the evidence stay in the words: a changed fingerprint is not changed text, a dependency
// link is not proof of changed output, and missing evidence never reads as "unchanged".
import type { CacheStatus, Report, Task } from '../contracts';
import type { Tone } from './workbench';

/** Text that may end in a name shown as code. */
export interface Phrase {
  text: string;
  code?: string;
}
export const plain = (p: Phrase) => (p.code ? `${p.text} ${p.code}` : p.text);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const outcomes: Record<CacheStatus, { word: string; tone: Tone }> = {
  HIT: { word: 'cached', tone: 'good' },
  MISS: { word: 'ran', tone: 'warn' },
  FAILED: { word: 'failed', tone: 'bad' },
  UNAVAILABLE: { word: 'not in this build', tone: 'neutral' },
  UNKNOWN: { word: 'unknown', tone: 'neutral' },
};

const environment = 'Environment variable ';
const files = (t: Task) => t.changes.filter((c) => c.kind === 'file');
const onlyEnvironment = (t: Task) =>
  t.changes.length > 0 &&
  t.changes.every((c) => c.kind === 'configuration' && c.field.startsWith(environment));
const hashMissing = (t: Task) => !t.beforeHash || !t.afterHash;
const onlyIn = (t: Task) => (t.afterStatus === 'UNAVAILABLE' ? 'first' : 'second');

/** Task names without the package scope when every scoped package shares the same one. */
export function shortNames(report: Report): (id: string) => string {
  const scopes = new Set(report.tasks.map((t) => /^@[^/]+\//.exec(t.id)?.[0] ?? ''));
  const [scope] = scopes;
  return scopes.size === 1 && scope
    ? (id) => (id.startsWith(scope) ? id.slice(scope.length) : id)
    : (id) => id;
}

/** One line for the list. */
export function reason(t: Task, name: (id: string) => string): string {
  switch (t.rule) {
    case 'changed-input': {
      const changed = files(t);
      return changed.length === 1
        ? `${changed[0].field} changed`
        : `${changed.length} input files changed`;
    }
    case 'changed-metadata':
      return onlyEnvironment(t)
        ? count(t.changes.length, 'environment variable changed', 'environment variables changed')
        : 'Settings or packages changed';
    case 'upstream-link':
      return t.changedDependencies.length === 1
        ? `${name(t.changedDependencies[0])} has a new cache key`
        : `${t.changedDependencies.length} tasks before it have new cache keys`;
    case 'changed-key':
      return 'New cache key, cause not recorded';
    case 'same-key-miss':
      return 'Same cache key, ran anyway';
    case 'missing-evidence':
      return hashMissing(t) ? 'Cache key not recorded' : 'Input files not recorded';
    case 'reused':
      return t.beforeHash && t.beforeHash === t.afterHash
        ? 'Same cache key as before'
        : 'Cache hit';
    case 'failed':
      return 'Ended with an error';
    case 'unknown':
      return 'Cache result not known';
    case 'unmatched':
      return `Only in the ${onlyIn(t)} build`;
  }
}

/** The finding for one task: a headline and what it does and does not mean. */
export function answer(t: Task): { title: Phrase; why: string } {
  switch (t.rule) {
    case 'changed-input': {
      const changed = files(t);
      const one = changed.length === 1;
      return {
        title: one
          ? { text: 'An input file changed:', code: changed[0].field }
          : { text: `${changed.length} input files changed.` },
        why: `Turborepo recorded ${one ? 'a different fingerprint for this file' : 'different fingerprints for these files'}. RebuildLens doesn't see the text of a file, so it can't say what changed in it. Something else may have changed the cache key as well.`,
      };
    }
    case 'changed-metadata':
      if (onlyEnvironment(t))
        return {
          title:
            t.changes.length === 1
              ? {
                  text: 'An environment variable changed:',
                  code: t.changes[0].field.slice(environment.length),
                }
              : { text: `${t.changes.length} environment variables changed.` },
          why: 'Turborepo recorded a different value that is part of the cache key of this task. Values are never shown here, only names. Something else may have changed the key as well.',
        };
      return {
        title: { text: "The task's settings or its external packages changed." },
        why: 'Turborepo recorded a different task definition or different package fingerprints. No changed input file was recorded.',
      };
    case 'upstream-link':
      return {
        title:
          t.changedDependencies.length === 1
            ? { text: 'A task before it has a new cache key:', code: t.changedDependencies[0] }
            : { text: `${t.changedDependencies.length} tasks before it have new cache keys.` },
        why: 'This task depends on it, and nothing else that was recorded is different. That is the path to follow, not proof that the output of the earlier task changed.',
      };
    case 'changed-key':
      return {
        title: { text: 'The cache key changed, but the cause was not recorded.' },
        why: 'The recorded files, settings and dependencies of this task show no difference. Global inputs or something Turborepo does not write into its summary may be the reason.',
      };
    case 'same-key-miss':
      return {
        title: { text: 'The cache key is the same, but the task ran again.' },
        why: "Turborepo reported a cache miss for the same key. The two summaries can't show why, for example whether the stored result was removed, could not be reached or was never there.",
      };
    case 'missing-evidence':
      return hashMissing(t)
        ? {
            title: { text: 'A build did not record the cache key of this task.' },
            why: 'Without both keys, nobody can say whether the key changed. Missing evidence does not mean that nothing changed.',
          }
        : {
            title: { text: 'A build did not record the input files of this task.' },
            why: "Without them, this run can't be traced to a file or to an earlier task. Missing evidence does not mean that nothing changed.",
          };
    case 'reused':
      return {
        title: { text: 'This task came from the cache.' },
        why: t.changes.length
          ? 'Turborepo reported a cache hit, so the task did not run again. Some recorded evidence is different anyway; it is listed below.'
          : 'Turborepo reported a cache hit, so the task did not run again.',
      };
    case 'failed':
      return {
        title: { text: 'This task failed in the second build.' },
        why: 'It ran and ended with an error. A failure says nothing about the cache.',
      };
    case 'unknown':
      return {
        title: { text: 'The cache result of this task is not known.' },
        why: 'Turborepo reported a status that this version of RebuildLens does not interpret.',
      };
    case 'unmatched':
      return {
        title: { text: `This task is only in the ${onlyIn(t)} build.` },
        why: 'There is nothing to compare it with. It may be new, removed or renamed; RebuildLens does not guess.',
      };
  }
}

/** Every recorded file change reachable from a task through changed dependencies. */
function changedFiles(
  start: Task,
  byId: Map<string, Task>,
): Map<string, { file: string; pkg: string }> {
  const found = new Map<string, { file: string; pkg: string }>();
  const seen = new Set([start.id]);
  const queue = [start];
  for (let t = queue.pop(); t; t = queue.pop()) {
    for (const c of files(t))
      found.set(`${t.package}\n${c.field}`, { file: c.field, pkg: t.package });
    for (const id of t.changedDependencies) {
      const next = byId.get(id);
      if (next && !seen.has(id)) {
        seen.add(id);
        queue.push(next);
      }
    }
  }
  return found;
}

/** The whole comparison in one sentence and a second line. */
export function opening(report: Report): { title: string; lead: Phrase; rest: string } {
  const second = report.tasks.filter((t) => t.afterStatus !== 'UNAVAILABLE');
  const is = (status: CacheStatus) => second.filter((t) => t.afterStatus === status).length;
  const [cached, failed, unknown] = [is('HIT'), is('FAILED'), is('UNKNOWN')];
  const ran = second.filter((t) => t.afterStatus === 'MISS' || t.afterStatus === 'FAILED').length;
  const gone = report.tasks.length - second.length;
  const title = !second.length
    ? 'The second build recorded no tasks.'
    : ran === 0
      ? cached === second.length
        ? `${cached === 1 ? 'The only task' : `All ${cached} tasks`} came from the cache.`
        : 'No task is known to have run in the second build.'
      : ran === second.length
        ? `${ran === 1 ? 'The only task' : `All ${ran} tasks`} ran in the second build.`
        : `${ran} of ${second.length} tasks ran in the second build.`;

  const byId = new Map(report.tasks.map((t) => [t.id, t]));
  const missed = second.filter((t) => t.afterStatus === 'MISS');
  const roots = new Map<string, { file: string; pkg: string }>();
  let linked = 0;
  for (const t of missed) {
    const own =
      t.rule === 'changed-input' || t.rule === 'upstream-link' ? changedFiles(t, byId) : null;
    if (!own?.size) continue;
    linked++;
    for (const [key, value] of own) roots.set(key, value);
  }
  const [root] = roots.values();
  const to: Phrase =
    roots.size === 1
      ? { text: `one changed file in ${root.pkg}:`, code: root.file }
      : { text: `${roots.size} changed files.` };
  const who =
    linked === missed.length && linked === ran
      ? linked === 1
        ? 'It is'
        : linked === 2
          ? 'Both are'
          : `All ${linked} are`
      : count(linked, 'is', 'are');
  const lead: Phrase = linked
    ? { text: `${who} linked to ${to.text}`, code: to.code }
    : { text: '' };
  const others = missed.length - linked;
  const rest = [
    others > 0 &&
      (linked
        ? `${count(others, 'has', 'have')} another or no recorded cause.`
        : 'No changed input file was recorded for the tasks that ran.'),
    failed > 0 && `${failed} failed.`,
    cached > 0 && ran > 0 && `${cached} came from the cache.`,
    ran === 0 && cached > 0 && cached < second.length && `${cached} came from the cache.`,
    unknown > 0 && `${count(unknown, 'has', 'have')} an unknown cache result.`,
    gone > 0 && `${count(gone, 'more task is', 'more tasks are')} only in the first build.`,
  ].filter((s): s is string => !!s);
  return { title, lead, rest: rest.join(' ') };
}
