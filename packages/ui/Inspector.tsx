import { CreatorCredit } from './CreatorCredit';
import { useState, useRef, useMemo } from 'react';
import { ArrowRight, FileUp, X } from 'lucide-react';
import recordedSample from '../contracts/demo.json';
import {
  apiErrorMessage,
  parseReport,
  type CacheStatus,
  type Difference,
  type Report,
  type Run,
  type Task,
} from '../contracts';
import { Captures } from './Captures';
import { AppHeader, Copy, Export, Import, plural, useReport } from './shared';
import {
  Answer,
  Next,
  Opening,
  Section,
  Tag,
  Workbench,
  type Filter,
  type Group,
} from './workbench';
import { answer, opening, outcomes, plain, reason, shortNames, type Phrase } from './wording';
// The bundled example is checked like any other boundary input; it renders nothing otherwise.
const sample = parseReport(recordedSample, 'The bundled example');
const duration = (n: number | null | undefined) =>
  n == null ? 'not recorded' : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(2)} s`;
function Outcome({ status }: { status: CacheStatus }) {
  return <Tag tone={outcomes[status].tone}>{outcomes[status].word}</Tag>;
}
function Words({ of }: { of: Phrase }) {
  return (
    <>
      {of.text}
      {of.code && (
        <>
          {' '}
          <code>{of.code}</code>
        </>
      )}
    </>
  );
}
export function Inspector({ embedded = false }: { embedded?: boolean }) {
  const {
    report: sessionReport,
    token,
    error,
    loading,
  } = useReport<Report | null>(sample, parseReport);
  // A comparison chosen in this page (capture picker, import or a reopened file) replaces the
  // session's initial one. `origin` says which, so saved evidence is never shown as live.
  const [chosen, setChosen] = useState<{
    report: Report;
    origin: 'compared' | 'saved';
    label: string;
  } | null>(null);
  const [pending, setPending] = useState('');
  const [openError, setOpenError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const report = chosen?.report ?? sessionReport;
  const live = !!token && !embedded;
  // Embedded in the site, the page owns h1 and the section h2; the inspector starts at h3.
  const level = (n: number) => (embedded ? n + 2 : n);
  const Workspace = embedded ? 'section' : 'main';
  const Footer = embedded ? 'div' : 'footer';
  const openSaved = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('A saved report is at most 16 MiB.');
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error(`${file.name} is not JSON. Choose a report exported by RebuildLens.`);
      }
      setChosen({ report: parseReport(data, file.name), origin: 'saved', label: file.name });
      setOpenError('');
      setAnnouncement(`Saved report ${file.name} opened. Nothing was re-analyzed.`);
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div
      className={'inspector ' + (embedded ? 'embedded' : '')}
      id={embedded ? 'sample-inspector' : 'top'}
    >
      {!embedded && (
        <a className="skip" href="#workspace">
          Skip to comparison
        </a>
      )}
      <AppHeader
        label={
          chosen?.origin === 'saved' ? 'Saved report' : live ? 'Local session' : 'Recorded example'
        }
      >
        <Import<Report>
          token={embedded ? '' : token}
          onImport={(r) => {
            setChosen({ report: r, origin: 'compared', label: 'Imported summaries' });
            setAnnouncement('Imported summaries compared.');
          }}
          parseResult={parseReport}
          errorMessage={apiErrorMessage}
        />
        <button className="button" onClick={() => fileRef.current?.click()}>
          <FileUp size={16} /> Open report
        </button>
        {report && <Export report={report} />}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          tabIndex={-1}
          aria-label="Saved report file"
          onChange={(e) => {
            void openSaved(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </AppHeader>
      <Workspace id="workspace">
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
        {live && (
          <Captures
            token={token}
            headingLevel={level(2)}
            hasResult={!!report}
            onPending={setPending}
            onCompared={(r, label) => {
              setChosen({ report: r, origin: 'compared', label });
              setAnnouncement(`Compared ${label}.`);
            }}
          />
        )}
        {chosen?.origin === 'saved' && (
          <div className="notice saved-notice" role="status">
            <span>
              <strong>Saved report.</strong> Opened from <code>{chosen.label}</code>. You see what
              was recorded; nothing was analyzed again and no command ran.
            </span>
            <button className="button subtle" onClick={() => setChosen(null)}>
              <X size={14} /> Close report
            </button>
          </div>
        )}
        {openError && (
          <p role="alert" className="notice error-text">
            {openError}
          </p>
        )}
        {loading && (
          <p role="status" className="notice">
            Loading the comparison…
          </p>
        )}
        {error && (
          <p role="alert" className="notice error-text">
            {error}
          </p>
        )}
        {pending && (
          <p role="status" className="notice pending-notice">
            Comparing {pending}…{' '}
            {report ? 'The previous comparison below stays unchanged until this finishes.' : ''}
          </p>
        )}
        {report ? (
          <Comparison
            key={`${report.before.id}|${report.after.id}|${chosen?.label ?? ''}`}
            report={report}
            stale={!!pending}
            level={level}
          />
        ) : (
          !loading &&
          !error && (
            <Opening level={level(1)} title="Compare two builds">
              Choose a before and an after build above, compare two Turborepo summaries, or open a
              saved report.
            </Opening>
          )
        )}
      </Workspace>
      <Footer className="app-footer">
        <span>Runs on your computer. No telemetry.</span>
        {!embedded && <CreatorCredit />}
      </Footer>
    </div>
  );
}
const origins: Record<Run['capture']['origin'], string> = {
  'imported-summary': 'Turborepo summary',
  recorded: 'Recorded by RebuildLens',
};
/** Who produced the evidence for one build, how the build ended, and what is missing. */
function runFacts(run: Run): string {
  const gaps = Object.values(run.capture.completeness).filter((v) => v !== 'complete').length;
  const r = run.recording;
  return [
    origins[run.capture.origin],
    r && new Date(r.startedAtMs).toLocaleString(),
    r && `build ${r.status.replace('-', ' ')}`,
    gaps
      ? plural(gaps, 'kind of evidence is incomplete', 'kinds of evidence are incomplete')
      : 'complete',
  ]
    .filter(Boolean)
    .join(' · ');
}
function Builds({ report }: { report: Report }) {
  return (
    <dl className="builds">
      {(
        [
          ['Before', report.before],
          ['After', report.after],
        ] as const
      ).map(([name, run]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            <code title={run.id}>{run.id.length > 18 ? run.id.slice(0, 12) : run.id}</code>{' '}
            <span>{duration(run.durationMs)}</span>
            <small>{runFacts(run)}</small>
          </dd>
        </div>
      ))}
    </dl>
  );
}
const FILTERS: Filter<Task>[] = [
  { id: 'changed', label: 'Input changed', test: (t) => t.changes.length > 0 },
  {
    id: 'unknown',
    label: 'Unknown cause',
    test: (t) => ['unknown', 'missing-evidence', 'changed-key', 'same-key-miss'].includes(t.rule),
  },
];
const GROUPS: [id: string, title: string, test: (t: Task) => boolean][] = [
  ['failed', 'Failed', (t) => t.rule === 'failed'],
  ['unmatched', 'Only in one build', (t) => t.rule === 'unmatched'],
  ['ran', 'Ran in the second build', (t) => t.afterStatus === 'MISS'],
  ['cached', 'Came from the cache', (t) => t.afterStatus === 'HIT'],
  ['other', 'Result not known', () => true],
];
/** Each task once, in the first group that fits; the groups appear in reading order. */
function groupTasks(tasks: readonly Task[]): Group<Task>[] {
  const groups = GROUPS.map(([id, title]) => ({ id, title, items: [] as Task[] }));
  for (const t of tasks) groups[GROUPS.findIndex(([, , test]) => test(t))].items.push(t);
  const order = ['failed', 'ran', 'other', 'unmatched', 'cached'];
  return groups
    .filter((g) => g.items.length)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
const taskId = (t: Task) => t.id;
function Comparison({
  report,
  stale,
  level,
}: {
  report: Report;
  stale: boolean;
  level: (n: number) => number;
}) {
  const groups = useMemo(() => groupTasks(report.tasks), [report]);
  const name = useMemo(() => shortNames(report), [report]);
  const [selected, setSelected] = useState(groups[0]?.items[0]?.id ?? '');
  const task = report.tasks.find((t) => t.id === selected);
  const { title, lead, rest } = useMemo(() => opening(report), [report]);
  return (
    <div className="comparison" aria-busy={stale} data-stale={stale || undefined}>
      <Opening level={level(1)} title={title} aside={<Builds report={report} />}>
        {lead.text && <Words of={lead} />}
        {lead.code && '. '}
        {lead.text && !lead.code && ' '}
        {rest}
      </Opening>
      <Workbench
        label="Tasks"
        searchLabel="Search tasks"
        placeholder="Find a task"
        groups={groups}
        filters={FILTERS}
        idOf={taskId}
        textOf={taskId}
        selected={selected}
        onSelect={setSelected}
        detailLabel="Selected task"
        back="All tasks"
        level={level(2)}
        empty={<p className="wb-empty">These builds recorded no tasks.</p>}
        row={(t) => (
          <>
            <code title={t.id}>{name(t.id)}</code>
            {t.afterStatus === 'MISS' || t.afterStatus === 'FAILED' ? (
              <span className="wb-row-end">{duration(t.durationMs)}</span>
            ) : (
              <span />
            )}
            <small>{reason(t, name)}</small>
          </>
        )}
      >
        {task ? (
          <TaskDetail
            key={task.id}
            task={task}
            report={report}
            level={level}
            onSelect={setSelected}
          />
        ) : (
          <p>There is no task to show.</p>
        )}
      </Workbench>
    </div>
  );
}
function TaskDetail({
  task,
  report,
  level,
  onSelect,
}: {
  task: Task;
  report: Report;
  level: (n: number) => number;
  onSelect: (id: string) => void;
}) {
  const { title, why } = answer(task);
  const byId = useMemo(() => new Map(report.tasks.map((t) => [t.id, t])), [report]);
  const dependents = report.tasks.filter((t) => t.dependencies.includes(task.id));
  return (
    <>
      <Answer
        level={level(2)}
        title={<Words of={title} />}
        subject={
          <>
            <code>{task.id}</code>
            <span className="outcomes">
              <span className="sr-only">Before: </span>
              <Outcome status={task.beforeStatus} />
              <ArrowRight size={14} aria-hidden="true" />
              <span className="sr-only">After: </span>
              <Outcome status={task.afterStatus} />
            </span>
            {task.afterStatus !== 'HIT' && task.durationMs != null && (
              <span>{duration(task.durationMs)}</span>
            )}
          </>
        }
        action={<Copy value={`${task.id}\n${plain(title)}\n${why}\nNext: ${task.nextStep}`} />}
      >
        {why}
      </Answer>
      <Differences task={task} level={level(3)} />
      {task.dependencies.length > 0 && (
        <Section level={level(3)} title="Tasks it depends on">
          <TaskLinks
            ids={task.dependencies}
            byId={byId}
            onSelect={onSelect}
            note={(id) =>
              task.changedDependencies.includes(id) ? 'New cache key' : 'No new cache key recorded'
            }
          />
        </Section>
      )}
      {dependents.length > 0 && (
        <Section level={level(3)} title="Tasks that depend on it">
          <TaskLinks
            ids={dependents.map((t) => t.id)}
            byId={byId}
            onSelect={onSelect}
            note={(id) =>
              byId.get(id)?.changedDependencies.includes(task.id)
                ? 'Sees the new cache key'
                : 'Sees no new cache key'
            }
          />
        </Section>
      )}
      <Next>{task.nextStep}</Next>
      <details className="wb-more">
        <summary>Where this comes from, and its limits</summary>
        <dl className="wb-facts">
          <dt>Read from</dt>
          <dd>{task.evidence}</dd>
          <dt>Turborepo</dt>
          <dd>{report.after.version}</dd>
          <dt>Rule</dt>
          <dd>
            <code>{task.rule}</code>
          </dd>
          <dt>Not visible here</dt>
          <dd>
            The text of files, caches inside Next.js, and what a remote cache stores. A dependency
            between tasks does not prove that the output changed.
          </dd>
        </dl>
        {report.warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
      </details>
    </>
  );
}
const ROWS = 50;
/** The first rows of a long list, and a button for the rest. */
function useRows<T>(all: readonly T[]) {
  const [open, setOpen] = useState(false);
  const more = !open && all.length > ROWS + 5;
  return {
    rows: more ? all.slice(0, ROWS) : all,
    button: more && (
      <button className="wb-button show-all" onClick={() => setOpen(true)}>
        Show all {all.length}
      </button>
    ),
  };
}
function TaskLinks({
  ids,
  byId,
  onSelect,
  note,
}: {
  ids: readonly string[];
  byId: Map<string, Task>;
  onSelect: (id: string) => void;
  note: (id: string) => string;
}) {
  const { rows, button } = useRows(ids);
  return (
    <>
      <table className="wb-table task-links">
        <thead className="sr-only">
          <tr>
            <th scope="col">Task</th>
            <th scope="col">Second build</th>
            <th scope="col">Cache key</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((id) => {
            const t = byId.get(id);
            return (
              <tr key={id}>
                <th scope="row">
                  {t ? (
                    <button className="wb-link" onClick={() => onSelect(id)}>
                      <code>{id}</code>
                    </button>
                  ) : (
                    <code>{id}</code>
                  )}
                </th>
                <td>{t ? <Outcome status={t.afterStatus} /> : 'Not in this comparison'}</td>
                <td>{note(id)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {button}
    </>
  );
}
const kinds: Record<Difference['kind'], string> = {
  file: 'Input file',
  dependencies: 'External packages',
  configuration: 'Setting',
};
/** Long fingerprints are shortened unless their beginnings are the same. */
function Values({ before, after }: { before?: string | null; after?: string | null }) {
  const hash = /^[0-9a-f]{16,}$/i;
  const clip =
    [before, after].every((v) => !v || hash.test(v)) &&
    before?.slice(0, 12) !== after?.slice(0, 12);
  return [before, after].map((v, i) => (
    <td key={i}>{v ? <code title={v}>{clip ? v.slice(0, 12) : v}</code> : 'not recorded'}</td>
  ));
}
function Differences({ task, level }: { task: Task; level: number }) {
  const { rows, button } = useRows(task.changes);
  const keys = !!(task.beforeHash || task.afterHash);
  if (!keys && !task.changes.length) return null;
  const sameKey = !!task.beforeHash && task.beforeHash === task.afterHash;
  return (
    <Section
      level={level}
      title={sameKey && !rows.length ? 'What was recorded' : 'What was different'}
    >
      <table className="wb-table differences">
        <thead>
          <tr>
            <th scope="col">Recorded</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => (
            <tr key={d.kind + d.field + i}>
              <th scope="row">
                <code>{d.field}</code>
                <small>{kinds[d.kind]}</small>
              </th>
              <Values before={d.before} after={d.after} />
            </tr>
          ))}
          {keys && (
            <tr>
              <th scope="row">
                Cache key
                <small>
                  {sameKey
                    ? 'The same in both builds'
                    : 'Decides whether a stored result can be used'}
                </small>
              </th>
              <Values before={task.beforeHash} after={task.afterHash} />
            </tr>
          )}
        </tbody>
      </table>
      {button}
    </Section>
  );
}
